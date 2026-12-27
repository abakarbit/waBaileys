# Dokumentasi waBaileys

Gateway WhatsApp per 27 Desember 2026, dipecah per modul. Setiap dokumen modul berisi endpoint dan aksesnya, data, aturan, dan alur proses. Alasan keputusan dan perubahan dipisahkan ke [Keputusan dan riwayat](11-keputusan-dan-riwayat.md), sehingga dokumen modul hanya berisi perilaku yang berlaku.

## Peta dokumen

| # | Dokumen | Isi | Endpoint |
| --- | --- | --- | --- |
| 00 | [Prinsip dan konvensi](00-prinsip-dan-konvensi.md) | Arsitektur, keputusan desain D1–D17, format nomor, jawaban, kode status, batas | — |
| 01 | [Instalasi dan konfigurasi](01-instalasi-dan-konfigurasi.md) | Docker, manual, variabel `.env` | — |
| 02 | [Autentikasi dan akses](02-autentikasi-dan-akses.md) | API key, login dashboard, CORS, rate limit | `/api/login`, `/api/me`, `/api/logout` |
| 03 | [Session dan pairing](03-session-dan-pairing.md) | Menghubungkan nomor, siklus status, reconnect, logout | `/api/sessions`, `/api/pair`, `/api/pairing-status` |
| 04 | [Pengiriman pesan](04-pengiriman-pesan.md) | Teks, gambar, dokumen, grup, status kirim, percobaan ulang | `/api/send`, `/api/send-group`, `/api/check-number` |
| 05 | [Kontak, grup, dan chat](05-kontak-grup-dan-chat.md) | Daftar grup, kontak, percakapan, riwayat | `/api/groups`, `/api/contacts`, `/api/chat/*` |
| 06 | [Webhook](06-webhook.md) | Event, format, tanda tangan, percobaan ulang, riwayat | `/api/webhooks` |
| 07 | [Streaming dan pemantauan](07-streaming-dan-pemantauan.md) | SSE, health check | `/api/logs`, `/api/pairing-stream`, `/api/chat/stream`, `/health` |
| 08 | [Dashboard](08-dashboard.md) | Halaman dan struktur frontend | `/login`, `/dashboard` |
| 09 | [Operasional](09-operasional.md) | Deploy, backup, ganti nomor, pemecahan masalah | — |
| 10 | [Contoh integrasi](10-integrasi.md) | PHP, Node.js, Python, penerima webhook | — |
| 11 | [Keputusan dan riwayat](11-keputusan-dan-riwayat.md) | Keputusan terbuka, riwayat versi, temuan | — |

README sebelum dokumentasi ini tersedia di riwayat git (`git show ee8560c:README.md`).

## Ringkasan

| Ukuran | Nilai |
| --- | --- |
| Endpoint | 31 di `/api` + `/health` |
| Jenis pesan keluar | Teks, gambar, dokumen |
| Nomor bot | Banyak sekaligus, satu session per nomor |
| Batas kirim bawaan | 30 per menit per IP, per endpoint |
| Batas body kirim | 16 MB (file ±12 MB dalam base64) |
| Penyimpanan | File untuk kredensial, kontak, dan webhook; sisanya di memori |
| Test | 16 skenario API (`npm test`) |

## Alur antarmodul

```mermaid
flowchart LR
    app["Aplikasi Anda"] -- "POST /api/send" --> auth["Autentikasi<br/><small>API key · rate limit</small>"]
    auth --> send["Pengiriman<br/><small>validasi · normalisasi nomor</small>"]
    send --> sess["Session<br/><small>satu per nomor bot</small>"]
    sess <--> wa(("WhatsApp"))
    sess -- "pesan masuk, status" --> hook["Webhook<br/><small>tanda tangan · retry</small>"]
    hook -- "POST URL Anda" --> app
    sess -- SSE --> dash["Dashboard"]
```

| Alur | Dokumen |
| --- | --- |
| A. Menghubungkan nomor, B. Putus dan tersambung lagi | [Session dan pairing](03-session-dan-pairing.md#alur-proses) |
| C. Mengirim pesan dan melacak statusnya | [Pengiriman pesan](04-pengiriman-pesan.md#alur-proses) |
| D. Menerima pesan masuk | [Webhook](06-webhook.md#alur-proses) |
| E. Go-live, F. Ganti nomor, G. Backup dan restore | [Operasional](09-operasional.md) |
