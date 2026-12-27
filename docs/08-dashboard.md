# 08. Dashboard

Halaman web untuk mengatur nomor, mencoba API, dan memantau gateway.

[← Indeks dokumentasi](README.md)

## Halaman

| Grup | Menu | Alamat | Isi |
| --- | --- | --- | --- |
| — | Beranda | `/dashboard#beranda` | Status gateway, langkah integrasi, contoh request |
| — | Nomor WhatsApp | `#nomor` | Hubungkan (QR atau kode), status, hapus |
| Integrasi | API | `#api` | Katalog endpoint, uji langsung, contoh curl, PHP, Node.js, Python |
| Integrasi | Webhook | `#webhook` | Tambah dan ubah tujuan, secret, kirim uji, riwayat, kirim ulang |
| Alat | Kirim pesan | `#kirim` | Kirim manual ke nomor atau grup, termasuk file dari komputer |
| Alat | Chat | `#chat` | Baca dan balas percakapan |
| Alat | Log | `#log` | Aktivitas server |

## Aturan

- Halaman **API** menjalankan request sungguhan dengan login Anda. Tindakan yang mengirim pesan, mengubah webhook, atau menghapus nomor meminta konfirmasi dulu.
- API key tidak ditampilkan. Contoh kode memakai variabel `API_KEY`.
- Setelah server restart, dashboard mengarahkan ke halaman login.

## Struktur frontend

| File | Isi |
| --- | --- |
| `dashboard.html` | Kerangka halaman dan modal |
| `assets/app.css` | Warna (terang dan gelap), tata letak, komponen |
| `assets/app.js` | Login, nomor, pairing, kirim, webhook, chat, log |
| `assets/api-explorer.js` | Halaman API |
| `assets/chat-improvements.js` | Gelembung chat dan `escapeHtml()` |
| `assets/favicon.svg`, `assets/apple-touch-icon.png` | Ikon tab browser dan layar utama ponsel |

Menambah endpoint di halaman API cukup menambah satu entri di `ENDPOINTS` pada `assets/api-explorer.js`: form, contoh kode, dan tabel error dibuat dari entri itu.
