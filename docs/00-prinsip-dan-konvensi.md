# 00. Prinsip dan konvensi

Arsitektur, keputusan desain, dan konvensi yang berlaku untuk semua endpoint.

[← Indeks dokumentasi](README.md)

## Arsitektur

Satu proses Node.js memegang semua koneksi WhatsApp, melayani API, dan menyajikan dashboard. Tidak ada database. `index.js` hanya menjalankan server; kodenya ada di `src/`, dengan endpoint di `src/routes/` yang dikelompokkan sama seperti dokumen ini.

| Data | Lokasi | Setelah restart |
| --- | --- | --- |
| Kredensial session | `AUTH_DIR/{nomor}/` | Pulih otomatis |
| Kontak | `AUTH_DIR/{nomor}/contacts.json` | Tetap ada |
| Webhook dari `.env` | `.env` | Tetap ada |
| Webhook, antrian, dan riwayat pengiriman (500) | `AUTH_DIR/webhooks.json` | Tetap ada, antrian dilanjutkan |
| Riwayat chat (2.000 pesan, semua nomor) | Memori | Hilang |
| Log server (500) | Memori | Hilang |
| Login dashboard | Memori | Harus login ulang |

## Keputusan desain

| # | Keputusan | Alasan |
| --- | --- | --- |
| D1 | Satu proses, tanpa database | Cukup untuk notifikasi dan percakapan; arsip pesan menjadi tanggung jawab aplikasi lewat webhook |
| D2 | Satu session per nomor bot, `phone` selalu disebut di request | Aplikasi memilih pengirim secara eksplisit |
| D3 | Semua jawaban `/api` berupa JSON, termasuk body rusak dan endpoint tidak dikenal | Client tidak perlu menangani HTML; stack trace tidak bocor |
| D4 | `08xx`, `+62`, dan pemisah dinormalkan ke `628xx`; format lain ditolak 400 | Nomor salah yang dibalas sukses membuat pesan hilang tanpa jejak |
| D5 | Kirim menunggu ack server WhatsApp, maksimal 5 detik | `sent` berarti benar-benar diterima server; penolakan dilaporkan dengan kodenya |
| D6 | Tanpa ack = `pending` dengan HTTP 200, bukan gagal | Pesan mungkin tetap terkirim; membalas gagal memicu kiriman ganda |
| D7 | Session dianggap ter-pair bila `registered` atau `account` terisi | Baileys hanya mengisi `registered` pada metode kode, tidak pada QR |
| D8 | Folder auth hanya dihapus saat logout (401), dihapus pengguna, atau pairing gagal sebelum selesai | Kehilangan folder berarti pairing ulang |
| D9 | Request kirim menunggu reconnect maksimal 8 detik sebelum 503 | Putus sesaat adalah hal wajar pada koneksi WhatsApp |
| D10 | Percobaan ulang webhook mengirim isi asli dengan `webhook-id` yang sama | Penerima bisa membuang duplikat |
| D11 | Status/story tidak diteruskan ke webhook dan chat | Bukan percakapan |
| D12 | `/health` publik tanpa nomor, JID, atau kode pairing | Aman dipakai monitoring luar |
| D13 | LID WhatsApp diubah ke JID nomor bila pemetaannya diketahui | Satu kontak = satu percakapan |
| D14 | Frontend HTML/CSS/JS polos tanpa build | Bisa diubah langsung di server |
| D15 | Webhook mengikuti [Standard Webhooks](https://www.standardwebhooks.com) | Penerima bisa memakai pustaka verifikasi yang sudah ada, tidak terikat satu alat |
| D16 | Webhook dikirim minimal sekali, dengan antrian yang tersimpan di file | Event tidak hilang saat penerima mati atau gateway restart |
| D17 | Tiap webhook punya secret sendiri, ditampilkan sekali | Satu penerima bocor tidak memengaruhi yang lain |

## Nomor dan JID

| Istilah | Format | Contoh |
| --- | --- | --- |
| Nomor | 8–15 digit dengan kode negara | `6281234567890` |
| JID personal | `{nomor}@s.whatsapp.net` | `6281234567890@s.whatsapp.net` |
| JID grup | `{id}@g.us` | `120363000000000000@g.us` |

- `081234567890`, `+62 812-3456-7890`, dan angka JSON semuanya menjadi `6281234567890`. Awalan `0` diganti `DEFAULT_COUNTRY_CODE`.
- Session lama yang foldernya berawalan `0` tetap bisa dipanggil dengan nomor aslinya.
- Bila pemetaan LID belum diketahui, `jid` di webhook dapat berakhiran `@lid`. Pakai `jid` itu apa adanya sebagai `to` saat membalas.

## Jawaban

```jsonc
{ "success": true, "id": "3EB0..." }          // berhasil
{ "error": "Session belum terhubung" }        // gagal
{ "error": "Pesan ditolak WhatsApp (kode 479)", "code": 479 }
```

Setiap jawaban membawa header `X-Request-Id` untuk dicocokkan dengan log saat terjadi kesalahan server.

## Kode status

| Kode | Arti | Ulangi otomatis? |
| --- | --- | --- |
| 200 | Berhasil | — |
| 400 | Parameter kurang atau salah format | Tidak, perbaiki request |
| 401 | Kredensial tidak ada atau salah | Tidak |
| 403 `code: 463` | Akun dibatasi WhatsApp | **Tidak, hentikan pengiriman** |
| 404 | Session, nomor, atau endpoint tidak ada | Tidak |
| 409 | Nomor sudah ter-pair | Tidak |
| 413 | Body terlalu besar | Tidak, kirim lewat URL |
| 429 | Melewati rate limit, atau pairing ganda | Ya, setelah `Retry-After` detik bila ada |
| 500 | Kesalahan server | Hati-hati: pesan mungkin sudah terkirim |
| 502 | Ditolak WhatsApp | Tidak untuk kirim pesan |
| 503 | Nomor bot terputus | Ya, pesan belum terkirim |

## Di luar cakupan saat ini

Antrian pesan, pengiriman terjadwal, kunci idempotensi, API key per aplikasi, unduh media masuk, serta video, audio, dan lokasi. Lihat [keputusan terbuka](11-keputusan-dan-riwayat.md#keputusan-kebijakan).
