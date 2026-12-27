# waBaileys

Gateway WhatsApp: aplikasi lain mengirim dan menerima pesan WhatsApp lewat REST API dan webhook. Dibangun dengan Node.js, Express, dan [Baileys](https://github.com/WhiskeySockets/Baileys), mendukung banyak nomor sekaligus, dan dilengkapi dashboard.

## Mulai cepat

```bash
cp .env.example .env          # isi API_KEY dan DEFAULT_PASSWORD
docker compose up -d --build
curl http://localhost:3333/health
```

1. Buka `http://localhost:3333`, login, lalu **Nomor WhatsApp → Hubungkan nomor** dan scan QR.
2. Kirim pesan pertama:

```bash
curl -X POST http://localhost:3333/api/send \
  -H "X-API-Key: $API_KEY" -H "Content-Type: application/json" \
  -d '{"phone":"6281111111111","to":"6281234567890","message":"Halo"}'
```

`phone` adalah nomor bot yang sudah terhubung, `to` adalah penerima. Contoh kode untuk semua endpoint tersedia di menu **API** pada dashboard.

## Dokumentasi

Lengkapnya di [docs/README.md](docs/README.md). Yang paling sering dibutuhkan:

- [Pengiriman pesan](docs/04-pengiriman-pesan.md)
- [Webhook](docs/06-webhook.md)
- [Contoh integrasi](docs/10-integrasi.md) (PHP, Node.js, Python)
- [Operasional](docs/09-operasional.md) (deploy, backup, pemecahan masalah)

## Pengembangan

```bash
npm ci
npm test     # memakai WhatsApp tiruan, tidak mengirim pesan sungguhan
```
