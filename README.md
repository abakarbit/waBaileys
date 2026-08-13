# waBaileys — WhatsApp Baileys Alert Bot

> **waBaileys** adalah WhatsApp gateway / bot berbasis Node.js menggunakan library [Baileys](https://github.com/WhiskeySockets/Baileys). Mendukung **QR Code** dan **Pairing Code** untuk koneksi multi-device, REST API untuk mengirim pesan (teks/gambar/dokumen), webhook untuk notifikasi pesan masuk, chat web real-time, serta dashboard real-time dengan dark mode.

---

## Daftar Isi

- [Arsitektur](#arsitektur)
- [Persyaratan Sistem](#persyaratan-sistem)
- [Pemasangan dengan Docker (Direkomendasikan)](#pemasangan-dengan-docker-direkomendasikan)
- [Pemasangan Manual](#pemasangan-manual)
- [Konfigurasi](#konfigurasi)
- [Cara Penggunaan API](#cara-penggunaan-api)
- [Kirim Media (Gambar / Dokumen)](#kirim-media-gambar--dokumen)
- [Alur Pairing WhatsApp](#alur-pairing-whatsapp)
- [Multi Session](#multi-session)
- [Webhook](#webhook)
- [Integrasi dengan n8n](#integrasi-dengan-n8n)
- [Dashboard](#dashboard)
- [Keamanan](#keamanan)
- [Troubleshooting](#troubleshooting)

---

## Arsitektur

```
┌──────────────────────────────────────────────────┐
│  Frontend                                        │
│  dashboard.html + login.html                     │
│  Pure HTML/CSS/JS — no framework                 │
│  Dark mode support via CSS custom properties     │
│  Live updates via SSE (Server-Sent Events)       │
├──────────────────────────────────────────────────┤
│  Backend (index.js)                              │
│  Express + Baileys WhatsApp library              │
│  Session management in-memory (Map)              │
│  Message store in-memory (Array)                 │
│  SSE streams: logs, pairing, chat                │
├──────────────────────────────────────────────────┤
│  Storage                                         │
│  WhatsApp auth:  AUTH_DIR/{phone}/creds.json     │
│  No database required — all state in-memory      │
├──────────────────────────────────────────────────┤
│  Auth                                            │
│  Dashboard: username + password → session token  │
│  API: Bearer token, X-API-Key, atau ?token=      │
└──────────────────────────────────────────────────┘
```

---

### Fitur Utama

| Fitur | Status |
|-------|--------|
| Pairing via **QR Code** | ✅ |
| Pairing via **8-digit Code** | ✅ |
| Kirim pesan **personal** (teks) | ✅ |
| Kirim **gambar** ke personal/grup | ✅ |
| Kirim **dokumen** ke personal/grup | ✅ |
| Kirim pesan **grup** | ✅ |
| **Multi-session** (banyak nomor) | ✅ |
| **Dashboard real-time** (SSE) | ✅ |
| **Dark Mode** (toggle + persist) | ✅ |
| **Login page** (username + password) | ✅ |
| **User profile & settings** | ✅ |
| **Auto-reconnect** (exponential backoff) | ✅ |
| **Cek nomor WhatsApp** | ✅ |
| **Webhook** pesan masuk & event koneksi | ✅ |
| **Webhook Event List** (dashboard) | ✅ |
| **Webhook Retry** (kirim ulang gagal) | ✅ |
| **Web Chat** real-time (sidebar + search) | ✅ |
| **Mulai Chat Baru** (validasi nomor) | ✅ |
| **Unread Badge** percakapan | ✅ |
| **Hapus Percakapan** | ✅ |
| **REST API** dengan autentikasi | ✅ |
| **Rate limiter** | ✅ |
| **Security headers & CORS** | ✅ |
| **Keyboard shortcuts** (Escape, Ctrl+Enter) | ✅ |
| **Docker support** | ✅ |

---

## Persyaratan Sistem

### Docker (Direkomendasikan)
- Docker Engine >= 20.x
- Docker Compose >= 2.x

### Manual
- Node.js >= 18 (disarankan 22)
- npm

---

## Pemasangan dengan Docker (Direkomendasikan)

### 1. Clone atau siapkan direktori project

```bash
cd /path/project
# Pastikan struktur:
# ├── Dockerfile
# ├── docker-compose.yml
# ├── index.js
# ├── dashboard.html
# ├── login.html
# ├── package.json
# └── .env
```

### 2. Konfigurasi .env

```bash
cp .env.example .env
# Edit .env — isi API_KEY dan DEFAULT_PASSWORD
```

### 3. Build & Jalankan

```bash
docker compose up -d --build
```

Akses dashboard di `http://localhost:3000` (redirect ke `/login`).

### Perintah Berguna

```bash
# Lihat log
docker compose logs -f wa-bot

# Restart
docker compose restart

# Update
docker compose down
git pull   # atau update file manual
docker compose up -d --build
```

### Volume & Persistensi

Session WhatsApp tersimpan di volume `./auth_info:/app/auth_info`. Selama direktori ini tidak dihapus, session tetap aman walau container restart.

---

## Pemasangan Manual

```bash
cd /var/www/html
git clone <repo-url> waBaileys
cd waBaileys
npm install
cp .env.example .env
# Edit .env, isi API_KEY dan DEFAULT_PASSWORD
node index.js
```

Atau dengan environment variable langsung:

```bash
API_KEY=rahasia123 DEFAULT_PASSWORD=admin123 node index.js
```

Server berjalan di `http://localhost:3000`.

---

## Konfigurasi

| Variable | Default | Wajib | Deskripsi |
|----------|---------|-------|-----------|
| `API_KEY` | `''` | ✅ | String acak untuk autentikasi API. Server refuse start jika kosong |
| `REQUIRE_API_KEY` | `true` | ❌ | Set `false` untuk development (⚠️ tidak aman) |
| `DEFAULT_USERNAME` | `admin` | ❌ | Username untuk login dashboard |
| `DEFAULT_PASSWORD` | `''` | ✅ | Password login dashboard. Jika kosong, fallback ke `API_KEY` |
| `DISPLAY_NAME` | `WhatsApp Bot` | ❌ | Nama tampilan default (bisa diubah dari menu Settings) |
| `PORT` | `3000` | ❌ | Port server HTTP |
| `LOG_LEVEL` | `info` | ❌ | Level logging: `info`, `debug`, `warn`, `error` |
| `AUTH_DIR` | `/app/auth_info` | ❌ | Direktori penyimpanan session auth |
| `CORS_ORIGIN` | `*` | ❌ | Origin CORS. `*` untuk semua, atau domain spesifik (pisahkan dengan koma untuk multiple) |
| `TRUST_PROXY` | `''` | ❌ | Jumlah hop trust proxy (jika di belakang reverse proxy) |
| `WEBHOOK_URL` | `''` | ❌ | URL endpoint POST untuk webhook notifikasi (pesan masuk & event koneksi) |
| `WEBHOOK_SECRET` | `''` | ❌ | Secret untuk HMAC-SHA256 signature webhook (`X-Webhook-Signature` header) |
| `WEBHOOK_TOKEN` | `''` | ❌ | Token statis dikirim sebagai `X-Webhook-Token` — untuk **Header Auth** di n8n Webhook node |
| `WEBHOOK_TIMEOUT_MS` | `10000` | ❌ | Timeout per percobaan kirim webhook (ms) |
| `WEBHOOK_RETRIES` | `2` | ❌ | Retry otomatis jika webhook gagal (total percobaan = retries + 1) |
| `WEBHOOK_RETRY_DELAY_MS` | `1000` | ❌ | Delay awal antar retry (ms, naik eksponensial) |
| `TZ` | — | ❌ | Timezone container (contoh: `Asia/Jakarta`) |

---

## Cara Penggunaan API

> Semua endpoint `/api/*` WAJIB menyertakan autentikasi.
>
> **Autentikasi ada 2 jenis:**
> 1. **Session token** — didapat dari `POST /api/login` dengan username + password. Digunakan untuk akses dashboard.
> 2. **API_KEY langsung** — `Authorization: Bearer <API_KEY>` atau `X-API-Key: <API_KEY>` atau `?token=<API_KEY>`. Untuk akses API dari aplikasi eksternal.

### Summary Endpoints

#### Auth & User
| Method | Endpoint | Auth | Rate Limit | Fungsi |
|--------|----------|------|------------|--------|
| `POST` | `/api/login` | ❌ | — | Login (username + password) → session token |
| `GET` | `/api/me` | ✅ | — | Info user saat ini |
| `PUT` | `/api/me` | ✅ | — | Ubah display name |
| `POST` | `/api/logout` | ✅ | — | Hapus session |

#### Session Management
| Method | Endpoint | Auth | Rate Limit | Fungsi |
|--------|----------|------|------------|--------|
| `GET` | `/api/sessions` | ✅ | — | Daftar semua session WhatsApp |
| `POST` | `/api/pair` | ✅ | 5/60s | Pairing nomor baru (QR / code) |
| `DELETE` | `/api/sessions/:phone` | ✅ | — | Hapus session + file auth |
| `GET` | `/api/pairing-status/:phone` | ✅ | — | Cek status & kode pairing suatu nomor |

#### Messaging
| Method | Endpoint | Auth | Rate Limit | Fungsi |
|--------|----------|------|------------|--------|
| `POST` | `/api/send` | ✅ | 30/60s | Kirim pesan personal (teks/gambar/dokumen) |
| `POST` | `/api/send-group` | ✅ | 30/60s | Kirim pesan grup (teks/gambar/dokumen) |
| `POST` | `/api/check-number` | ✅ | 10/60s | Cek apakah nomor terdaftar di WhatsApp |

#### Webhook
| Method | Endpoint | Auth | Rate Limit | Fungsi |
|--------|----------|------|------------|--------|
| `GET` | `/api/webhook-config` | ✅ | — | Baca konfigurasi webhook |
| `PUT` | `/api/webhook-config` | ✅ | — | Simpan webhook URL & secret (runtime, tanpa restart) |
| `POST` | `/api/webhook-config/reset` | ✅ | — | Reset webhook config ke default env |
| `GET` | `/api/webhook-events` | ✅ | — | Daftar event webhook yang didukung |
| `POST` | `/api/webhook-test` | ✅ | — | Kirim test event ke URL webhook |
| `GET` | `/api/webhook-log` | ✅ | — | Log pengiriman webhook (100 entry terakhir) |
| `POST` | `/api/webhook-retry` | ✅ | — | Kirim ulang delivery webhook yang gagal |

#### Web Chat
| Method | Endpoint | Auth | Rate Limit | Fungsi |
|--------|----------|------|------------|--------|
| `GET` | `/api/chat/conversations/:phone` | ✅ | — | Daftar percakapan per session |
| `GET` | `/api/chat/messages/:phone` | ✅ | — | Riwayat pesan per kontak |
| `POST` | `/api/chat/new` | ✅ | 10/60s | Validasi nomor + mulai percakapan baru |
| `DELETE` | `/api/chat/conversations/:phone/:jid` | ✅ | — | Hapus semua pesan dalam percakapan |

#### Streaming (SSE)
| Method | Endpoint | Auth | Rate Limit | Fungsi |
|--------|----------|------|------------|--------|
| `GET` | `/api/logs` | ✅ | — | SSE stream log server real-time |
| `GET` | `/api/pairing-stream` | ✅ | — | SSE stream event pairing |
| `GET` | `/api/chat/stream` | ✅ | — | SSE stream pesan chat real-time |

#### Lainnya
| Method | Endpoint | Auth | Rate Limit | Fungsi |
|--------|----------|------|------------|--------|
| `GET` | `/health` | ❌ | — | Health check server |
| `GET` | `/login` | ❌ | — | Halaman login dashboard |
| `GET` | `/dashboard` | ❌ | — | Halaman dashboard (redirect dari `/`) |

---

### Login

```http
POST /api/login
Content-Type: application/json

{
  "username": "admin",
  "password": "<DEFAULT_PASSWORD>"
}
```

Response:
```json
{
  "success": true,
  "token": "6a4e2523-a1e7-4259-99ec-752e5c7ddd1a",
  "user": {
    "username": "admin",
    "displayName": "WhatsApp Bot"
  }
}
```

> Token digunakan sebagai `Authorization: Bearer <token>` untuk semua request API selanjutnya. Token berlaku **24 jam** (diperpanjang setiap digunakan).

### Get Current User

```http
GET /api/me
Authorization: Bearer <token_atau_api_key>
```

Response:
```json
{
  "user": {
    "username": "admin",
    "displayName": "WhatsApp Bot"
  },
  "authType": "session"
}
```

### Update Display Name

```http
PUT /api/me
Authorization: Bearer <session_token>
Content-Type: application/json

{
  "displayName": "Nama Baru"
}
```

### Logout

```http
POST /api/logout
Authorization: Bearer <session_token>
```

Response:
```json
{ "success": true }
```

### Health Check

```http
GET /health
```

Response:
```json
{
  "status": "disconnected",
  "uptime": 3600.5,
  "sessionCount": 2,
  "sessions": [
    {
      "phone": "6281234567890",
      "connected": true,
      "registered": true,
      "jid": "6281234567890@s.whatsapp.net",
      "pairing": null
    }
  ]
}
```

---

### Daftar Semua Session

```http
GET /api/sessions
Authorization: Bearer <API_KEY>
```

Response:
```json
{
  "sessions": [
    {
      "phone": "6281234567890",
      "connected": true,
      "registered": true,
      "jid": "6281234567890@s.whatsapp.net",
      "pairing": null
    },
    {
      "phone": "6289876543210",
      "connected": false,
      "registered": true,
      "jid": "6289876543210@s.whatsapp.net",
      "pairing": null
    }
  ]
}
```

---

### Hapus Session

```http
DELETE /api/sessions/6281234567890
Authorization: Bearer <API_KEY>
```

Response:
```json
{
  "message": "Session dihapus"
}
```

> Session akan dihapus termasuk file auth di `AUTH_DIR/{phone}/`. Untuk pairing ulang, panggil `/api/pair` lagi.

---

### Pairing via QR Code

```http
POST /api/pair
Authorization: Bearer <API_KEY>
Content-Type: application/json

{
  "phone": "6281234567890",
  "method": "qr"
}
```

Response:
```json
{
  "success": true,
  "method": "qr",
  "qr": "data:image/png;base64,iVBORw0KGgo...",
  "phone": "6281234567890",
  "registered": false,
  "connected": false
}
```

> `qr` berisi data URL base64 dari QR code. Tampilkan sebagai `<img src="...">`. QR code baru akan di-generate dan dikirim via SSE saat session siap.

---

### Pairing via Kode 8 Digit

```http
POST /api/pair
Authorization: Bearer <API_KEY>
Content-Type: application/json

{
  "phone": "6281234567890",
  "method": "code"
}
```

Tanpa parameter `method`, default `"code"`:

```http
POST /api/pair
Authorization: Bearer <API_KEY>
Content-Type: application/json

{
  "phone": "6281234567890"
}
```

Response:
```json
{
  "success": true,
  "method": "code",
  "code": "ABCD-12EF",
  "qr": null,
  "time": 1712345678000,
  "expiresAt": 1712345978000,
  "ttlSeconds": 300,
  "registered": false,
  "connected": false
}
```

> **Cara pakai:** Buka WhatsApp > Perangkat Tertaut > **Pair dengan Kode** > Masukkan `ABCD-12EF`. Kode berlaku **5 menit**.

---

### Cek Status Pairing

```http
GET /api/pairing-status/6281234567890
Authorization: Bearer <API_KEY>
```

Response:
```json
{
  "pairing": {
    "code": "ABCD-12EF",
    "time": 1712345678000,
    "expiresAt": 1712345978000
  },
  "connected": false,
  "registered": false
}
```

---

### Kirim Pesan Personal (Teks)

```http
POST /api/send
Authorization: Bearer <API_KEY>
Content-Type: application/json

{
  "phone": "6281234567890",
  "to": "6289876543210",
  "message": "Halo, ini pesan dari bot!"
}
```

Parameter:
- `phone` — Nomor session bot yang akan digunakan untuk mengirim
- `to` — Nomor tujuan (bisa dengan atau tanpa `@s.whatsapp.net`)
- `message` — Teks pesan (maks 64KB)

Response:
```json
{
  "success": true,
  "id": "ABEGYk80m2p7..."
}
```

Error jika session belum terhubung:
```json
{
  "error": "Session belum terhubung"
}
```

---

### Kirim Pesan ke Grup (Teks)

```http
POST /api/send-group
Authorization: Bearer <API_KEY>
Content-Type: application/json

{
  "phone": "6281234567890",
  "groupJid": "6281234567890-1234567890@g.us",
  "message": "Halo grup!"
}
```

Parameter:
- `phone` — Nomor session bot
- `groupJid` — JID grup. Format: `<nomor>-<id>@g.us`. Bisa dapat dari log atau dashboard.
- `message` — Teks pesan

Response:
```json
{
  "success": true,
  "id": "ABEGYk80m2p8..."
}
```

> **Tips:** Untuk cek JID grup, kirim pesan ke grup dari nomor yang sudah paired, lalu lihat log di dashboard — JID grup akan muncul.

---

### Cek Nomor WhatsApp

Memeriksa apakah suatu nomor terdaftar di WhatsApp.

```http
POST /api/check-number
Authorization: Bearer <API_KEY>
Content-Type: application/json

{
  "phone": "6289876543210"
}
```

Response (terdaftar):
```json
{
  "success": true,
  "exists": true,
  "jid": "6289876543210@s.whatsapp.net",
  "phone": "6289876543210"
}
```

Response (tidak terdaftar):
```json
{
  "success": true,
  "exists": false,
  "phone": "6289876543210"
}
```

> Memerlukan minimal satu session WhatsApp yang **terhubung** untuk melakukan pengecekan.

---

### SSE Stream: Log Real-time

```http
GET /api/logs?token=<API_KEY>
```

Event stream:
```
data: {"time":1712345678000,"level":"info","msg":"[628xxx] Terhubung"}
data: {"time":1712345679000,"level":"warn","msg":"[628xxx] Disconnected"}

: heartbeat
```

> Heartbeat setiap 20 detik untuk menjaga koneksi. Gunakan `EventSource` di JavaScript:
> ```js
> new EventSource('/api/logs?token=' + token)
> ```

### SSE Stream: Status Pairing Real-time

```http
GET /api/pairing-stream?token=<API_KEY>
```

Event stream:
```
data: {"phone":"628xxx","code":"ABCD-12EF","status":"pairing",...}
data: {"phone":"628xxx","qr":"data:image/png;base64,....","status":"qr_ready"}
data: {"phone":"628xxx","status":"paired"}
data: {"phone":"628xxx","status":"removed"}
```

> Berguna untuk update UI pairing secara real-time tanpa polling.

### SSE Stream: Chat Real-time

```http
GET /api/chat/stream?token=<API_KEY>
```

Event stream:
```
data: {"phone":"628xxx","jid":"628xxx@s.whatsapp.net","fromMe":false,"text":"Halo","msgType":"conversation","timestamp":1712345678}
```

> Digunakan oleh dashboard untuk update percakapan tanpa refresh. Setiap pesan baru masuk akan langsung muncul di sidebar chat.

---

## Kirim Media (Gambar / Dokumen)

Endpoint `/api/send` dan `/api/send-group` mendukung pengiriman media dengan parameter `type`.

### Kirim Gambar

```http
POST /api/send
Authorization: Bearer <API_KEY>
Content-Type: application/json

{
  "phone": "6281234567890",
  "to": "6289876543210",
  "message": "Lihat foto ini!",
  "type": "image",
  "imageUrl": "https://example.com/foto.jpg"
}
```

Atau dengan base64:
```json
{
  "phone": "6281234567890",
  "to": "6289876543210",
  "message": "Lihat foto ini!",
  "type": "image",
  "image": "/9j/4AAQSkZJRgABAQAAAQABAAD..."
}
```

### Kirim Dokumen

```http
POST /api/send
Authorization: Bearer <API_KEY>
Content-Type: application/json

{
  "phone": "6281234567890",
  "to": "6289876543210",
  "message": "Ini file PDF",
  "type": "document",
  "documentUrl": "https://example.com/file.pdf",
  "fileName": "laporan.pdf",
  "mimetype": "application/pdf"
}
```

Atau dengan base64:
```json
{
  "phone": "6281234567890",
  "to": "6289876543210",
  "type": "document",
  "document": "JVBERi0xLjQKMSAwIG9iag...",
  "fileName": "dokumen.pdf",
  "mimetype": "application/pdf"
}
```

Parameter media:

| Parameter | Tipe | Wajib | Deskripsi |
|-----------|------|-------|-----------|
| `type` | string | ✅ | `"image"` atau `"document"`. Jika tidak diisi, default `"text"` |
| `image` / `imageUrl` | string | ✅* | Data base64 atau URL gambar |
| `document` / `documentUrl` | string | ✅* | Data base64 atau URL dokumen |
| `fileName` | string | ❌ | Nama file (khusus dokumen) |
| `mimetype` | string | ❌ | MIME type (khusus dokumen, default `application/octet-stream`) |

\* Wajib diisi sesuai `type`.

---

## Alur Pairing WhatsApp

### QR Code (Rekomendasi)

```
User           Dashboard          Server              WhatsApp
 │                │                  │                    │
 │ Buka dashboard │                  │                    │
 │ Pilih "QR"     │                  │                    │
 │ Isi nomor      │                  │                    │
 │ Klik Mulai QR  │ POST /api/pair   │                    │
 │──────────────> │ method=qr        │                    │
 │                │─────────────────>│                    │
 │                │                  │ Start session      │
 │                │ QR base64        │ Generate QR        │
 │                │<─────────────────│                    │
 │ Tampilkan QR   │                  │                    │
 │ Scan QR        │                  │                    │
 │───────────────────────────────────────────────────────>│
 │                │                  │                    │
 │                │ SSE: paired      │ Connection open    │
 │                │<─────────────────│                    │
 │ ✅ Terhubung   │                  │                    │
```

### Pairing Code

```
User           Dashboard          Server              WhatsApp
 │                │                  │                    │
 │ Buka dashboard │                  │                    │
 │ Pilih "Code"   │                  │                    │
 │ Isi nomor      │                  │                    │
 │ Klik Mulai     │ POST /api/pair   │                    │
 │──────────────> │ method=code      │                    │
 │                │─────────────────>│                    │
 │                │ 8-digit code     │ requestPairing()   │
 │                │<─────────────────│                    │
 │ Masukkan kode  │                  │                    │
 │ di WA > Tertaut│                  │                    │
 │───────────────────────────────────────────────────────>│
 │                │                  │                    │
 │                │ SSE: paired      │ Connection open    │
 │                │<─────────────────│                    │
 │ ✅ Terhubung   │                  │                    │
```

---

## Multi Session

waBaileys mendukung **banyak nomor WhatsApp secara bersamaan**. Setiap nomor memiliki session sendiri dengan autentikasi dan koneksi independen.

### Cara kerja:
1. Pair nomor A via QR → session aktif
2. Pair nomor B via QR → session kedua terpisah
3. Kirim pesan dengan menentukan `phone` di parameter request

### Contoh multi-session:

```bash
# Pair nomor 1
curl -X POST http://localhost:3000/api/pair \
  -H "Authorization: Bearer $API_KEY" \
  -d '{"phone":"6281111111111","method":"qr"}'

# Pair nomor 2
curl -X POST http://localhost:3000/api/pair \
  -H "Authorization: Bearer $API_KEY" \
  -d '{"phone":"6282222222222","method":"qr"}'

# Kirim dari nomor 1
curl -X POST http://localhost:3000/api/send \
  -H "Authorization: Bearer $API_KEY" \
  -d '{"phone":"6281111111111","to":"6283333333333","message":"Dari nomor 1"}'

# Kirim dari nomor 2
curl -X POST http://localhost:3000/api/send \
  -H "Authorization: Bearer $API_KEY" \
  -d '{"phone":"6282222222222","to":"6283333333333","message":"Dari nomor 2"}'
```

### Session recovery:
- Session tersimpan di `AUTH_DIR/{phone}/creds.json`
- Saat server restart, session tetap ada tapi dalam status `disconnected`
- Auto-reconnect dengan exponential backoff: `3s → 6s → 12s → ... → maks 5 menit`

---

## Webhook

waBaileys dapat mengirim notifikasi **pesan masuk** dan **event koneksi** ke URL yang Anda tentukan.

### Event yang Didukung

| Event | Trigger | Data |
|-------|---------|------|
| `message.incoming` | Ada pesan baru masuk | `phone`, `jid`, `from`, `isGroup`, `fromMe`, `text`, `msgType`, `id`, `timestamp`, `pushName` |
| `message.status` | Status pengiriman pesan berubah | `phone`, `jid`, `fromMe`, `id`, `status` (0=error, 1=pending, 2=sent, 3=delivered, 4=read, 5=played), `statusName` |
| `connection.open` | Session berhasil terhubung | `phone`, `jid` |
| `connection.close` | Session terputus | `phone`, `statusCode`, `reason`, `willReconnect` |
| `test` | Test dari dashboard/api | `message` |

### Konfigurasi

Set `WEBHOOK_URL` dan (opsional) `WEBHOOK_SECRET` / `WEBHOOK_TOKEN` di `.env`:

```ini
WEBHOOK_URL=https://hook.example.com/whatsapp
WEBHOOK_SECRET=rahasia_webhook
WEBHOOK_TOKEN=rahasia_token_webhook
```

Atau via dashboard (runtime, tanpa restart): buka tab **Webhook**, isi URL, Secret & Token, klik **Simpan Config**. Konfigurasi runtime ini override env.

### Format Payload

Semua webhook dikirim sebagai `POST` JSON dengan header:

```
Content-Type: application/json
X-Webhook-Event: <event_name>
X-Webhook-Signature: <hmac_sha256>   // hanya jika secret diatur
X-Webhook-Token: <token>             // hanya jika token diatur (untuk n8n Header Auth)
User-Agent: waBaileys/1.0
```

Payload:

```json
{
  "id": "5f0b8e9a-... (UUID unik per event, untuk dedupe di n8n)",
  "event": "message.incoming",
  "data": { ... },
  "time": 1712345678000
}
```

### Event: `message.incoming`

Terjadi saat ada pesan masuk ke nomor bot.

```json
{
  "id": "5f0b8e9a-7c2d-4b1e-9a3f-1d2e3f4a5b6c",
  "event": "message.incoming",
  "data": {
    "phone": "6281234567890",
    "jid": "6289876543210@s.whatsapp.net",
    "from": "6289876543210",
    "isGroup": false,
    "fromMe": false,
    "text": "Halo, ini pesan masuk",
    "msgType": "conversation",
    "id": "ABEGYk80m2p7...",
    "timestamp": 1712345678,
    "pushName": "John Doe"
  },
  "time": 1712345678000
}
```

### Event: `message.status`

Terjadi saat status pengiriman pesan berubah (pesan terkirim/delivered/dibaca/gagal). Berguna untuk tracking pengiriman di n8n.

```json
{
  "id": "6f1c9faa-8d3e-4c2f-ba40-2e3f4a5b6c7d",
  "event": "message.status",
  "data": {
    "phone": "6281234567890",
    "jid": "6289876543210@s.whatsapp.net",
    "fromMe": true,
    "id": "ABEGYk80m2p7...",
    "status": 3,
    "statusName": "delivered"
  },
  "time": 1712345678000
}
```

> Kode status: `0`=error, `1`=pending, `2`=sent, `3`=delivered, `4`=read, `5`=played.

### Event: `connection.open`

Terjadi saat session berhasil terhubung ke WhatsApp.

```json
{
  "event": "connection.open",
  "data": {
    "phone": "6281234567890",
    "jid": "6281234567890@s.whatsapp.net"
  },
  "time": 1712345678000
}
```

### Event: `connection.close`

Terjadi saat session terputus.

```json
{
  "event": "connection.close",
  "data": {
    "phone": "6281234567890",
    "statusCode": 401,
    "reason": "Stream Errored (unknown code)",
    "willReconnect": true
  },
  "time": 1712345678000
}
```

### Keamanan Webhook

Jika `WEBHOOK_SECRET` dikonfigurasi, setiap request webhook akan menyertakan header:

```
X-Webhook-Signature: <HMAC_SHA256(payload, WEBHOOK_SECRET)>
```

Verifikasi signature di endpoint Anda untuk memastikan payload benar-benar dari waBaileys.

**Contoh verifikasi (Python):**
```python
import hmac, hashlib, json

secret = b'rahasia_webhook'
payload = request.body  # raw bytes
signature = request.headers['X-Webhook-Signature']
expected = hmac.new(secret, payload, hashlib.sha256).hexdigest()
if not hmac.compare_digest(signature, expected):
    raise Exception('Signature mismatch')
```

### Retry Delivery Gagal

Dari dashboard tab **Webhook**, setiap entry log yang gagal (status ✗) memiliki tombol **⟳** (retry). Klik untuk mengirim ulang event tersebut ke URL webhook. Tersedia juga via API:

```http
POST /api/webhook-retry
Authorization: Bearer <API_KEY>
Content-Type: application/json

{
  "index": 0
}
```

> `index` adalah posisi entry di log (0 = terbaru). Cek log via `GET /api/webhook-log` untuk melihat indeks.

### Reset Config

Kembalikan webhook config ke nilai dari `.env`:

```http
POST /api/webhook-config/reset
Authorization: Bearer <API_KEY>
```

Atau klik tombol **Reset** di dashboard tab Webhook.

### Keandalan Delivery

- **Timeout** per percobaan: `WEBHOOK_TIMEOUT_MS` (default 10 detik) — request yang menggantung dibatalkan.
- **Retry otomatis**: `WEBHOOK_RETRIES` (default 2) dengan backoff eksponensial (`WEBHOOK_RETRY_DELAY_MS` × 1, 2, 4...). Total percobaan = retries + 1.
- **Non-2xx dianggap gagal**: respons HTTP selain 2xx dicatat sebagai ✗ di Delivery Log dan memicu retry.
- Entry yang tetap gagal bisa dikirim ulang manual lewat tombol **⟳** di dashboard.

---

## Integrasi dengan n8n

waBaileys siap dipakai sebagai **trigger** dan **action** di n8n.

```
┌──────────────┐  webhook POST   ┌─────────────────────┐
│  waBaileys   │ ───────────────► │  n8n Webhook node   │
│  (WhatsApp)  │                  │  (trigger workflow) │
└──────────────┘                  └──────────┬──────────┘
                                             │ proses otomatis
                                             ▼
┌──────────────┐  POST /api/send  ┌─────────────────────┐
│  waBaileys   │ ◄─────────────── │  n8n HTTP Request   │
│  (kirim WA)  │   X-API-Key      │  (action / balas)   │
└──────────────┘                  └─────────────────────┘
```

### Arah 1: WhatsApp → n8n (trigger)

1. Di n8n, buat workflow baru dan tambah node **Webhook**:
   - **HTTP Method**: `POST`
   - Aktifkan workflow (toggle **Active**), lalu salin **Production URL**.
2. Di dashboard waBaileys (tab **Webhook**), tempel URL tersebut ke **Webhook URL** dan klik **Test Webhook**. Workflow n8n akan ter-trigger dengan event `test`.
3. (Opsional, direkomendasikan) Set **Webhook Token** di waBaileys, lalu di node Webhook n8n:
   - **Authentication**: `Header Auth`
   - **Name**: `X-Webhook-Token`
   - **Value**: token yang sama persis
   > n8n tidak bisa memverifikasi HMAC-SHA256 secara native, jadi `X-Webhook-Token` adalah cara termudah mengamankan trigger. `X-Webhook-Signature` tetap dikirim untuk verifikasi tambahan via Code node jika dibutuhkan.

Data yang diterima n8n (`$json`):
```json
{
  "id": "uuid-unik (pakai untuk dedupe)",
  "event": "message.incoming",
  "data": {
    "phone": "6281234567890",
    "from": "6289876543210",
    "text": "Halo",
    "msgType": "conversation",
    ...
  },
  "time": 1712345678000
}
```
Akses via ekspresi n8n, contoh: `{{ $json.data.text }}`, `{{ $json.data.from }}`, `{{ $json.event }}`.

### Arah 2: n8n → WhatsApp (kirim/balas)

Tambahkan node **HTTP Request** di n8n dengan konfigurasi:

| Field | Nilai |
|-------|-------|
| **Method** | `POST` |
| **URL** | `http://<host-wabaileys>:3000/api/send` |
| **Authentication** | `Generic Credential Type` → `Header Auth` |
| **Name** | `X-API-Key` |
| **Value** | API_KEY waBaileys Anda |
| **Body Content Type** | `JSON` |

Body untuk membalas pesan masuk:
```json
{
  "phone": "6281234567890",
  "to": "{{ $json.data.from }}",
  "message": "Pesan otomatis dari n8n!"
}
```

Body untuk kirim gambar (dari URL):
```json
{
  "phone": "6281234567890",
  "to": "6289876543210",
  "type": "image",
  "imageUrl": "https://example.com/gambar.jpg",
  "message": "Caption opsional"
}
```

### Contoh Workflow (import JSON)

Simpan sebagai file `.json` lalu **Import from File** di n8n. Ganti `<API_KEY>` dan `<WEBHOOK_URL>` sesuai environment Anda.

```json
{
  "name": "waBaileys Auto Reply",
  "nodes": [
    {
      "parameters": {
        "httpMethod": "POST",
        "path": "wa-bot"
      },
      "name": "Webhook",
      "type": "n8n-nodes-base.webhook",
      "typeVersion": 2,
      "position": [0, 0],
      "webhookId": "wa-bot"
    },
    {
      "parameters": {
        "method": "POST",
        "url": "http://localhost:3000/api/send",
        "sendBody": true,
        "specifyBody": "json",
        "jsonBody": "{\n  \"phone\": \"6281234567890\",\n  \"to\": \"={{ $json.data.from }}\",\n  \"message\": \"Terima kasih! Pesan Anda diterima bot.\"\n}",
        "options": {
          "headerParameters": {
            "parameters": [
              { "name": "X-API-Key", "value": "<API_KEY>" }
            ]
          }
        }
      },
      "name": "HTTP Request",
      "type": "n8n-nodes-base.httpRequest",
      "typeVersion": 4.2,
      "position": [200, 0]
    }
  ],
  "connections": {
    "Webhook": { "main": [[{ "node": "HTTP Request", "type": "main", "index": 0 }]] }
  },
  "settings": { "executionOrder": "v1" }
}
```

> Catatan: jika n8n di host lain, pastikan URL webhook n8n bisa diakses dari server waBaileys (bukan `localhost`), dan sebaliknya. Untuk produksi, gunakan HTTPS (reverse proxy / tunnel) untuk kedua arah.

---

## Dashboard

Dashboard tersedia di `GET /dashboard` (redirect dari `/`).

### Fitur Dashboard

| Tab | Fitur |
|-----|-------|
| **Dashboard** | Stat cards (Connected/Disconnected/Total), Tabel Sessions, Pair Modal (QR + Code), Kirim Pesan (personal/grup), Activity Log (SSE real-time) |
| **Webhook** | Konfigurasi URL & Secret (show/hide), Test Webhook, Reset Config, Daftar Event, Informasi Header/Payload, Delivery Log (dengan retry) |
| **Web Chat** | Session selector, Search percakapan, Daftar percakapan (dengan unread badge), Chat area (incoming/outgoing), Input pesan, Mulai Chat Baru, Hapus Percakapan |

### Dark Mode

Klik ikon **🌙/☀️** di pojok kanan atas header untuk toggle dark mode. Preferensi disimpan di `localStorage` dan bertahan setelah refresh.

### Keyboard Shortcuts

| Shortcut | Fungsi |
|----------|--------|
| `Escape` | Tutup modal yang sedang terbuka |
| `Ctrl+Enter` / `Cmd+Enter` | Kirim pesan di chat (saat fokus di input) |

### Webhook Tab

Tab ini menampilkan:
- **Webhook Configuration** — Form untuk mengisi URL dan Secret webhook. Dilengkapi tombol **👁️** untuk show/hide secret, tombol **Test** untuk uji coba, dan tombol **Reset** untuk kembali ke default env.
- **Event yang Dikirim** — Daftar 4 event webhook yang didukung dengan ikon dan deskripsi.
- **Informasi Webhook** — Dokumentasi header HTTP dan contoh payload yang dikirim.
- **Webhook Delivery Log** — Riwayat pengiriman webhook dengan status sukses/gagal, URL tujuan, dan tombol **⟳** untuk retry delivery yang gagal.

### Web Chat Tab

Tab ini menyediakan antarmuka chat real-time:
- **Sidebar**: Pilih session bot → search percakapan → daftar percakapan dengan preview pesan terakhir dan waktu. Setiap percakapan memiliki tombol **🗑️** untuk hapus.
- **Unread Badge**: Badge hijau dengan jumlah pesan baru yang belum dibaca per percakapan.
- **Chat Area**: Tampilkan pesan incoming (kiri) dan outgoing (kanan) dengan timestamp dan tipe pesan.
- **Mulai Chat Baru**: Klik tombol di sidebar → modal input nomor → validasi via API `onWhatsApp` → langsung buka percakapan jika nomor terdaftar.
- **Real-time**: Pesan baru masuk otomatis muncul via SSE tanpa refresh halaman.

### Autentikasi Dashboard:

Dashboard menggunakan **halaman login** (`/login`) dengan form username + password. Setelah login berhasil, session token disimpan di **localStorage** browser dan digunakan untuk semua request API. Tersedia tombol **Logout** di header dashboard.

---

## Keamanan

### Lapisan Keamanan

| Lapisan | Implementasi |
|---------|-------------|
| **API Key** | Wajib diisi — server **refuse start** jika kosong |
| **Login Dashboard** | Username + password via halaman `/login` — session token UUID |
| **Autentikasi Multi-metode** | Bearer token, `X-API-Key` header, query param `?token=` |
| **Autentikasi SSE** | Semua SSE endpoint memerlukan token via `?token=` |
| **Security Headers** | `X-Content-Type-Options`, `X-Frame-Options`, `X-XSS-Protection`, `Referrer-Policy`, `Strict-Transport-Security` |
| **CORS** | Configurable via `CORS_ORIGIN` |
| **Rate Limiter** | Pairing: 5/60s, Send: 30/60s, Check-Number: 10/60s, Chat New: 10/60s |
| **Body Size Limit** | 100KB per request |
| **Message Length** | 64KB maksimal per pesan |
| **Input Validation** | Phone format (8-15 digit), JID format, sanitasi input |
| **Error 463 Handling** | Deteksi pembatasan WhatsApp → return 403 |
| **Request Tracing** | Setiap response memiliki `X-Request-Id` header |
| **Webhook Signature** | Opsional HMAC-SHA256 pada payload webhook |

### Best Practices Production

1. **API_KEY kuat:**
   ```bash
   openssl rand -hex 32
   # contoh: a7b3c9d1e2f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2
   ```

2. **CORS spesifik:**
   ```ini
   CORS_ORIGIN=https://dashboard.example.com
   ```

3. **Gunakan reverse proxy (Nginx) dengan HTTPS:**
   ```nginx
   location / {
     proxy_pass http://localhost:3000;
     proxy_set_header X-Forwarded-Proto $scheme;
     proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
     proxy_buffering off; # Penting untuk SSE!
   }
   ```
   Set `TRUST_PROXY=1` jika menggunakan Nginx.

4. **Jangan expose port 3000 langsung ke internet** tanpa reverse proxy.

---

## Troubleshooting

### Server tidak start: "API_KEY tidak dikonfigurasi"

Solusi: Set `API_KEY` di `.env`:
```ini
API_KEY=isi_dengan_string_acak
```
Atau untuk development:
```ini
REQUIRE_API_KEY=false
```

### QR Code tidak muncul

1. Pastikan nomor valid (8-15 digit, tanpa `+`)
2. Cek log server: `docker compose logs wa-bot`
3. Coba pairing ulang dengan method `code`
4. Jika tetap gagal, coba hapus session yang mungkin corrupt: `DELETE /api/sessions/:phone`

### Session terputus terus

- Exponential backoff akan mencoba reconnect otomatis (3s → 6s → 12s → max 5 menit)
- Jika logged out permanent, hapus session via `DELETE /api/sessions/:phone` lalu pairing ulang
- Cek kualitas internet server

### "Session belum terhubung" saat kirim pesan

1. Cek status session via `GET /api/sessions`
2. Jika `connected: false` tapi `registered: true`, tunggu auto-reconnect
3. Jika `registered: false`, lakukan pairing ulang

### Error: `Connection Closed`

Error Baileys yang umum terjadi saat:
- Koneksi internet tidak stabil
- WhatsApp mengirim ulang kode pairing
- Solusi: Coba lagi (endpoint sudah memiliki retry 3x otomatis)

### Error 463 / "tctoken" / "restricted"

Akun WhatsApp bot terkena pembatasan atau kontak memblokir nomor bot:
- Coba pairing ulang
- Jika terus terjadi, gunakan nomor WhatsApp lain

### Docker: port 3000 sudah dipakai

Ubah port di `docker-compose.yml`:
```yaml
environment:
  - PORT=3001
```
Lalu akses di `http://localhost:3001`.

### Log tidak muncul di dashboard

- SSE membutuhkan `proxy_buffering off` jika di belakang Nginx
- Cek koneksi EventSource di browser console (F12 > Console)
- Pastikan token valid

### Webhook test gagal

- Pastikan URL webhook dapat dijangkau dari server
- Cek tidak ada firewall yang memblokir
- Coba test via dashboard (tab Webhook > Test Webhook) atau via API:
  ```bash
  curl -X POST http://localhost:3000/api/webhook-test \
    -H "Authorization: Bearer $API_KEY"
  ```

### Chat baru tidak muncul setelah validasi nomor

- Pastikan nomor tujuan terdaftar di WhatsApp (validasi otomatis via `onWhatsApp`)
- Session bot harus dalam status **connected**
- Jika nomor valid, percakapan akan otomatis terbuka di sidebar chat
