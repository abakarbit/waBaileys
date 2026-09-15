# waBaileys — WhatsApp Baileys Alert Bot

> **waBaileys** adalah WhatsApp gateway / bot berbasis Node.js menggunakan library [Baileys](https://github.com/WhiskeySockets/Baileys). Mendukung **QR Code** dan **Pairing Code** untuk koneksi multi-device, REST API untuk mengirim pesan (teks/gambar/dokumen), webhook untuk notifikasi pesan masuk, chat web real-time, serta dashboard real-time dengan dark mode.

---

## Daftar Isi

**Memulai**
- [Arsitektur](#arsitektur)
- [Persyaratan Sistem](#persyaratan-sistem)
- [Pemasangan dengan Docker (Direkomendasikan)](#pemasangan-dengan-docker-direkomendasikan)
- [Pemasangan Manual](#pemasangan-manual)
- [Konfigurasi](#konfigurasi)
- [Quick Start: Kirim Pesan Pertama dalam 5 Menit](#quick-start-kirim-pesan-pertama-dalam-5-menit)

**SOP (Standard Operating Procedure)**
- [SOP 1 — Menghubungkan Nomor WhatsApp Baru](#sop-1--menghubungkan-nomor-whatsapp-baru)
- [SOP 2 — Mengirim Pesan dari Aplikasi Eksternal](#sop-2--mengirim-pesan-dari-aplikasi-eksternal)
- [SOP 3 — Menerima Pesan Masuk via Webhook](#sop-3--menerima-pesan-masuk-via-webhook)
- [SOP 4 — Memantau & Memulihkan Session](#sop-4--memantau--memulihkan-session)
- [SOP 5 — Mengganti Nomor Bot](#sop-5--mengganti-nomor-bot)
- [SOP 6 — Deploy ke Production](#sop-6--deploy-ke-production)
- [SOP 7 — Backup & Restore](#sop-7--backup--restore)

**Referensi API**
- [Konsep Dasar API](#konsep-dasar-api)
- [Referensi API Lengkap](#referensi-api-lengkap)
  - [Auth & User](#1-auth--user)
  - [Session Management](#2-session-management)
  - [Messaging](#3-messaging)
  - [Web Chat & Kontak](#4-web-chat--kontak)
  - [Webhook](#5-webhook-api)
  - [Streaming (SSE)](#6-streaming-sse)
  - [Sistem](#7-sistem)
- [Kode Error & Penanganan](#kode-error--penanganan)
- [Contoh Integrasi (curl / Node / PHP / Python)](#contoh-integrasi)

**Lanjutan**
- [Kirim Media (Gambar / Dokumen)](#kirim-media-gambar--dokumen)
- [Alur Pairing WhatsApp](#alur-pairing-whatsapp)
- [Multi Session](#multi-session)
- [Webhook](#webhook)
- [Integrasi dengan n8n](#integrasi-dengan-n8n)
- [Dashboard](#dashboard)
- [Keamanan](#keamanan)
- [Batasan yang Perlu Diketahui](#batasan-yang-perlu-diketahui)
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
| **Status pengiriman** real-time (✓ / ✓✓ / ✓✓ biru) | ✅ |
| **Daftar Kontak** per session | ✅ |
| **Mulai Chat Baru** (validasi nomor) | ✅ |
| **Unread Badge** percakapan | ✅ |
| **Hapus Percakapan** | ✅ |
| **Normalisasi LID → nomor** (anti percakapan ganda) | ✅ |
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

> **Catatan penulisan `.env`**: nilai yang mengandung spasi sebaiknya diapit kutip, contoh `DISPLAY_NAME="WhatsApp Bot"`. Docker `env_file` memang toleran tanpa kutip, tetapi script shell yang melakukan `source .env` akan error.

---

## Quick Start: Kirim Pesan Pertama dalam 5 Menit

Lima langkah dari nol sampai pesan terkirim.

**1. Siapkan konfigurasi**

```bash
cp .env.example .env
# Wajib isi dua baris ini:
#   API_KEY=<hasil: openssl rand -hex 32>
#   DEFAULT_PASSWORD=<password login dashboard>
```

**2. Jalankan server**

```bash
docker compose up -d --build
curl http://localhost:3000/health     # pastikan merespons
```

**3. Hubungkan nomor WhatsApp**

Buka `http://localhost:3000` → login → klik **Pair Nomor** → pilih **QR Code** → scan dari WhatsApp (*Perangkat Tertaut → Tautkan Perangkat*).

**4. Pastikan session sudah `connected`**

```bash
curl -H "X-API-Key: $API_KEY" http://localhost:3000/api/sessions
```

Tunggu sampai `"connected": true`.

**5. Kirim pesan**

```bash
curl -X POST http://localhost:3000/api/send \
  -H "X-API-Key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "phone": "6281111111111",
    "to": "6289876543210",
    "message": "Halo dari waBaileys!"
  }'
```

`phone` = nomor bot pengirim (yang sudah di-pair), `to` = nomor tujuan.

---

## SOP 1 — Menghubungkan Nomor WhatsApp Baru

**Tujuan**: menghubungkan satu nomor WhatsApp agar siap mengirim/menerima pesan.
**Prasyarat**: server berjalan, ponsel dengan WhatsApp aktif dan sinyal stabil.

| # | Langkah | Perintah / Aksi | Hasil yang Diharapkan |
|---|---------|-----------------|------------------------|
| 1 | Cek server hidup | `curl http://localhost:3000/health` | HTTP 200 |
| 2 | Pilih metode pairing | QR Code (disarankan) atau Pairing Code | — |
| 3a | **Metode QR** | `POST /api/pair` body `{"phone":"628...","method":"qr"}` | Response berisi `qr` (data URL base64) |
| 3b | **Metode Code** | `POST /api/pair` body `{"phone":"628...","method":"code"}` | Response berisi `code` (contoh `ABCD-12EF`), berlaku 5 menit |
| 4 | Tautkan di ponsel | WhatsApp → **Perangkat Tertaut** → *Tautkan Perangkat* (QR) atau *Tautkan dengan nomor telepon* (Code) | — |
| 5 | Verifikasi | `GET /api/sessions` | `connected: true`, `registered: true` |
| 6 | Uji kirim | `POST /api/send` ke nomor sendiri | `{"success": true, "id": "..."}` |

**Ketentuan penting**
- Format nomor: **kode negara tanpa `+` dan tanpa spasi** — contoh `6281234567890`, panjang 8–15 digit.
- Rate limit pairing: **5 permintaan / 60 detik** per IP.
- Satu nomor hanya boleh punya satu proses pairing aktif; permintaan paralel ditolak dengan HTTP 429.
- Jika nomor sudah terdaftar, `POST /api/pair` mengembalikan HTTP 409. Hapus dulu session bila ingin pairing ulang.

**Jika gagal**
1. Hapus session: `DELETE /api/sessions/628...`
2. Ulangi dari langkah 3 dengan metode berbeda (QR ↔ Code).
3. Pantau log real-time via dashboard tab *Activity Log* atau `GET /api/logs?token=<API_KEY>`.

---

## SOP 2 — Mengirim Pesan dari Aplikasi Eksternal

**Tujuan**: mengintegrasikan pengiriman WhatsApp ke aplikasi/ sistem lain.

**Langkah**

1. **Siapkan kredensial** — gunakan `API_KEY` (bukan session token dashboard) agar tidak kedaluwarsa. Simpan di environment variable aplikasi Anda, jangan hardcode.
2. **Pastikan session siap** — panggil `GET /api/sessions`, pilih nomor dengan `connected: true`.
3. **Validasi nomor tujuan** (opsional tapi disarankan) — `POST /api/check-number`. Mencegah pengiriman ke nomor yang tidak terdaftar.
4. **Kirim pesan** — `POST /api/send` (personal) atau `POST /api/send-group` (grup).
5. **Tangani response**:
   - `200` → simpan `id` pesan untuk pelacakan status.
   - `503` → session sedang terputus, jadwalkan ulang (retry).
   - `403` dengan `code: 463` → akun bot dibatasi WhatsApp, **hentikan pengiriman** dan lakukan investigasi.
6. **Pantau status pengiriman** (opsional) — aktifkan webhook dan dengarkan event `message.status`.

**Contoh alur retry yang benar**

```bash
# 1) Cek session
STATUS=$(curl -s -H "X-API-Key: $API_KEY" http://localhost:3000/api/sessions)

# 2) Kirim; bila 503 tunggu lalu ulangi (maksimal 3x)
for i in 1 2 3; do
  CODE=$(curl -s -o /tmp/resp.json -w "%{http_code}" \
    -X POST http://localhost:3000/api/send \
    -H "X-API-Key: $API_KEY" -H "Content-Type: application/json" \
    -d '{"phone":"6281111111111","to":"6289876543210","message":"Halo"}')
  [ "$CODE" = "200" ] && break
  [ "$CODE" = "403" ] && echo "Akun dibatasi, stop" && break
  sleep $((i * 5))
done
cat /tmp/resp.json
```

**Aturan operasional**
- Rate limit kirim: **30 pesan / 60 detik** per IP. Untuk volume lebih besar, beri jeda antar pesan (disarankan ≥ 1 detik) agar tidak memicu pembatasan WhatsApp.
- Panjang pesan maksimal **64 KB**; ukuran body request maksimal **100 KB** (media base64 besar sebaiknya dikirim via URL).
- Jangan mengirim pesan massal ke nomor yang tidak menyimpan kontak bot — risiko diblokir WhatsApp tinggi.

---

## SOP 3 — Menerima Pesan Masuk via Webhook

**Tujuan**: meneruskan pesan masuk ke sistem Anda (n8n, backend, CRM).

**Langkah**

1. **Siapkan endpoint penerima** — harus menerima `POST` JSON dan membalas **HTTP 2xx** dengan cepat (< 10 detik, sesuai `WEBHOOK_TIMEOUT_MS`).
2. **Daftarkan URL** — dua cara:
   - Permanen: set `WEBHOOK_URL` di `.env`, lalu restart.
   - Runtime (tanpa restart): `PUT /api/webhook-config` atau dashboard tab **Webhook**. Nilai runtime **menimpa** nilai env.
3. **Amankan endpoint** — pilih salah satu atau keduanya:
   - `WEBHOOK_SECRET` → server mengirim header `X-Webhook-Signature` (HMAC-SHA256 dari body).
   - `WEBHOOK_TOKEN` → server mengirim header `X-Webhook-Token` (cocok untuk n8n Header Auth).
4. **Uji koneksi** — `POST /api/webhook-test`. Endpoint Anda harus menerima event `test`.
5. **Verifikasi pengiriman** — `GET /api/webhook-log` untuk melihat riwayat sukses/gagal.
6. **Tangani kegagalan** — entry gagal dapat dikirim ulang via `POST /api/webhook-retry` atau tombol **⟳** di dashboard.

**Kontrak integrasi yang wajib dipenuhi penerima**
- Balas 2xx **secepatnya**, proses berat dilakukan asinkron. Respons lambat memicu timeout dan retry.
- Lakukan **deduplikasi** menggunakan field `id` (UUID unik per event). Retry otomatis dapat mengirim event yang sama lebih dari sekali.
- Abaikan event yang tidak dikenal agar tahan terhadap penambahan event baru di masa depan.

---

## SOP 4 — Memantau & Memulihkan Session

**Pemeriksaan rutin**

| Frekuensi | Aksi | Perintah | Kondisi normal |
|-----------|------|----------|----------------|
| Tiap menit (monitoring) | Health check | `GET /health` | HTTP 200, `status: "connected"` |
| Tiap jam | Status tiap session | `GET /api/sessions` | Semua `connected: true` |
| Harian | Tinjau log error | Dashboard *Activity Log* | Tidak ada error berulang |
| Harian | Tinjau webhook | `GET /api/webhook-log` | Mayoritas `result: "success"` |

**Contoh healthcheck untuk monitoring eksternal**

```bash
curl -fsS http://localhost:3000/health \
  | grep -q '"status":"connected"' || echo "ALERT: tidak ada session terhubung"
```

**Matriks pemulihan**

| Gejala | Penyebab umum | Tindakan |
|--------|---------------|----------|
| `connected: false`, `registered: true` | Koneksi terputus sementara | Tunggu auto-reconnect (3s → 6s → 12s → maks 5 menit). Tidak perlu intervensi. |
| `connected: false` terus > 15 menit | Session ditolak server WhatsApp | Restart container; bila tetap, hapus session lalu pairing ulang (SOP 1). |
| `registered: false` | Pairing belum selesai | Ulangi pairing (SOP 1). |
| HTTP 403 `code: 463` saat kirim | Akun dibatasi WhatsApp / diblokir kontak | Hentikan pengiriman massal. Pairing ulang atau ganti nomor (SOP 5). |
| Session hilang setelah restart | Direktori auth tidak ter-mount | Pastikan volume `./auth_info:/app/auth_info` ada di `docker-compose.yml`. |

---

## SOP 5 — Mengganti Nomor Bot

Gunakan bila nomor lama diblokir, dibatasi, atau memang perlu diganti.

1. **Catat nomor lama** — `GET /api/sessions`.
2. **Hentikan trafik** ke nomor lama di sisi aplikasi Anda.
3. **Hapus session lama** — `DELETE /api/sessions/<nomor_lama>`.
   > Perintah ini **menghapus permanen** kredensial di `AUTH_DIR/<nomor>/`. Nomor harus di-pair ulang untuk dipakai kembali.
4. **Pair nomor baru** — ikuti SOP 1.
5. **Perbarui konfigurasi aplikasi** — ganti nilai `phone` di semua pemanggilan `/api/send` dan `/api/send-group`.
6. **Uji** — kirim satu pesan percobaan dan pastikan `success: true`.

---

## SOP 6 — Deploy ke Production

**Checklist sebelum go-live**

- [ ] `API_KEY` dibuat acak minimal 32 karakter: `openssl rand -hex 32`
- [ ] `DEFAULT_PASSWORD` kuat dan unik (bukan nilai contoh)
- [ ] `REQUIRE_API_KEY` **tidak** di-set ke `false`
- [ ] `CORS_ORIGIN` diisi domain spesifik, bukan `*`
- [ ] Berada di belakang reverse proxy dengan HTTPS
- [ ] `TRUST_PROXY=1` di-set saat memakai reverse proxy (agar rate limit membaca IP asli)
- [ ] Port aplikasi **tidak** diekspos langsung ke internet
- [ ] Volume `auth_info` berada di penyimpanan persisten dan masuk cakupan backup
- [ ] Monitoring `GET /health` aktif
- [ ] `WEBHOOK_SECRET` dan/atau `WEBHOOK_TOKEN` di-set bila webhook dipakai

**Konfigurasi Nginx**

```nginx
location / {
  proxy_pass http://localhost:3000;
  proxy_set_header Host              $host;
  proxy_set_header X-Real-IP         $remote_addr;
  proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;

  # WAJIB untuk SSE (log, pairing, chat) — tanpa ini stream tidak mengalir
  proxy_buffering off;
  proxy_cache off;
  proxy_read_timeout 24h;
}
```

**Verifikasi setelah deploy**

```bash
curl -fsS https://domain-anda.com/health
curl -fsS -o /dev/null -w "%{http_code}\n" https://domain-anda.com/api/sessions   # harus 401
curl -fsS -H "X-API-Key: $API_KEY" https://domain-anda.com/api/sessions           # harus 200
```

---

## SOP 7 — Backup & Restore

**Yang wajib di-backup**

| Item | Lokasi | Kritis |
|------|--------|--------|
| Kredensial session WhatsApp | `auth_info/<nomor>/` | ✅ Ya — hilang berarti wajib pairing ulang |
| Konfigurasi | `.env` | ✅ Ya |
| Riwayat chat, log, webhook log | *in-memory* | ❌ Tidak dapat di-backup (hilang saat restart) |

**Backup**

```bash
docker compose stop                       # hindari menyalin file saat sedang ditulis
tar czf backup-wabaileys-$(date +%F).tar.gz auth_info .env
docker compose start
```

**Restore**

```bash
tar xzf backup-wabaileys-2025-01-01.tar.gz
docker compose up -d --build
curl -H "X-API-Key: $API_KEY" http://localhost:3000/api/sessions   # pastikan pulih
```

> Direktori `auth_info` berisi kredensial setara akses penuh ke akun WhatsApp. Simpan backup terenkripsi dan batasi hak aksesnya.

---

## Konsep Dasar API

Pahami empat hal berikut sebelum menggunakan API.

### 1. Base URL

```
http://<host>:<PORT>        # default PORT=3000
```

Seluruh endpoint API berada di bawah prefix `/api`, kecuali `/health`, `/login`, dan `/dashboard`.

### 2. Autentikasi

Semua endpoint `/api/*` wajib menyertakan kredensial, **kecuali** `POST /api/login`. Tersedia tiga cara — pilih salah satu:

| Cara | Format | Kapan dipakai |
|------|--------|---------------|
| Header Bearer | `Authorization: Bearer <kredensial>` | Umum, direkomendasikan |
| Header API Key | `X-API-Key: <API_KEY>` | Integrasi server-to-server, n8n Header Auth |
| Query parameter | `?token=<kredensial>` | **Wajib** untuk endpoint SSE (`EventSource` tidak bisa mengirim header) |

Nilai `<kredensial>` dapat berupa:

- **`API_KEY`** — statis, tidak kedaluwarsa. Untuk aplikasi/服务 eksternal.
- **Session token** — hasil `POST /api/login`, berlaku **24 jam** dan diperpanjang setiap kali dipakai. Untuk dashboard.

```bash
# Ketiganya setara
curl -H "Authorization: Bearer $API_KEY" http://localhost:3000/api/sessions
curl -H "X-API-Key: $API_KEY"            http://localhost:3000/api/sessions
curl "http://localhost:3000/api/sessions?token=$API_KEY"
```

### 3. Format Nomor & JID

| Istilah | Format | Contoh |
|---------|--------|--------|
| **Nomor** (`phone`, `to`) | Digit saja, diawali kode negara, tanpa `+` | `6281234567890` |
| **JID personal** | `<nomor>@s.whatsapp.net` | `6281234567890@s.whatsapp.net` |
| **JID grup** (`groupJid`) | `<nomor>-<id>@g.us` | `6281234567890-1234567890@g.us` |

Parameter `to` menerima **nomor polos maupun JID**; server menormalkan secara otomatis.

> **Normalisasi LID (penting)**
> WhatsApp modern mengalamatkan pengguna dengan *LID* (contoh `9517714669783@lid`) yang berbeda dari nomor teleponnya. Server otomatis mengubah LID menjadi JID nomor (`@s.whatsapp.net`) pada seluruh penyimpanan pesan, daftar percakapan, kontak, dan webhook. Dampaknya: **satu kontak selalu menjadi satu percakapan**, tidak terpecah antara versi LID dan versi nomor. Aplikasi Anda cukup bekerja dengan nomor.

### 4. Response & Status Code

Response selalu JSON. Sukses umumnya memuat `success: true`, kegagalan memuat `error` berisi pesan dalam Bahasa Indonesia.

```jsonc
// Sukses
{ "success": true, "id": "3EB0C7..." }

// Gagal
{ "error": "Session belum terhubung" }
```

Setiap response menyertakan header `X-Request-Id` (8 karakter) yang berguna untuk korelasi saat menelusuri log.

---

## Referensi API Lengkap

Ringkasan seluruh endpoint. Kolom **Auth** menandakan perlu kredensial; **Limit** adalah rate limit per IP.

### Ringkasan

| # | Method | Endpoint | Auth | Limit | Fungsi |
|---|--------|----------|:----:|-------|--------|
| 1 | `POST` | `/api/login` | ❌ | — | Login → session token |
| 2 | `GET` | `/api/me` | ✅ | — | Info user aktif |
| 3 | `PUT` | `/api/me` | ✅ | — | Ubah display name (khusus session token) |
| 4 | `POST` | `/api/logout` | ✅ | — | Akhiri session dashboard |
| 5 | `GET` | `/api/sessions` | ✅ | — | Daftar session WhatsApp |
| 6 | `POST` | `/api/pair` | ✅ | 5/60s | Pairing nomor (QR / code) |
| 7 | `GET` | `/api/pairing-status/:phone` | ✅ | — | Status pairing satu nomor |
| 8 | `DELETE` | `/api/sessions/:phone` | ✅ | — | Hapus session + kredensial |
| 9 | `POST` | `/api/send` | ✅ | 30/60s | Kirim pesan personal |
| 10 | `POST` | `/api/send-group` | ✅ | 30/60s | Kirim pesan grup |
| 11 | `POST` | `/api/check-number` | ✅ | 10/60s | Cek nomor terdaftar di WhatsApp |
| 12 | `GET` | `/api/chat/conversations/:phone` | ✅ | — | Daftar percakapan |
| 13 | `GET` | `/api/chat/messages/:phone` | ✅ | — | Riwayat pesan satu percakapan |
| 14 | `DELETE` | `/api/chat/conversations/:phone/:jid` | ✅ | — | Hapus percakapan dari memori |
| 15 | `POST` | `/api/chat/new` | ✅ | 10/60s | Validasi nomor untuk chat baru |
| 16 | `GET` | `/api/contacts/:phone` | ✅ | — | Daftar kontak session |
| 17 | `GET` | `/api/webhook-config` | ✅ | — | Baca konfigurasi webhook |
| 18 | `PUT` | `/api/webhook-config` | ✅ | — | Ubah webhook saat runtime |
| 19 | `POST` | `/api/webhook-config/reset` | ✅ | — | Kembalikan webhook ke nilai env |
| 20 | `GET` | `/api/webhook-events` | ✅ | — | Daftar event yang didukung |
| 21 | `POST` | `/api/webhook-test` | ✅ | — | Kirim event uji |
| 22 | `GET` | `/api/webhook-log` | ✅ | — | Riwayat pengiriman webhook |
| 23 | `POST` | `/api/webhook-retry` | ✅ | — | Kirim ulang delivery gagal |
| 24 | `GET` | `/api/logs` | ✅ | — | SSE — log server |
| 25 | `GET` | `/api/pairing-stream` | ✅ | — | SSE — status pairing |
| 26 | `GET` | `/api/chat/stream` | ✅ | — | SSE — pesan & status chat |
| 27 | `GET` | `/health` | ❌ | — | Health check |

---

### 1. Auth & User

#### `POST /api/login`

Menukar username + password dengan session token. Satu-satunya endpoint tanpa autentikasi.

**Request**

```http
POST /api/login
Content-Type: application/json

{ "username": "admin", "password": "<DEFAULT_PASSWORD>" }
```

| Field | Tipe | Wajib | Keterangan |
|-------|------|:-----:|------------|
| `username` | string | ✅ | Harus sama dengan `DEFAULT_USERNAME` |
| `password` | string | ✅ | `DEFAULT_PASSWORD`; bila env tersebut kosong, gunakan `API_KEY` |

**Response `200`**

```json
{
  "success": true,
  "token": "6a4e2523-a1e7-4259-99ec-752e5c7ddd1a",
  "user": { "username": "admin", "displayName": "WhatsApp Bot" }
}
```

**Error**: `400` field kurang · `401` username/password salah.

> Token berlaku 24 jam sejak aktivitas terakhir. Untuk integrasi mesin-ke-mesin, gunakan `API_KEY` agar tidak perlu login ulang.

---

#### `GET /api/me`

**Response `200`**

```json
{
  "user": { "username": "admin", "displayName": "WhatsApp Bot" },
  "authType": "session"
}
```

`authType` bernilai `session` (login dashboard) atau `apikey`.

---

#### `PUT /api/me`

Mengubah nama tampilan. **Hanya berlaku untuk session token** karena nama disimpan per session login.

```http
PUT /api/me
Authorization: Bearer <session_token>
Content-Type: application/json

{ "displayName": "Bot Notifikasi" }
```

**Error**: `400` bila autentikasi memakai `API_KEY` atau `displayName` kosong · `401` session tidak valid.

---

#### `POST /api/logout`

Menghapus session token. Response: `{ "success": true, "message": "Logged out" }`.

---

### 2. Session Management

#### `GET /api/sessions`

Menampilkan seluruh session beserta statusnya. **Panggil endpoint ini sebelum mengirim pesan.**

**Response `200`**

```json
{
  "sessions": [
    {
      "phone": "6281234567890",
      "connected": true,
      "registered": true,
      "jid": "6281234567890:19@s.whatsapp.net",
      "pairing": null
    }
  ]
}
```

| Field | Arti |
|-------|------|
| `connected` | Socket ke WhatsApp aktif. **Harus `true` agar bisa mengirim.** |
| `registered` | Pairing sudah selesai. `false` berarti nomor perlu di-pair. |
| `jid` | Identitas WhatsApp session (menyertakan nomor perangkat) |
| `pairing` | Info kode pairing bila sedang berlangsung, selain itu `null` |

---

#### `POST /api/pair`

Memulai pairing nomor baru. Lihat [SOP 1](#sop-1--menghubungkan-nomor-whatsapp-baru).

| Field | Tipe | Wajib | Default | Keterangan |
|-------|------|:-----:|---------|------------|
| `phone` | string | ✅ | — | 8–15 digit, tanpa `+` |
| `method` | string | ❌ | `"code"` | `"qr"` atau `"code"` |

**Response — `method: "qr"`**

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

Tampilkan nilai `qr` langsung sebagai `<img src="...">`.

**Response — `method: "code"`**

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

**Error**: `400` format nomor salah · `409` session sudah terdaftar · `429` pairing lain sedang berjalan atau rate limit · `500` gagal membuat session.

---

#### `GET /api/pairing-status/:phone`

```json
{
  "pairing": { "code": "ABCD-12EF", "time": 1712345678000, "expiresAt": 1712345978000 },
  "connected": false,
  "registered": false
}
```

Bila session tidak ditemukan: `{ "pairing": null }`.

---

#### `DELETE /api/sessions/:phone`

Menghentikan session dan **menghapus permanen** kredensial di `AUTH_DIR/<phone>/`.

```json
{ "message": "Session dihapus" }
```

> Tindakan ini tidak dapat dibatalkan. Nomor wajib di-pair ulang untuk digunakan kembali.

---

### 3. Messaging

#### `POST /api/send`

Mengirim pesan personal (teks, gambar, atau dokumen).

| Field | Tipe | Wajib | Keterangan |
|-------|------|:-----:|------------|
| `phone` | string | ✅ | Nomor bot **pengirim**, harus `connected` |
| `to` | string | ✅ | Nomor atau JID **tujuan** |
| `message` | string | ✅ | Teks pesan, atau caption bila mengirim media (maks 64 KB) |
| `type` | string | ❌ | `"text"` (default), `"image"`, `"document"` |
| `image` / `imageUrl` | string | ⬥ | Base64 atau URL — wajib saat `type: "image"` |
| `document` / `documentUrl` | string | ⬥ | Base64 atau URL — wajib saat `type: "document"` |
| `fileName` | string | ❌ | Nama file dokumen |
| `mimetype` | string | ❌ | Default `application/octet-stream` |

```bash
curl -X POST http://localhost:3000/api/send \
  -H "X-API-Key: $API_KEY" -H "Content-Type: application/json" \
  -d '{"phone":"6281111111111","to":"6289876543210","message":"Halo!"}'
```

**Response `200`** — `id` adalah ID pesan WhatsApp, simpan untuk melacak event `message.status`.

```json
{ "success": true, "id": "3EB0C767D0C6D7C9A0F1" }
```

**Error**

| Kode | Arti | Tindakan |
|------|------|----------|
| `400` | Field wajib kosong / format nomor salah / konten media tidak valid | Perbaiki request |
| `404` | Session pengirim tidak ada | Pair nomor tersebut |
| `403` (`code: 463`) | Akun bot dibatasi atau diblokir kontak | Hentikan pengiriman, lihat SOP 5 |
| `429` | Melebihi 30 pesan/60 detik | Beri jeda lalu ulangi |
| `503` | Session belum terhubung | Tunggu reconnect, lalu ulangi |

---

#### `POST /api/send-group`

Sama seperti `/api/send`, tetapi tujuannya grup.

| Field | Tipe | Wajib | Keterangan |
|-------|------|:-----:|------------|
| `phone` | string | ✅ | Nomor bot pengirim |
| `groupJid` | string | ✅ | JID grup, contoh `6281234567890-1234567890@g.us` |
| `message` | string | ✅ | Teks / caption |

Parameter media identik dengan `/api/send`.

> **Cara memperoleh `groupJid`**: kirim satu pesan ke grup dari ponsel yang terhubung, lalu baca `jid` pada webhook `message.incoming` atau pada `GET /api/chat/conversations/:phone`.

---

#### `POST /api/check-number`

Memeriksa apakah nomor terdaftar di WhatsApp. Membutuhkan **minimal satu session terhubung**.

```json
// Request
{ "phone": "6289876543210" }

// Terdaftar
{ "success": true, "exists": true, "jid": "6289876543210@s.whatsapp.net", "phone": "6289876543210" }

// Tidak terdaftar
{ "success": true, "exists": false, "phone": "6289876543210" }
```

**Error**: `400` format salah · `503` tidak ada session terhubung.

---

### 4. Web Chat & Kontak

> Riwayat percakapan disimpan **di memori** (maksimal 2000 pesan untuk seluruh session) dan **hilang saat server restart**. Untuk arsip permanen, simpan sendiri data dari webhook `message.incoming`.

#### `GET /api/chat/conversations/:phone`

Daftar percakapan satu session, terurut dari yang terbaru.

```json
{
  "conversations": [
    {
      "jid": "62123456789@s.whatsapp.net",
      "pushName": "Budi",
      "lastMsg": {
        "phone": "62895326124748",
        "jid": "62123456789@s.whatsapp.net",
        "fromMe": true,
        "text": "Halo",
        "msgType": "text",
        "id": "3EB039BA50A5B8DFBD8C7B",
        "timestamp": 1789457778,
        "ack": 4
      }
    }
  ]
}
```

Berkat normalisasi LID, satu kontak selalu muncul sebagai **satu** entri.

---

#### `GET /api/chat/messages/:phone?jid=<jid>&limit=<n>`

| Query | Wajib | Default | Keterangan |
|-------|:-----:|---------|------------|
| `jid` | ✅ | — | JID percakapan |
| `limit` | ❌ | `50` | Maksimal `200` |

```json
{
  "messages": [
    {
      "phone": "62895326124748",
      "jid": "62123456789@s.whatsapp.net",
      "fromMe": true,
      "text": "Halo",
      "msgType": "text",
      "id": "3EB05CE1DC63A04BFF07DD",
      "timestamp": 1789456756,
      "ack": 4
    }
  ]
}
```

**Nilai `ack`** (khusus pesan `fromMe: true`):

| `ack` | Arti | Tampilan dashboard |
|:-----:|------|--------------------|
| `0` | Gagal | `!` |
| `1` | Menunggu | ⏱ |
| `2` | Terkirim ke server | ✓ |
| `3` | Sampai ke penerima | ✓✓ |
| `4` | Dibaca | ✓✓ biru |
| `5` | Voice note diputar | ✓✓ biru |

---

#### `DELETE /api/chat/conversations/:phone/:jid`

Menghapus pesan percakapan **dari memori server saja** — tidak menghapus apa pun di WhatsApp.

```json
{ "success": true, "removed": 12 }
```

---

#### `POST /api/chat/new`

Memvalidasi nomor sebelum memulai percakapan baru.

```json
// Request
{ "phone": "6281111111111", "to": "6289876543210" }

// Response
{ "success": true, "jid": "6289876543210@s.whatsapp.net", "exists": true }
```

**Error**: `400` format salah · `404` nomor tidak terdaftar di WhatsApp · `503` session belum terhubung.

---

#### `GET /api/contacts/:phone`

Daftar kontak yang dikenal session, sudah **dideduplikasi per nomor** dan terurut menurut nama.

```json
{
  "success": true,
  "total": 1,
  "contacts": [
    {
      "jid": "62123456789@s.whatsapp.net",
      "phone": "62123456789",
      "name": "Muhammad Abu Bakar",
      "pushName": "",
      "shortName": "",
      "isBusiness": false,
      "isMyContact": false
    }
  ]
}
```

**Cara kontak terkumpul**
- Session baru: dari sinkronisasi riwayat saat pertama terhubung.
- Session lama: bertambah seiring interaksi pesan masuk.
- Data dipertahankan di `AUTH_DIR/<phone>/contacts.json` sehingga tetap ada setelah restart.

Bila daftar masih kosong, server otomatis memakai nomor dari percakapan yang tersimpan sebagai cadangan. **Error**: `404` session tidak ada · `503` session belum terhubung.

---

### 5. Webhook API

#### `GET /api/webhook-config`

```json
{
  "url": "https://hook.example.com/wa",
  "secretConfigured": true,
  "tokenConfigured": false,
  "runtimeUrl": "https://hook.example.com/wa",
  "runtimeSecretConfigured": true,
  "runtimeTokenConfigured": false,
  "envUrl": "",
  "timeoutMs": 10000,
  "retries": 2
}
```

Nilai rahasia tidak pernah dikembalikan — hanya status terkonfigurasi atau tidak. `url` adalah nilai efektif (runtime mengungguli env).

---

#### `PUT /api/webhook-config`

Mengubah konfigurasi saat runtime, **berlaku langsung tanpa restart**. Field yang tidak dikirim tidak diubah; kirim string kosong untuk menghapus.

```json
{
  "url": "https://hook.example.com/wa",
  "secret": "rahasia_hmac",
  "token": "rahasia_header"
}
```

**Error**: `400` bila `url` tidak diawali `http://` atau `https://`.

---

#### `POST /api/webhook-config/reset`

Menghapus seluruh nilai runtime dan kembali memakai nilai dari `.env`.

---

#### `GET /api/webhook-events`

```json
{
  "events": [
    { "event": "message.incoming", "description": "Pesan baru masuk dari kontak", "icon": "inbox" },
    { "event": "message.status",   "description": "Status pengiriman pesan (sent/delivered/read/error)", "icon": "check-circle" },
    { "event": "connection.open",  "description": "Session WhatsApp berhasil terhubung", "icon": "link" },
    { "event": "connection.close", "description": "Session WhatsApp terputus", "icon": "unlink" },
    { "event": "test",             "description": "Event test untuk verifikasi webhook", "icon": "zap" }
  ]
}
```

---

#### `POST /api/webhook-test`

Mengirim event `test` ke URL webhook aktif.

```json
// Sukses
{ "success": true, "statusCode": 200, "note": "Webhook diterima..." }

// Gagal — `hint` berisi saran perbaikan spesifik
{ "error": "Endpoint merespons HTTP 404", "success": false, "statusCode": 404, "hint": "404 dari n8n = webhook tidak terdaftar..." }
```

**Error**: `400` URL belum diatur · `502` endpoint tidak dapat dihubungi atau membalas non-2xx.

---

#### `GET /api/webhook-log`

100 pengiriman terakhir, terbaru di awal.

```json
{
  "log": [
    {
      "index": 42,
      "time": 1712345678000,
      "event": "message.incoming",
      "statusCode": 200,
      "result": "success",
      "error": null,
      "url": "https://hook.example.com/wa"
    }
  ]
}
```

> Gunakan field **`index`** (bukan posisi array) sebagai parameter `POST /api/webhook-retry`.

---

#### `POST /api/webhook-retry`

```json
// Request — index diambil dari /api/webhook-log
{ "index": 42 }

// Response
{ "success": true, "statusCode": 200 }
```

**Error**: `400` index tidak valid · `502` pengiriman ulang gagal.

---

### 6. Streaming (SSE)

Tiga endpoint *Server-Sent Events* untuk pembaruan real-time tanpa polling. Karena `EventSource` tidak dapat mengirim header, **autentikasi memakai `?token=`**.

```js
const es = new EventSource('/api/chat/stream?token=' + token);
es.onmessage = (e) => console.log(JSON.parse(e.data));
es.onerror   = () => es.close();
```

Setiap stream mengirim komentar *heartbeat* (`: heartbeat`) tiap 20 detik agar koneksi tetap hidup. Di belakang Nginx, `proxy_buffering off` wajib diaktifkan.

#### `GET /api/logs?token=<kredensial>`

Log server; saat tersambung, hingga 500 entri terakhir langsung dikirim.

```
data: {"time":1712345678000,"level":"info","msg":"[628xxx] Terhubung"}
```

#### `GET /api/pairing-stream?token=<kredensial>`

Status pairing; kondisi seluruh session dikirim lebih dulu saat tersambung.

```
data: {"phone":"628xxx","code":"ABCD-12EF","status":"pairing","connected":false,"registered":false}
data: {"phone":"628xxx","qr":"data:image/png;base64,...","status":"qr"}
data: {"phone":"628xxx","status":"paired","connected":true,"registered":true}
```

Nilai `status`: `idle` · `pairing` · `qr` · `paired` · `removed`.

#### `GET /api/chat/stream?token=<kredensial>`

Dua jenis payload — **bedakan dengan field `kind`**.

```
// Pesan masuk baru (tanpa field `kind`)
data: {"phone":"628xxx","jid":"6289...@s.whatsapp.net","from":"6289...","isGroup":false,"fromMe":false,"text":"Halo","msgType":"conversation","id":"3EB0...","timestamp":1712345678,"pushName":"Budi"}

// Perubahan status pesan keluar
data: {"kind":"status","phone":"628xxx","jid":"6289...@s.whatsapp.net","id":"3EB0...","ack":4,"statusName":"read","fromMe":true}
```

Stream ini mencakup **semua session**; saring sendiri berdasarkan field `phone`.

---

### 7. Sistem

#### `GET /health`

Tanpa autentikasi — untuk monitoring dan healthcheck container.

```json
{
  "status": "connected",
  "uptime": 3600.5,
  "sessionCount": 2,
  "sessions": [
    { "phone": "6281234567890", "connected": true, "registered": true, "jid": "...", "pairing": null }
  ]
}
```

`status` bernilai `connected` bila **minimal satu** session terhubung, selain itu `disconnected`.

---

## Kode Error & Penanganan

| Kode | Makna | Penyebab umum | Tindakan yang disarankan |
|:----:|-------|---------------|--------------------------|
| `400` | Bad Request | Field wajib kosong, format nomor salah, URL webhook tidak valid | Perbaiki request. **Jangan** retry tanpa perubahan. |
| `401` | Unauthorized | Kredensial tidak dikirim / salah / session kedaluwarsa | Periksa `API_KEY`, atau login ulang. |
| `404` | Not Found | Session belum di-pair, nomor tidak terdaftar di WhatsApp | Pair nomor, atau validasi tujuan lebih dulu. |
| `409` | Conflict | Nomor sudah terdaftar saat mencoba pairing | Hapus session dulu bila memang ingin pairing ulang. |
| `429` | Too Many Requests | Melewati rate limit, atau pairing ganda | Tunggu lalu ulangi dengan *exponential backoff*. |
| `403` | Forbidden (`code: 463`) | Akun bot dibatasi WhatsApp / diblokir kontak | **Hentikan pengiriman.** Lihat SOP 5. |
| `500` | Internal Error | Kegagalan tak terduga di sisi server | Periksa log; sertakan `X-Request-Id` saat melapor. |
| `502` | Bad Gateway | Endpoint webhook tidak dapat dihubungi / balas non-2xx | Periksa ketersediaan endpoint penerima. |
| `503` | Service Unavailable | Session belum terhubung | Tunggu auto-reconnect lalu ulangi. |

**Pola penanganan yang disarankan**

| Kelompok | Kode | Perlakuan |
|----------|------|-----------|
| Kesalahan input | `400` `404` `409` | Perbaiki data, jangan retry otomatis |
| Kesalahan kredensial | `401` | Perbarui kredensial, jangan retry otomatis |
| Gangguan sementara | `429` `500` `502` `503` | Retry dengan backoff (contoh 5s → 15s → 45s) |
| Pembatasan akun | `403` `code: 463` | Hentikan proses, perlu tindakan manusia |

---

## Contoh Integrasi

### curl

```bash
export API="http://localhost:3000"
export KEY="api_key_anda"

# Cek session
curl -s -H "X-API-Key: $KEY" "$API/api/sessions"

# Kirim teks
curl -s -X POST "$API/api/send" \
  -H "X-API-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"phone":"6281111111111","to":"6289876543210","message":"Halo"}'

# Kirim gambar dari URL
curl -s -X POST "$API/api/send" \
  -H "X-API-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"phone":"6281111111111","to":"6289876543210","type":"image",
       "imageUrl":"https://example.com/foto.jpg","message":"Caption"}'
```

### Node.js

```js
const API = 'http://localhost:3000';
const KEY = process.env.WA_API_KEY;

async function sendWhatsApp(from, to, message) {
  const res = await fetch(`${API}/api/send`, {
    method: 'POST',
    headers: { 'X-API-Key': KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: from, to, message }),
  });

  const data = await res.json();
  if (!res.ok) {
    if (res.status === 503) throw new Error('RETRY: session belum terhubung');
    if (data.code === 463)  throw new Error('STOP: akun bot dibatasi');
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data.id;
}

sendWhatsApp('6281111111111', '6289876543210', 'Halo dari Node')
  .then((id) => console.log('Terkirim:', id))
  .catch(console.error);
```

### PHP

```php
<?php
function sendWhatsApp(string $from, string $to, string $message): string {
    $ch = curl_init('http://localhost:3000/api/send');
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER     => [
            'X-API-Key: ' . getenv('WA_API_KEY'),
            'Content-Type: application/json',
        ],
        CURLOPT_POSTFIELDS => json_encode([
            'phone'   => $from,
            'to'      => $to,
            'message' => $message,
        ]),
    ]);

    $body = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    $data = json_decode($body, true);
    if ($code !== 200) {
        throw new RuntimeException($data['error'] ?? "HTTP $code");
    }
    return $data['id'];
}
```

### Python

```python
import os, requests

API = "http://localhost:3000"
KEY = os.environ["WA_API_KEY"]

def send_whatsapp(sender: str, to: str, message: str) -> str:
    r = requests.post(
        f"{API}/api/send",
        headers={"X-API-Key": KEY},
        json={"phone": sender, "to": to, "message": message},
        timeout=30,
    )
    data = r.json()
    if r.status_code != 200:
        raise RuntimeError(data.get("error", f"HTTP {r.status_code}"))
    return data["id"]
```

### Penerima webhook (Express) dengan verifikasi signature

```js
const express = require('express');
const crypto = require('crypto');

const app = express();
const SECRET = process.env.WEBHOOK_SECRET;
const seen = new Set();   // deduplikasi sederhana

// Perlu raw body agar signature dapat diverifikasi
app.post('/wa', express.raw({ type: 'application/json' }), (req, res) => {
  if (SECRET) {
    const expected = crypto.createHmac('sha256', SECRET).update(req.body).digest('hex');
    const received = req.headers['x-webhook-signature'] || '';
    if (expected.length !== received.length ||
        !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received))) {
      return res.sendStatus(401);
    }
  }

  const payload = JSON.parse(req.body);

  // Balas cepat lebih dulu; proses berat dilakukan setelahnya
  res.sendStatus(200);

  if (seen.has(payload.id)) return;   // event duplikat dari retry
  seen.add(payload.id);

  if (payload.event === 'message.incoming') {
    console.log('Pesan dari', payload.data.from, ':', payload.data.text);
  }
});

app.listen(4000);
```

---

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

> `index` diambil dari field **`index`** pada setiap entri `GET /api/webhook-log` — bukan posisi dalam array. Selalu baca log lebih dulu untuk memperoleh nilainya.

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
- **Event yang Dikirim** — Daftar 5 event webhook yang didukung dengan ikon dan deskripsi.
- **Informasi Webhook** — Dokumentasi header HTTP dan contoh payload yang dikirim.
- **Webhook Delivery Log** — Riwayat pengiriman webhook dengan status sukses/gagal, URL tujuan, dan tombol **⟳** untuk retry delivery yang gagal.

### Web Chat Tab

Tab ini menyediakan antarmuka chat real-time:
- **Sidebar**: Pilih session bot → search percakapan → daftar percakapan dengan preview pesan terakhir dan waktu. Setiap percakapan memiliki tombol **🗑️** untuk hapus.
- **Unread Badge**: Badge hijau dengan jumlah pesan baru yang belum dibaca per percakapan.
- **Chat Area**: Gelembung pesan bergaya WhatsApp — masuk di kiri, keluar di kanan — lengkap dengan pemisah tanggal (*Hari ini*, *Kemarin*) dan jam.
- **Status pengiriman**: Pesan keluar menampilkan ⏱ (menunggu) → ✓ (terkirim) → ✓✓ (sampai) → ✓✓ biru (dibaca), diperbarui real-time via SSE.
- **Daftar Kontak**: Tombol kontak di sidebar menampilkan kontak session, sudah dideduplikasi per nomor.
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

## Batasan yang Perlu Diketahui

Pahami batasan berikut sebelum merancang integrasi.

### Data yang hilang saat restart

Server tidak memakai database. Berikut status persistensi tiap data:

| Data | Persisten? | Lokasi | Dampak saat restart |
|------|:----------:|--------|---------------------|
| Kredensial session WhatsApp | ✅ | `AUTH_DIR/<phone>/` | Aman — session pulih otomatis |
| Daftar kontak | ✅ | `AUTH_DIR/<phone>/contacts.json` | Aman |
| Konfigurasi webhook dari `.env` | ✅ | `.env` | Aman |
| Konfigurasi webhook runtime (via API/dashboard) | ❌ | memori | Kembali ke nilai `.env` |
| Riwayat chat | ❌ | memori (maks 2000 pesan) | Hilang |
| Log server | ❌ | memori (maks 500 entri) | Hilang |
| Log pengiriman webhook | ❌ | memori (maks 200 entri) | Hilang |
| Session login dashboard | ❌ | memori | Pengguna perlu login ulang |

> **Implikasi**: jangan menjadikan `/api/chat/messages` sebagai sumber arsip percakapan. Bila butuh riwayat permanen, simpan sendiri data dari webhook `message.incoming` ke database Anda.

### Batas kapasitas

| Batas | Nilai | Catatan |
|-------|-------|---------|
| Ukuran body request | 100 KB | Kirim media besar via URL, bukan base64 |
| Panjang pesan | 64 KB | Teks dipotong bila melebihi |
| Penyimpanan pesan | 2000 pesan | Berlaku untuk **seluruh** session, yang terlama dibuang |
| Riwayat per permintaan | 200 pesan | Parameter `limit` pada `/api/chat/messages` |
| Kedaluwarsa session login | 24 jam | Diperpanjang setiap kali dipakai |
| Masa berlaku kode pairing | 5 menit | Setelahnya harus minta kode baru |

### Perilaku rate limit

Rate limit dihitung per kombinasi **alamat IP + endpoint**. Bila server berada di belakang reverse proxy dan `TRUST_PROXY` belum di-set, seluruh permintaan terbaca dari satu IP sehingga limit cepat tercapai. **Set `TRUST_PROXY=1` saat memakai reverse proxy.**

### Catatan operasional lain

- **Sinkronisasi kontak**: session yang sudah pernah terhubung sebelumnya tidak mengulang sinkronisasi riwayat, sehingga daftar kontaknya terisi bertahap dari interaksi pesan. Session yang baru di-pair memperoleh kontak saat koneksi pertama.
- **SSE di balik proxy**: tanpa `proxy_buffering off`, stream log/pairing/chat tidak akan mengalir.
- **Kepatuhan WhatsApp**: gunakan untuk notifikasi dan percakapan yang dikehendaki penerima. Pengiriman massal tanpa izin berisiko membuat nomor dibatasi (error 463) atau diblokir permanen.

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

### Satu kontak muncul sebagai dua percakapan

Gejala ini terjadi bila satu kontak tampil dua kali — satu memakai nomor telepon, satu lagi memakai LID (contoh `9517714669783@lid`).

Server sudah menormalkan LID menjadi nomor secara otomatis, sehingga:
- Percakapan **baru** selalu tergabung menjadi satu.
- Duplikat **lama** yang tersimpan di memori akan hilang dengan sendirinya setelah server restart.

Bila masih terlihat ganda, lakukan `docker compose restart` lalu muat ulang dashboard.

### Daftar kontak kosong

Wajar untuk session yang sudah lama terhubung, karena WhatsApp tidak mengulang sinkronisasi riwayat pada koneksi berikutnya.

- Kontak akan bertambah sendiri setiap ada pesan masuk, dan tersimpan di `AUTH_DIR/<phone>/contacts.json`.
- Agar langsung terisi penuh, hapus session lalu pairing ulang (SOP 5) — kontak akan disinkronkan saat koneksi pertama.
- Sebagai cadangan, endpoint `/api/contacts/:phone` otomatis menampilkan nomor dari percakapan yang tersimpan.

### Pesan hilang dari layar setelah ditekan Kirim

Sudah diperbaiki. Bila masih terjadi, penyebabnya cache browser yang menyimpan versi lama dashboard.

Lakukan **hard reload**: `Ctrl+Shift+R` (Windows/Linux) atau `Cmd+Shift+R` (macOS).

### Status pesan berhenti di ✓ (tidak menjadi ✓✓)

Perilaku ini normal pada beberapa kondisi:

- Penerima sedang offline — tanda ✓✓ muncul setelah perangkatnya online.
- Penerima mematikan *centang biru*, sehingga status tidak pernah mencapai "dibaca" (✓✓ biru).
- Pesan dikirim ke nomor sendiri — WhatsApp tidak selalu menerbitkan tanda terima untuk kasus ini.

Untuk memastikan, pantau event webhook `message.status` yang memuat nilai `status` dan `statusName`.

### Rate limit (429) padahal trafik rendah

Server berada di belakang reverse proxy tanpa `TRUST_PROXY`, sehingga semua permintaan terbaca berasal dari satu IP.

Solusi: set `TRUST_PROXY=1` di `.env`, lalu restart. Pastikan pula proxy meneruskan header `X-Forwarded-For`.
