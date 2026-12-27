# 04. Pengiriman pesan

Mengirim teks, gambar, dan dokumen ke nomor atau grup, serta membaca hasilnya.

[← Indeks dokumentasi](README.md)

## Endpoint dan akses

| Endpoint | Fungsi | Batas |
| --- | --- | --- |
| `POST /api/send` | Kirim ke nomor | `SEND_RATE_LIMIT` (30) per menit |
| `POST /api/send-group` | Kirim ke grup | `SEND_RATE_LIMIT` (30) per menit |
| `POST /api/check-number` | Cek nomor terdaftar di WhatsApp | 10 per menit |

## Parameter kirim

| Field | Wajib | Keterangan |
| --- | --- | --- |
| `phone` | Ya | Nomor bot pengirim |
| `to` | Ya (`/api/send`) | Nomor tujuan, JID personal, atau JID grup |
| `groupJid` | Ya (`/api/send-group`) | Ambil dari [`GET /api/groups/:phone`](05-kontak-grup-dan-chat.md) |
| `type` | — | `text` (bawaan), `image`, `document` |
| `message` | Untuk teks | Maksimal 65.536 karakter. Menjadi keterangan pada media |
| `image` atau `imageUrl` | Untuk gambar | URL http(s), data URL, atau base64 |
| `document` atau `documentUrl` | Untuk dokumen | URL http(s), data URL, atau base64 |
| `fileName` | — | Nama dokumen yang dilihat penerima. Bawaan `document` |
| `mimetype` | — | Bawaan `application/octet-stream`; isi agar dokumen terbuka dengan benar |

```json
{ "phone": "6281111111111", "to": "081234567890", "message": "Halo" }
```

```json
{ "phone": "6281111111111", "to": "6281234567890", "type": "document",
  "document": "https://example.com/invoice.pdf", "fileName": "invoice.pdf", "mimetype": "application/pdf",
  "message": "Tagihan bulan ini" }
```

## Jawaban

```json
{ "success": true, "id": "3EB0C767D0C6D7C9A0F1", "jid": "6281234567890@s.whatsapp.net", "status": "sent" }
```

| Hasil | Arti | Yang dilakukan aplikasi |
| --- | --- | --- |
| 200 `sent` | Diterima server WhatsApp | Simpan `id` |
| 200 `pending` | Belum ada konfirmasi dalam 5 detik | Simpan `id`, tunggu webhook. **Jangan kirim ulang** |
| 400 | Parameter salah | Perbaiki |
| 403 `code: 463` | Akun dibatasi, atau tidak boleh memulai chat ke kontak itu | Hentikan pengiriman |
| 404 | Nomor bot tidak ada | Hubungkan nomor |
| 429 | Kuota habis | Tunggu `Retry-After` |
| 500 | Gagal saat mengirim, misalnya URL media tidak bisa diunduh | Periksa `error` sebelum mengulang |
| 502 + `code` | Ditolak WhatsApp | Catat kodenya |
| 503 | Nomor bot terputus | Aman diulang |

## Aturan

- `sent` belum berarti sampai ke ponsel penerima. Status `delivered` dan `read` datang lewat webhook `message.status`.
- Nomor berformat benar tetapi tidak terdaftar di WhatsApp bisa tetap dibalas `sent`. Untuk nomor baru, panggil `check-number` dulu dan simpan hasilnya.
- Tidak ada antrian: satu request satu pesan. Beri jeda minimal 1 detik antar pesan.
- Base64 menambah ukuran sekitar 33%. File di atas ±12 MB dikirim lewat URL.
- URL media diunduh oleh server gateway, jadi harus bisa dijangkau dari server.
- Kirim hanya ke orang yang mengharapkannya. Pesan massal ke nomor asing adalah penyebab utama akun dibatasi.

## Cek nomor

`phone` di sini adalah nomor yang **dicek**, bukan nomor bot.

```json
// POST /api/check-number
{ "phone": "6281234567890" }
// 200
{ "success": true, "exists": true, "jid": "6281234567890@s.whatsapp.net", "phone": "6281234567890" }
```

## Alur proses

### C. Mengirim pesan dan melacak statusnya

```mermaid
sequenceDiagram
    participant A as Aplikasi
    participant G as Gateway
    participant W as WhatsApp
    A->>G: POST /api/send
    G->>G: validasi, normalkan nomor, tunggu reconnect bila perlu
    G->>W: kirim
    alt diterima
        W-->>G: ack
        G-->>A: 200 status sent, id
    else ditolak
        W-->>G: ack + kode error
        G-->>A: 403 atau 502, code
    else tanpa jawaban 5 detik
        G-->>A: 200 status pending, id
    end
    W-->>G: delivered / read
    G-->>A: webhook message.status (id sama)
```
