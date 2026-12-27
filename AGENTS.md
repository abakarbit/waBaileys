# waBaileys

Panduan untuk siapa pun yang mengubah kode, termasuk asisten AI.

Gateway WhatsApp (REST API + webhook + dashboard) dengan Node.js 22, Express 5, dan Baileys 7 di Docker. Dokumentasi ada di `docs/` (mulai dari `docs/README.md`); keputusan desain D1–D17 di `docs/00-prinsip-dan-konvensi.md`. Jika kode mengubah perilaku API, perbarui dokumen modul terkait, `ENDPOINTS` di `assets/api-explorer.js`, dan riwayat di `docs/11-keputusan-dan-riwayat.md`.

## Lingkungan

- Container `wabaileys` (service `wa-bot`), port host 3333 ke 3000. Data session di `auth_info/`.
- `index.js`, `src/`, `dashboard.html`, `login.html`, dan `assets/` di-mount ke container. Perubahan HTML dan aset langsung tersaji; perubahan `index.js` atau `src/` butuh `docker compose restart wa-bot`.
- Mount file tunggal terikat ke inode. Editor yang mengganti file (bukan menulis di tempat) membuat container tetap membaca versi lama sampai di-restart.
- **Restart memutus semua nomor sesaat** dan menghapus data di memori (chat, log, login). Konfigurasi dan antrian webhook tetap ada (`auth_info/webhooks.json`). Minta persetujuan pengguna lebih dulu.
- `auth_info/` dan `.env` berisi kredensial. Jangan ditampilkan, disalin ke luar, atau di-commit.

## Struktur

| File | Isi |
| --- | --- |
| `index.js` | Titik masuk: start server, pulihkan session, shutdown |
| `src/config.js`, `src/log.js`, `src/sse.js` | Konfigurasi env, log, stream dashboard |
| `src/sessions.js` | `SessionManager`: koneksi WhatsApp, pairing, event ke webhook |
| `src/webhooks.js` | `WebhookManager`: antrian, tanda tangan, percobaan ulang |
| `src/phone.js`, `src/whatsapp.js`, `src/messages.js` | Nomor dan JID, data pesan, riwayat chat di memori |
| `src/auth.js`, `src/app.js` | Auth, rate limit, middleware Express |
| `src/routes/` | Endpoint per modul: `auth`, `monitor`, `sessions`, `send`, `webhooks`, `chat` |
| `dashboard.html`, `login.html` | Kerangka halaman, tanpa framework dan tanpa build |
| `assets/app.js`, `assets/app.css` | Logika dan gaya dashboard |
| `assets/api-explorer.js` | Halaman API: katalog endpoint, contoh kode, uji langsung |
| `assets/chat-improvements.js` | Render gelembung chat |
| `test/` | Test API dengan socket WhatsApp tiruan |

## Aturan (wajib diikuti)

- Semua jawaban di `/api` berupa JSON; gagal selalu memuat `error` berbahasa Indonesia (D3).
- Nomor dari client lewat `resolveSessionPhone()` (nomor bot), `toPersonalJid()`, atau `toGroupJid()` (tujuan) (D4).
- Cek session yang sudah ter-pair dengan `isPaired(creds)`, jangan `creds.registered` (D7).
- Jangan menghapus folder auth session yang ter-pair selain karena logout (401) atau permintaan hapus (D8).
- Data dari WhatsApp (nama, ID pesan, JID, teks) dikendalikan pengirim. Di frontend selalu `escapeHtml()`, dan jangan menyisipkannya ke string JS di `onclick`; pakai `data-*`.
- Webhook mengikuti Standard Webhooks (D15). Jangan mengubah header, cara tanda tangan, atau amplop `id`/`type`/`timestamp`/`data`; secret hanya ditampilkan saat dibuat atau diganti (D17).
- Kode backend baru masuk ke `src/` (sudah di-mount). File di luar `src/` tidak terbaca container sampai ditambahkan ke mount di `docker-compose.yml`.
- Modul di `src/` tidak boleh saling `require` melingkar. Urutannya: `config` → `log`/`sse` → `webhooks`, `messages`, `phone`, `whatsapp` → `sessions` → `auth` → `routes/` → `app`.
- Endpoint baru wajib punya `requireAuth` dan test.
- `npm test` tidak menyentuh WhatsApp. Jangan mengirim pesan sungguhan untuk pengujian tanpa persetujuan pengguna.
- Teks UI, pesan error, dan dokumentasi dalam bahasa Indonesia.
