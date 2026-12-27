# 07. Streaming dan pemantauan

Pembaruan langsung lewat Server-Sent Events (SSE) dan health check.

[← Indeks dokumentasi](README.md)

## Endpoint dan akses

| Endpoint | Isi | Akses |
| --- | --- | --- |
| `GET /health` | Status gateway | Publik |
| `GET /api/logs` | Log server; 500 entri terakhir dikirim lebih dulu | API key / token |
| `GET /api/pairing-stream` | Status pairing semua nomor | API key / token |
| `GET /api/chat/stream` | Pesan masuk dan perubahan status | API key / token |

SSE ditujukan untuk tampilan. Untuk integrasi antar server gunakan [webhook](06-webhook.md), karena SSE tidak mengulang data yang terlewat.

## Health check

```json
{ "status": "connected", "uptime": 3600.5, "sessionCount": 2 }
```

- HTTP 200 berarti proses hidup. `status` bernilai `connected` bila **minimal satu** nomor terhubung.
- Untuk memantau tiap nomor, pakai `GET /api/sessions` atau webhook `connection.close`.

## Format stream

```js
const es = new EventSource('/api/chat/stream?token=' + token);
es.onmessage = (e) => console.log(JSON.parse(e.data));
```

| Stream | Contoh |
| --- | --- |
| Log | `{"time":1798325743800,"level":"info","msg":"..."}` |
| Pairing | `{"phone":"628...","status":"qr","qr":"data:image/png;base64,..."}`; `status`: `idle`, `pairing`, `qr`, `paired`, `removed` |
| Chat, pesan masuk | `{"phone":"628...","jid":"...","text":"Halo","id":"..."}` |
| Chat, status | `{"kind":"status","phone":"628...","id":"...","ack":4,"statusName":"read"}` |

## Aturan

- Stream mencakup semua nomor bot. Saring dengan `phone`.
- Heartbeat dikirim tiap 20 detik. Nginx wajib memakai `proxy_buffering off`.
