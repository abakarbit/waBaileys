# 03. Session dan pairing

Menghubungkan nomor bot, memantau statusnya, dan menghapusnya.

[← Indeks dokumentasi](README.md)

## Endpoint dan akses

| Endpoint | Fungsi | Batas |
| --- | --- | --- |
| `GET /api/sessions` | Semua nomor bot dan statusnya | — |
| `POST /api/pair` | Mulai pairing | 5 per menit |
| `GET /api/pairing-status/:phone` | Status satu nomor | — |
| `DELETE /api/sessions/:phone` | Putuskan nomor dan hapus kredensialnya | — |

## Data

```json
// GET /api/sessions
{ "sessions": [
  { "phone": "6281111111111", "connected": true, "registered": true,
    "jid": "6281111111111:12@s.whatsapp.net", "pairing": null }
] }
```

| Field | Arti |
| --- | --- |
| `connected` | Bisa mengirim sekarang |
| `registered` | Sudah ter-pair (QR maupun kode) |
| `pairing` | `{ code, time, expiresAt }` selama kode pairing aktif |

## Siklus status

```mermaid
stateDiagram-v2
    [*] --> Menunggu: POST /api/pair
    Menunggu --> Terhubung: QR discan / kode dimasukkan
    Menunggu --> [*]: gagal atau timeout
    Terhubung --> Terputus: koneksi putus
    Terputus --> Terhubung: reconnect otomatis
    Terhubung --> [*]: logout di ponsel (401)
    Terhubung --> [*]: DELETE /api/sessions
```

| Status | `registered` | `connected` | Tindakan |
| --- | --- | --- | --- |
| Menunggu | false | false | Selesaikan pairing |
| Terhubung | true | true | — |
| Terputus | true | false | Tunggu; server mencoba sendiri |

## Aturan

- Satu proses pairing per nomor. Request kedua dibalas 429.
- Nomor yang sudah ter-pair dibalas 409 dan kredensialnya tidak disentuh. Untuk mengulang, hapus dulu nomornya.
- Kode pairing berlaku 5 menit. QR berganti berkala; yang terbaru dikirim lewat [pairing-stream](07-streaming-dan-pemantauan.md).
- Reconnect memakai jeda 3, 6, 12 detik dan seterusnya sampai 5 menit, lalu kembali ke awal setelah berhasil.
- Kode putus 401 berarti perangkat dikeluarkan dari ponsel: session dan foldernya dihapus.
- `DELETE` tidak bisa dibatalkan. Hapus juga perangkatnya di ponsel (Perangkat Tertaut).

## Alur proses

### A. Menghubungkan nomor

1. `POST /api/pair` dengan `{ "phone": "6281111111111", "method": "qr" }`, atau `"method": "code"` (bawaan).
2. Metode QR: tampilkan `qr` sebagai `<img src>` dan scan dari **WhatsApp → Perangkat Tertaut**. Metode kode: masukkan `code` lewat **Tautkan dengan nomor telepon**.
3. Tunggu `connected: true` di `GET /api/sessions`, atau event `connection.open` di webhook.

```json
// method qr
{ "success": true, "method": "qr", "phone": "6281111111111", "qr": "data:image/png;base64,...", "registered": false, "connected": false }
// method code
{ "success": true, "method": "code", "phone": "6281111111111", "code": "ABCD-EFGH", "expiresAt": 1798326043800, "ttlSeconds": 300, "registered": false, "connected": false }
```

### B. Putus dan tersambung lagi

1. Koneksi putus: webhook `connection.close` dikirim dengan `willReconnect`.
2. Server mencoba tersambung. Request kirim yang datang saat itu ditahan maksimal 8 detik.
3. Berhasil: `connection.open`. Bila lebih dari 15 menit tidak pulih, lihat [pemecahan masalah](09-operasional.md#pemecahan-masalah).
