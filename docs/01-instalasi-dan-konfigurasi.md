# 01. Instalasi dan konfigurasi

Menjalankan server dan daftar variabel `.env`.

[← Indeks dokumentasi](README.md)

## Docker (disarankan)

```bash
cp .env.example .env
openssl rand -hex 32          # tempel ke API_KEY
docker compose up -d --build
curl http://localhost:3333/health
```

Port host 3333 diteruskan ke 3000 di container. Session tersimpan di `./auth_info`. Batas resource: 512 MB RAM, 1 CPU, 512 proses.

| Yang diubah | Agar berlaku |
| --- | --- |
| `dashboard.html`, `login.html`, `assets/` | Muat ulang browser |
| `index.js`, `src/` | `docker compose restart wa-bot` |
| `docker-compose.yml` | `docker compose up -d` (container dibuat ulang) |
| `.env` | `docker compose up -d` (container dibuat ulang) |
| `package.json` | `docker compose up -d --build` |

Setiap restart memutus semua nomor beberapa detik dan mengosongkan [data di memori](00-prinsip-dan-konvensi.md#arsitektur).

## Manual

Butuh Node.js 22 atau lebih baru. Server tidak membaca `.env` sendiri.

```bash
npm ci
AUTH_DIR=./auth_info node --env-file=.env index.js
```

## Variabel

| Variabel | Bawaan | Keterangan |
| --- | --- | --- |
| `API_KEY` | — | **Wajib.** Kunci semua endpoint. Server menolak start bila kosong |
| `DEFAULT_PASSWORD` | nilai `API_KEY` | **Sebaiknya diisi.** Password dashboard |
| `DEFAULT_USERNAME` | `admin` | Username dashboard |
| `DISPLAY_NAME` | `WhatsApp Bot` | Nama tampilan awal |
| `REQUIRE_API_KEY` | `true` | `false` hanya untuk pengembangan |
| `PORT` | `3000` | Port di dalam container |
| `AUTH_DIR` | `/app/auth_info` | Folder session |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |
| `TZ` | — | Misalnya `Asia/Jakarta` |
| `DEFAULT_COUNTRY_CODE` | `62` | Pengganti awalan `0` pada nomor |
| `SEND_RATE_LIMIT` | `30` | Pesan per menit per IP, per endpoint kirim |
| `MEDIA_BODY_LIMIT` | `16mb` | Batas body `/api/send` dan `/api/send-group` |
| `CORS_ORIGIN` | `*` | Origin yang diizinkan, pisahkan dengan koma |
| `TRUST_PROXY` | — | Jumlah proxy di depan server, misalnya `1` untuk satu Nginx |
| `WEBHOOK_URL` | — | Satu webhook tetap untuk semua event. Lainnya ditambahkan lewat [dashboard atau API](06-webhook.md) |
| `WEBHOOK_SECRET` | — | Kunci tanda tangan untuk `WEBHOOK_URL` |
| `WEBHOOK_TIMEOUT_MS` | `10000` | Batas waktu tiap percobaan |
| `WEBHOOK_RETRY_SCHEDULE` | `10,60,300,1800,7200,21600,43200` | Jeda (detik) sebelum tiap percobaan ulang |
