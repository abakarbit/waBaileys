# 09. Operasional

Menjalankan gateway di produksi, backup, ganti nomor, dan pemecahan masalah.

[← Indeks dokumentasi](README.md)

## E. Go-live

- [ ] `API_KEY` acak minimal 32 karakter
- [ ] `DEFAULT_PASSWORD` panjang dan unik
- [ ] `.env` hanya bisa dibaca pemiliknya (`chmod 600 .env`)
- [ ] Port hanya di localhost (`127.0.0.1:3333:3000`), akses luar lewat HTTPS di reverse proxy
- [ ] `TRUST_PROXY=1` di belakang satu proxy
- [ ] `CORS_ORIGIN` berisi domain, bukan `*`
- [ ] Webhook memakai HTTPS, tanda tangannya diverifikasi, dan **Kirim uji** berhasil
- [ ] `auth_info` masuk jadwal backup
- [ ] Monitoring `/health` aktif

```nginx
location / {
  proxy_pass http://127.0.0.1:3333;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  client_max_body_size 16m;   # media base64
  proxy_buffering off;        # wajib untuk SSE
  proxy_read_timeout 24h;
}
```

## F. Ganti nomor

1. Hentikan pengiriman dari aplikasi.
2. Hubungkan nomor baru ([alur A](03-session-dan-pairing.md#alur-proses)).
3. Ganti `phone` di aplikasi, lalu kirim satu pesan uji.
4. Hapus nomor lama dengan `DELETE /api/sessions/{nomor}`.

## G. Backup dan restore

`auth_info` setara akses penuh ke akun WhatsApp, dan berisi secret webhook serta isi pesan di riwayat pengiriman. Simpan terenkripsi.

```bash
# Backup (gateway berhenti sebentar agar file konsisten)
docker compose stop
tar czf ~/wabaileys-$(date +%F).tar.gz auth_info .env && chmod 600 ~/wabaileys-*.tar.gz
docker compose start

# Restore
docker compose stop
tar xzf ~/wabaileys-2026-12-27.tar.gz
docker compose up -d
```

Jangan menjalankan `auth_info` yang sama di dua server sekaligus.

## Pemantauan

| Yang dicek | Cara | Normal |
| --- | --- | --- |
| Proses | `GET /health` | HTTP 200, `connected` |
| Tiap nomor | `GET /api/sessions` | `connected: true` |
| Webhook | `GET /api/webhooks/deliveries?status=failed` | Kosong |
| Log | `docker compose logs --since 1h wa-bot` | Tidak ada error berulang |

## Pemecahan masalah

| Gejala | Kemungkinan | Tindakan |
| --- | --- | --- |
| Server tidak start | `API_KEY` kosong | Isi `.env` |
| 401 | Kunci salah, atau `.env` diubah tanpa membuat ulang container | `docker compose up -d` |
| 429 padahal sepi | Semua client terbaca satu IP | Isi `TRUST_PROXY` |
| 503 terus | Nomor terputus | Lihat log; bila lebih dari 15 menit restart; bila tetap, pairing ulang |
| 403 `code: 463` | Akun dibatasi | Hentikan pengiriman, pakai ponsel secara normal beberapa hari |
| `sent` tetapi tidak sampai | Nomor tidak terdaftar, atau penerima offline | `check-number`, pantau `message.status` |
| `pending` berulang | Koneksi WhatsApp lambat | Periksa jaringan server dan log |
| 500 saat kirim media | URL tidak bisa diunduh dari server | Coba `curl` URL itu dari server |
| Webhook **Menunggu** terus | Penerima mati, lambat, atau membalas selain 2xx | Lihat kolom Hasil; setelah diperbaiki tekan **Kirim ulang** |
| Webhook `ECONNREFUSED` ke `localhost` | Di dalam container, `localhost` adalah container itu sendiri | Pakai IP atau nama host server |
| Penerima menolak tanda tangan | Body sudah di-parse, secret lama, atau jam server meleset | Verifikasi body mentah, cek secret dan waktu server |
| 413 | Body lebih dari batas | Kirim lewat URL |
| QR tidak muncul | Pairing sebelumnya belum selesai | Tunggu 30 detik, atau pakai metode kode |
| Nomor hilang setelah logout di ponsel | Perilaku normal (401) | Pairing ulang |
| Log atau chat tidak bergerak | Proxy menahan SSE | `proxy_buffering off` |
| Putus sebentar sekitar tiap 50 menit | Diketahui, belum tuntas | Lihat [keputusan #6](11-keputusan-dan-riwayat.md#keputusan-kebijakan) |
