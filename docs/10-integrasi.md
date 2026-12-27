# 10. Contoh integrasi

Kode siap pakai untuk mengirim pesan dan menerima webhook.

[← Indeks dokumentasi](README.md)

Contoh untuk endpoint lain bisa disalin dari menu **API** di dashboard. Semua contoh membaca `API_KEY` dari environment dan hanya mengulang pada 429 dan 503, karena pada kedua kode itu pesan dipastikan belum terkirim.

## PHP

```php
<?php
function kirimWhatsApp(string $dari, string $ke, string $pesan): array
{
    for ($percobaan = 1; ; $percobaan++) {
        $ch = curl_init('http://localhost:3333/api/send');
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 30,
            CURLOPT_HTTPHEADER => ['X-API-Key: ' . getenv('API_KEY'), 'Content-Type: application/json'],
            CURLOPT_POSTFIELDS => json_encode(['phone' => $dari, 'to' => $ke, 'message' => $pesan]),
        ]);
        $body = curl_exec($ch);
        $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $data = json_decode((string) $body, true) ?? [];

        if ($status === 200) {
            return $data; // id, jid, status
        }
        if (!in_array($status, [429, 503], true) || $percobaan >= 3) {
            throw new RuntimeException($data['error'] ?? "Gateway tidak merespons (HTTP $status)", $status);
        }
        sleep($percobaan * 5);
    }
}
```

## Node.js

```js
async function kirimWhatsApp(dari, ke, pesan) {
  for (let percobaan = 1; ; percobaan++) {
    const res = await fetch('http://localhost:3333/api/send', {
      method: 'POST',
      headers: { 'X-API-Key': process.env.API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: dari, to: ke, message: pesan }),
      signal: AbortSignal.timeout(30_000),
    });
    const data = await res.json();
    if (res.ok) return data; // id, jid, status
    if (![429, 503].includes(res.status) || percobaan >= 3) throw new Error(data.error);
    await new Promise((r) => setTimeout(r, percobaan * 5000));
  }
}
```

## Python

```python
import os, time, requests

def kirim_whatsapp(dari: str, ke: str, pesan: str) -> dict:
    for percobaan in range(1, 4):
        res = requests.post(
            "http://localhost:3333/api/send",
            headers={"X-API-Key": os.environ["API_KEY"]},
            json={"phone": dari, "to": ke, "message": pesan},
            timeout=30,
        )
        if res.ok:
            return res.json()  # id, jid, status
        if res.status_code not in (429, 503) or percobaan == 3:
            raise RuntimeError(res.json().get("error"))
        time.sleep(percobaan * 5)
```

## Penerima webhook

`WEBHOOK_SECRET` diisi secret yang muncul saat webhook dibuat (`whsec_...`). Tanda tangan dihitung dari body mentah, jadi verifikasi sebelum JSON di-parse. Pustaka resmi [Standard Webhooks](https://github.com/standard-webhooks/standard-webhooks) untuk berbagai bahasa juga bisa dipakai.

### PHP

```php
<?php
$body = file_get_contents('php://input');
$id = $_SERVER['HTTP_WEBHOOK_ID'] ?? '';
$waktu = $_SERVER['HTTP_WEBHOOK_TIMESTAMP'] ?? '';
$kunci = base64_decode(substr(getenv('WEBHOOK_SECRET'), strlen('whsec_')));
$tanda = 'v1,' . base64_encode(hash_hmac('sha256', "$id.$waktu.$body", $kunci, true));

if (abs(time() - (int) $waktu) > 300 || !hash_equals($tanda, $_SERVER['HTTP_WEBHOOK_SIGNATURE'] ?? '')) {
    http_response_code(401);
    exit;
}
$event = json_decode($body, true); // id, type, timestamp, data
```

Setelah itu simpan `$event['id']` di kolom unik. Bila sudah ada, balas 200 tanpa memproses lagi.

### Node.js

```js
const crypto = require('crypto');

// rawBody: body mentah (Buffer atau string), jangan hasil JSON.parse
function verifikasi(headers, rawBody) {
  const id = headers['webhook-id'];
  const waktu = headers['webhook-timestamp'];
  const kunci = Buffer.from(process.env.WEBHOOK_SECRET.slice('whsec_'.length), 'base64');
  const tanda = Buffer.from('v1,' + crypto.createHmac('sha256', kunci).update(`${id}.${waktu}.${rawBody}`).digest('base64'));
  const diterima = Buffer.from(headers['webhook-signature'] || '');
  const baru = Math.abs(Date.now() / 1000 - Number(waktu)) <= 300;
  return baru && diterima.length === tanda.length && crypto.timingSafeEqual(diterima, tanda);
}
```

Pemakaian di Express:

```js
const express = require('express');
const app = express();
const sudahDiproses = new Set(); // di produksi pakai database

app.post('/webhook/wa', express.raw({ type: 'application/json' }), (req, res) => {
  if (!verifikasi(req.headers, req.body)) return res.sendStatus(401);
  res.sendStatus(200); // balas dulu, proses kemudian

  const event = JSON.parse(req.body);
  if (sudahDiproses.has(event.id)) return;
  sudahDiproses.add(event.id);
  if (event.type === 'message.incoming') console.log(event.data.from, event.data.text);
});
app.listen(4000);
```

Contoh ini membalas sebelum memproses. Bila proses bisa gagal, simpan event ke database atau antrian dulu, baru balas 200.

### Python

```python
import base64, hashlib, hmac, os, time

# raw_body: bytes body mentah, jangan hasil json.loads
def verifikasi(headers, raw_body: bytes) -> bool:
    id_, waktu = headers.get("webhook-id", ""), headers.get("webhook-timestamp", "0")
    kunci = base64.b64decode(os.environ["WEBHOOK_SECRET"].removeprefix("whsec_"))
    tanda = hmac.new(kunci, f"{id_}.{waktu}.".encode() + raw_body, hashlib.sha256).digest()
    cocok = hmac.compare_digest("v1," + base64.b64encode(tanda).decode(), headers.get("webhook-signature", ""))
    return cocok and abs(time.time() - int(waktu)) <= 300
```

`headers` harus tidak membedakan huruf besar-kecil, seperti `request.headers` di Flask, Django, dan FastAPI.
