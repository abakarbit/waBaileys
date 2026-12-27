# 06. Webhook

Gateway mengirim pesan masuk, status pengiriman, dan perubahan koneksi ke URL aplikasi Anda, mengikuti [Standard Webhooks](https://www.standardwebhooks.com).

[← Indeks dokumentasi](README.md)

## Endpoint dan akses

Semua endpoint memakai `X-API-Key` atau login dashboard.

| Endpoint | Fungsi |
| --- | --- |
| `GET /api/webhooks` | Daftar webhook |
| `POST /api/webhooks` | Tambah webhook. Jawaban 201 memuat `secret`, **hanya sekali** |
| `GET /api/webhooks/:id` | Satu webhook |
| `PATCH /api/webhooks/:id` | Ubah `url`, `events`, `description`, atau `active` |
| `DELETE /api/webhooks/:id` | Hapus webhook dan batalkan antriannya |
| `POST /api/webhooks/:id/rotate-secret` | Buat secret baru, yang lama langsung tidak berlaku |
| `POST /api/webhooks/:id/test` | Kirim `webhook.test` satu kali |
| `GET /api/webhooks/events` | Daftar event |
| `GET /api/webhooks/deliveries` | Riwayat; saring dengan `webhookId`, `status`, `type`, `limit` (bawaan 50, maksimal 200) |
| `GET /api/webhooks/deliveries/:id` | Isi yang dikirim dan 500 karakter pertama jawaban penerima |
| `POST /api/webhooks/deliveries/:id/retry` | Kirim ulang sekarang |

```bash
curl -X POST http://localhost:3333/api/webhooks \
  -H "X-API-Key: $API_KEY" -H "Content-Type: application/json" \
  -d '{"url":"https://aplikasi.example.com/webhook/wa","events":["message.incoming"]}'
```

Tanpa `events`, atau dengan `["*"]`, webhook menerima semua event. `test` dan `retry` membalas HTTP 200 walau penerima gagal; hasilnya ada di `success` dan `delivery`.

## Event

| `type` | Kapan | Isi `data` |
| --- | --- | --- |
| `message.incoming` | Pesan masuk (bukan status/story) | `phone`, `jid`, `from`, `isGroup`, `fromMe`, `text`, `msgType`, `id`, `timestamp`, `pushName` |
| `message.status` | Status pesan berubah | `phone`, `jid`, `fromMe`, `id`, `status`, `statusName` |
| `connection.open` | Nomor terhubung | `phone`, `jid` |
| `connection.close` | Nomor terputus | `phone`, `statusCode`, `reason`, `willReconnect` |
| `webhook.test` | Dipicu manual | `message` |

- `phone` adalah nomor bot. `jid` adalah percakapan (kontak atau grup), dipakai sebagai `to` saat membalas.
- `from` adalah nomor pengirim, juga di dalam grup. Nilainya `null` bila WhatsApp menyembunyikan nomornya.
- `statusName`: `error`, `pending`, `sent`, `delivered`, `read`, `played` (nilai `status` 0–5).

## Format

```http
POST /webhook/wa
Content-Type: application/json
webhook-id: evt_eae6761bed4708c852bd6c83
webhook-timestamp: 1798325743
webhook-signature: v1,K5oZfzN95Z9UVu1EsfQmfVNQhnkZ2pj9o9NDN/H/pI4=
```

```json
{
  "id": "evt_eae6761bed4708c852bd6c83",
  "type": "message.incoming",
  "timestamp": "2026-12-26T21:35:43.800Z",
  "data": {
    "phone": "6281111111111", "jid": "6281234567890@s.whatsapp.net", "from": "6281234567890",
    "isGroup": false, "fromMe": false, "text": "Halo", "msgType": "conversation",
    "id": "3EB0...", "timestamp": 1798325743, "pushName": "Budi"
  }
}
```

`id` di luar milik event dan sama dengan `webhook-id`. `data.id` milik pesan WhatsApp, untuk dicocokkan dengan jawaban `/api/send`.

**Tanda tangan** = `v1,` + base64 dari HMAC-SHA256 atas teks `{webhook-id}.{webhook-timestamp}.{body mentah}`. Kuncinya adalah hasil decode base64 dari bagian setelah `whsec_`. `WEBHOOK_SECRET` tanpa awalan `whsec_` dipakai apa adanya. Kode verifikasi ada di [Contoh integrasi](10-integrasi.md#penerima-webhook).

## Kewajiban penerima

1. Verifikasi tanda tangan, dan tolak `webhook-timestamp` yang selisihnya lebih dari 5 menit.
2. Balas 2xx dalam 10 detik. Kerjakan proses berat setelah membalas.
3. Abaikan `webhook-id` yang sudah pernah diproses, karena event yang sama bisa datang lebih dari sekali.
4. Jangan bergantung pada urutan kedatangan, dan abaikan `type` yang tidak dikenal.

## Aturan pengiriman

| Jawaban penerima | Tindakan gateway |
| --- | --- |
| 2xx | Berhasil |
| 410 | Gagal, webhook dinonaktifkan |
| Lainnya, termasuk 3xx, timeout, dan gagal terhubung | Diulang sesuai jadwal |

- Percobaan ulang dilakukan setelah 10 detik, 1 menit, 5 menit, 30 menit, 2 jam, 6 jam, dan 12 jam. Totalnya 8 percobaan selama sekitar 20 jam, lalu berstatus `failed`. Ubah dengan `WEBHOOK_RETRY_SCHEDULE`.
- Isi dan `webhook-id` sama di setiap percobaan; `webhook-timestamp` dan tanda tangannya baru.
- Redirect tidak diikuti. Daftarkan alamat akhirnya.
- Tiap webhook punya antrian sendiri dengan maksimal 5 kiriman bersamaan, jadi satu penerima lambat tidak menahan yang lain.
- Webhook nonaktif tidak menerima event baru. Antrian yang sudah ada ditahan sampai diaktifkan lagi.
- Yang disimpan: 500 pengiriman selesai dan maksimal 5.000 yang menunggu. Bila antrian penuh, yang terlama dibuang dan dicatat di log.
- Webhook dari `WEBHOOK_URL` ber-id `env` dan hanya bisa diubah di `.env` (409 lewat API).

## Data

Disimpan di `AUTH_DIR/webhooks.json` dan tetap ada setelah restart. File ini memuat secret dan isi pesan, jadi perlakukan seperti kredensial. Perubahan antrian ditulis tiap 0,5 detik; bila proses mati mendadak, event dalam selang itu bisa hilang atau terkirim dua kali.

## Alur proses

### D. Menerima pesan masuk

1. Siapkan endpoint `POST` di aplikasi ([contoh](10-integrasi.md#penerima-webhook)).
2. Di dashboard buka **Webhook → Tambah webhook**, isi URL, dan pilih event.
3. Salin secret yang muncul ke konfigurasi aplikasi.
4. Tekan **Kirim uji**. Aplikasi harus menerima `webhook.test`.
5. Kirim pesan dari ponsel lain ke nomor bot dan pastikan `message.incoming` diterima.
6. Untuk membalas, panggil `POST /api/send` dengan `to` berisi `data.jid`. Saring `isGroup` bila bot tidak boleh membalas di grup.
