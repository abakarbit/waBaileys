# 02. Autentikasi dan akses

API key untuk aplikasi, login untuk dashboard, serta pembatasan origin dan laju.

[← Indeks dokumentasi](README.md)

## Endpoint dan akses

| Endpoint | Fungsi | Akses | Batas |
| --- | --- | --- | --- |
| `POST /api/login` | Tukar username dan password dengan token | Publik | 10 per 5 menit |
| `POST /api/logout` | Akhiri token yang dikirim | Publik | — |
| `GET /api/me` | Pengguna aktif | API key / token | — |
| `PUT /api/me` | Ubah nama tampilan | Token saja | — |

Semua endpoint `/api` lain membutuhkan API key atau token. `/health`, `/login`, `/dashboard`, dan `/assets` publik.

## Cara mengirim kredensial

| Cara | Untuk |
| --- | --- |
| `X-API-Key: {API_KEY}` | Aplikasi (disarankan) |
| `Authorization: Bearer {API_KEY atau token}` | Aplikasi atau dashboard |
| `?token={API_KEY atau token}` | Hanya SSE dari browser, karena URL tercatat di log proxy |

## Aturan

- **API key** satu untuk semua aplikasi, tidak kedaluwarsa, dan setara akses penuh: bisa mengirim pesan dan menghapus nomor. Simpan di environment aplikasi, jangan di kode frontend.
- Mengganti API key: ubah `.env`, jalankan `docker compose up -d`, lalu perbarui semua aplikasi.
- **Token dashboard** berlaku 24 jam sejak terakhir dipakai dan hilang saat server restart.
- **Rate limit** dihitung per IP dan endpoint. Jawaban 429 membawa `Retry-After` dalam detik.
- Di belakang reverse proxy, `TRUST_PROXY` wajib diisi. Tanpa itu semua client terbaca sebagai satu IP dan saling menghabiskan kuota.
- **CORS** hanya membatasi browser, bukan pengganti API key. Origin harus sama persis, termasuk `https://`.

## Login

```json
// POST /api/login
{ "username": "admin", "password": "..." }

// 200
{ "success": true, "token": "6a4e2523-...", "user": { "username": "admin", "displayName": "WhatsApp Bot" } }
```

Gagal: 400 isian kurang, 401 username atau password salah, 429 terlalu banyak percobaan.
