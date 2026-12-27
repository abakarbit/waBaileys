# 05. Kontak, grup, dan chat

Mencari ID grup, membaca kontak, dan melihat percakapan yang ada di memori.

[← Indeks dokumentasi](README.md)

## Endpoint dan akses

`:phone` adalah nomor bot.

| Endpoint | Fungsi | Batas |
| --- | --- | --- |
| `GET /api/groups/:phone` | Grup yang diikuti nomor bot | 10 per menit |
| `GET /api/contacts/:phone` | Kontak yang dikenal | — |
| `GET /api/chat/conversations/:phone` | Percakapan, terbaru di atas | — |
| `GET /api/chat/messages/:phone?jid=&limit=` | Pesan satu percakapan (bawaan 50, maksimal 200) | — |
| `DELETE /api/chat/conversations/:phone/:jid` | Hapus dari memori server, bukan dari WhatsApp | — |
| `POST /api/chat/new` | Cek nomor lalu kembalikan JID-nya | 10 per menit |

## Data

```json
// GET /api/groups/6281111111111
{ "success": true, "total": 1, "groups": [
  { "groupJid": "120363000000000000@g.us", "name": "Tim Operasional", "participants": 12, "announceOnly": false }
] }
```

`announceOnly: true` berarti hanya admin yang boleh mengirim.

```json
// GET /api/contacts/6281111111111
{ "success": true, "total": 1, "contacts": [
  { "jid": "6281234567890@s.whatsapp.net", "phone": "6281234567890", "name": "Budi",
    "pushName": "", "shortName": "", "isBusiness": false, "isMyContact": false }
] }
```

```json
// GET /api/chat/messages/6281111111111?jid=6281234567890@s.whatsapp.net
{ "messages": [
  { "phone": "6281111111111", "jid": "6281234567890@s.whatsapp.net", "fromMe": true,
    "text": "Halo", "msgType": "text", "id": "3EB0...", "timestamp": 1798325743, "ack": 4 }
] }
```

`ack` (pesan keluar): 0 gagal, 1 menunggu, 2 terkirim, 3 sampai, 4 dibaca, 5 diputar.

## Aturan

- Riwayat dibatasi 2.000 pesan untuk semua nomor dan hilang saat restart. Untuk arsip, simpan data dari [webhook](06-webhook.md).
- Yang tercatat hanya pesan masuk dan pesan yang dikirim lewat gateway. Pesan yang diketik di ponsel tidak ikut.
- Media masuk tercatat jenis dan keterangannya, file-nya tidak disimpan.
- Kontak terisi saat pairing pertama lalu bertambah dari pesan masuk. Bila kosong, nomor dari percakapan dipakai sebagai gantinya.
