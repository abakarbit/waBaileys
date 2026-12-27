# 11. Keputusan dan riwayat

Keputusan yang masih terbuka, riwayat versi, dan temuan dari analisa.

[← Indeks dokumentasi](README.md)

## Keputusan kebijakan

| # | Pertanyaan | Status |
| --- | --- | --- |
| 1 | Simpan riwayat pesan ke SQLite agar tahan restart | Terbuka. Webhook sudah tahan restart (D16) |
| 2 | API key per aplikasi dengan izin dan batas sendiri, bisa dicabut satu per satu | Terbuka. Perlu bila gateway dipakai lebih dari satu aplikasi atau pihak |
| 3 | Kunci idempotensi (`Idempotency-Key`) agar request yang diulang tidak mengirim dua kali | Terbuka |
| 4 | Antrian kirim dengan jeda otomatis per nomor | Terbuka. Saat ini jeda diatur aplikasi |
| 5 | Jenis pesan tambahan (video, audio, lokasi) dan unduh media masuk | Terbuka |
| 6 | Putus kode 500 sekitar tiap 50 menit pada satu nomor (111 kali dalam 4 hari). Log menunjuk ke satu media *status* yang sama | Terbuka. Pulih dalam beberapa detik dan request kirim ditahan sampai pulih (D9) |
| 7 | Kerentanan dependensi: 8 temuan `npm audit` (1 kritis, 3 tinggi, 4 sedang) | Terbuka. Perlu `npm audit fix`, build ulang, dan uji |
| 8 | Container berjalan sebagai root | Terbuka. Perlu penyesuaian kepemilikan `auth_info` |

## Riwayat versi

### 27 Desember 2026: struktur backend

Tidak ada perubahan API. `index.js` dipecah ke `src/` (konfigurasi, log, session, webhook, auth) dan `src/routes/` (endpoint per modul). Stream log, pairing, dan chat memakai satu pembantu SSE. Container perlu dibuat ulang (`docker compose up -d`) karena ada mount baru `./src`.

### 27 Desember 2026: API gateway, dashboard baru, dan dokumentasi per modul

**Perubahan yang bisa memengaruhi client lama**

| Sebelum | Sekarang |
| --- | --- |
| `/health` memuat `sessions` | Hanya `status`, `uptime`, `sessionCount`. Detail di `/api/sessions` |
| Tujuan yang salah format dibalas sukses | 400 |
| `08xx` dikirim apa adanya dan tidak sampai | Menjadi `628xx` |
| Semua kegagalan ack dilaporkan 463 | 463 hanya untuk pembatasan akun; lainnya 502 dengan kode asli |
| Teks lebih dari 65.536 karakter diteruskan | 400 |
| `DELETE /api/sessions` untuk nomor yang tidak ada dibalas sukses | 404 |
| Status/story ikut terkirim sebagai `message.incoming` | Tidak dikirim |
| Retry webhook mengirim `{ "retry": true }` | Mengirim payload asli |
| Satu webhook, lewat `/api/webhook-config`, `-events`, `-test`, `-log`, `-retry` | Banyak webhook, lewat `/api/webhooks` |
| Amplop webhook `id`, `event`, `data`, `time` | `id`, `type`, `timestamp` (ISO 8601), `data` |
| Header `X-Webhook-Event`, `X-Webhook-Signature`, `X-Webhook-Token` | `webhook-id`, `webhook-timestamp`, `webhook-signature` |
| `data.from` di grup berisi ID grup | Nomor pengirim; grupnya di `jid` |
| `WEBHOOK_TOKEN`, `WEBHOOK_RETRIES`, `WEBHOOK_RETRY_DELAY_MS` | Dihapus. Pakai `WEBHOOK_SECRET` dan `WEBHOOK_RETRY_SCHEDULE` |

**Ditambahkan:** `GET /api/groups/:phone`; field `status` dan `jid` pada jawaban kirim; `phone` pada jawaban pairing kode; header `Retry-After`; variabel `DEFAULT_COUNTRY_CODE`, `SEND_RATE_LIMIT`, `MEDIA_BODY_LIMIT`; test otomatis; halaman API di dashboard.

## Temuan analisa

| # | Temuan | Tindak lanjut |
| --- | --- | --- |
| 1 | XSS lewat ID pesan dan nama kontak di `onclick` | Diperbaiki: `data-*` dan event listener |
| 2 | Login tanpa rate limit | Diperbaiki: 10 per 5 menit |
| 3 | Session QR tidak pulih setelah restart | Diperbaiki (D7) |
| 4 | Pairing ulang menghapus auth session aktif | Diperbaiki (D8) |
| 5 | Logout tidak pernah dibersihkan, reconnect tanpa akhir | Diperbaiki |
| 6 | Base64 selalu gagal | Diperbaiki |
| 7 | Error dibalas HTML berisi stack trace | Diperbaiki (D3) |
| 8 | Setiap kirim menunggu 2 detik penuh | Diperbaiki (D5) |
| 9 | Status `delivered` yang datang cepat hilang dari riwayat | Diperbaiki: pesan disimpan sebelum menunggu ack |
| 10 | Dua pairing bersamaan bisa lolos | Diperbaiki: kunci dipasang sebelum operasi async |
| 11 | CORS mencocokkan sebagian teks origin | Diperbaiki: harus sama persis |
| 12 | Token dashboard mati 24 jam setelah login walau dipakai | Diperbaiki |
| 13 | Webhook gagal hilang setelah 3 percobaan dalam beberapa detik | Diperbaiki: antrian tersimpan, 8 percobaan (D16) |
| 14 | Tanda tangan webhook tidak memuat waktu, sehingga kiriman lama bisa diputar ulang | Diperbaiki (D15) |
