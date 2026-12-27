const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { spawn } = require('child_process')
const fs = require('fs')
const http = require('http')
const net = require('net')
const os = require('os')
const path = require('path')

const KEY = 'test-key'
const BOT = '62811111111' // hasil scan QR: registered=false, account terisi
const OLD = '081222222222' // folder lama dengan awalan 0
const authDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wabaileys-test-'))
const hooks = []
const hookStatus = {}
let startServer, hookUrl, base, mockUrl, server, hook

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address()
    s.close(() => resolve(port))
  })
})
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function until(fn, ms = 8000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const value = await fn()
    if (value) return value
    await sleep(50)
  }
  assert.fail('waktu tunggu habis')
}

async function api(method, url, body, headers = { 'X-API-Key': KEY }) {
  const res = await fetch(base + url, {
    method,
    headers: { ...headers, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  })
  const text = await res.text()
  assert.match(res.headers.get('content-type') || '', /json/, `${method} ${url} harus membalas JSON: ${text.slice(0, 80)}`)
  return { status: res.status, headers: res.headers, body: JSON.parse(text) }
}
const send = (body) => api('POST', '/api/send', { phone: BOT, ...body })
const emit = (phone, event, data) => fetch(mockUrl, { method: 'POST', body: JSON.stringify({ phone, event, data }) })
const sentTo = async (id) => (await (await fetch(mockUrl)).json()).find((m) => m.id === id)
const isUp = async (phone) => (await api('GET', '/api/sessions')).body.sessions.find((s) => s.phone === phone)?.connected

before(async () => {
  for (const [phone, creds] of [
    [BOT, { registered: false, account: { ok: 1 } }],
    [OLD, { registered: true, account: { ok: 1 } }],
    ['62833333333', { registered: true, account: { ok: 1 } }],
    ['62844444444', { registered: false, me: { id: 'x' } }],
  ]) {
    fs.mkdirSync(path.join(authDir, phone))
    fs.writeFileSync(path.join(authDir, phone, 'creds.json'), JSON.stringify(creds))
  }
  hook = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (d) => { raw += d }).on('end', () => {
      hooks.push({ url: req.url, headers: req.headers, raw, body: JSON.parse(raw) })
      res.statusCode = hookStatus[req.url] || 200
      if (res.statusCode === 302) res.setHeader('Location', '/tujuan-redirect')
      res.end()
    })
  })
  await new Promise((r) => hook.listen(0, '127.0.0.1', r))
  hookUrl = `http://127.0.0.1:${hook.address().port}`
  const [port, mockPort] = [await freePort(), await freePort()]
  base = `http://127.0.0.1:${port}`
  mockUrl = `http://127.0.0.1:${mockPort}`
  startServer = () => spawn(process.execPath, ['-r', path.join(__dirname, 'mock-baileys.js'), path.join(__dirname, '..', 'index.js')], {
    env: {
      PATH: process.env.PATH, AUTH_DIR: authDir, PORT: port, MOCK_PORT: mockPort, API_KEY: KEY,
      DEFAULT_PASSWORD: 'rahasia', SEND_RATE_LIMIT: '40', CORS_ORIGIN: 'https://a.example, https://b.example',
      WEBHOOK_URL: hookUrl, WEBHOOK_SECRET: 's3cret', WEBHOOK_RETRY_SCHEDULE: '0.1,0.1', LOG_LEVEL: 'silent',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  server = startServer()
  await until(() => isUp(BOT).catch(() => false))
  await until(() => isUp('62833333333'))
})

after(() => {
  server?.kill('SIGKILL')
  hook?.close()
  fs.rmSync(authDir, { recursive: true, force: true })
})

test('restore: session QR pulih, session yang belum ter-pair tidak', async () => {
  const { body } = await api('GET', '/api/sessions')
  assert.deepEqual(body.sessions.map((s) => s.phone).sort(), [OLD, BOT, '62833333333'].sort())
  assert.ok(body.sessions.every((s) => s.registered))
})

test('autentikasi: tanpa kredensial 401, ketiga cara diterima, health tidak bocor', async () => {
  assert.equal((await api('GET', '/api/sessions', undefined, {})).status, 401)
  assert.equal((await api('POST', '/api/send', { phone: BOT, to: BOT, message: 'x' }, {})).status, 401)
  assert.equal((await api('GET', '/api/sessions', undefined, { Authorization: `Bearer ${KEY}` })).status, 200)
  assert.equal((await api('GET', `/api/sessions?token=${KEY}`, undefined, {})).status, 200)
  const health = await api('GET', '/health', undefined, {})
  assert.equal(health.body.status, 'connected')
  assert.doesNotMatch(JSON.stringify(health.body), /628/)
})

test('CORS: hanya origin yang terdaftar persis', async () => {
  const origin = async (o) => (await api('GET', '/health', undefined, { Origin: o })).headers.get('access-control-allow-origin')
  assert.equal(await origin('https://b.example'), 'https://b.example')
  assert.equal(await origin('https://a.exam'), null)
})

test('kesalahan request selalu JSON 4xx', async () => {
  assert.equal((await api('POST', '/api/send', '{rusak')).status, 400)
  assert.equal((await api('GET', '/api/tidak-ada')).status, 404)
  for (const url of ['/api/check-number', '/api/chat/new', '/api/send', '/api/send-group']) {
    assert.equal((await api('POST', url)).status, 400, url)
  }
  assert.equal((await api('POST', '/api/pair', { phone: BOT, method: 'sms' })).status, 400)
  assert.equal((await api('POST', '/api/pair', { phone: 'x'.repeat(200_000) })).status, 413)
})

test('kirim teks: cepat, status sent, tersimpan di riwayat', async () => {
  const start = Date.now()
  const { status, body } = await send({ to: '6289900000001', message: 'halo' })
  assert.equal(status, 200)
  assert.equal(body.status, 'sent')
  assert.ok(Date.now() - start < 1000, 'tidak boleh menunggu timeout')
  await emit(BOT, 'messages.update', [{ key: { remoteJid: body.jid, fromMe: true, id: body.id }, update: { status: 4 } }])
  const history = await until(async () => {
    const r = await api('GET', `/api/chat/messages/${BOT}?jid=${body.jid}`)
    return r.body.messages[0]?.ack === 4 && r.body.messages
  })
  assert.equal(history[0].text, 'halo')
})

test('format tujuan: 08xx, +62, angka, dan JID dinormalkan; yang salah ditolak', async () => {
  for (const to of ['0899-0000-0001', '+62 899 0000 0001', 6289900000001, '6289900000001@s.whatsapp.net']) {
    const { status, body } = await send({ to, message: 'x' })
    assert.equal(status, 200, String(to))
    assert.equal(body.jid, '6289900000001@s.whatsapp.net')
  }
  assert.equal((await send({ to: '120363000000000001@g.us', message: 'x' })).body.jid, '120363000000000001@g.us')
  for (const to of ['abc', '123', '6289@lain', {}]) assert.equal((await send({ to, message: 'x' })).status, 400, String(to))
})

test('penolakan WhatsApp dilaporkan sesuai kodenya', async () => {
  const restricted = await send({ to: '62899000463', message: 'x' })
  assert.deepEqual([restricted.status, restricted.body.code], [403, 463])
  const invalid = await send({ to: '62899000479', message: 'x' })
  assert.deepEqual([invalid.status, invalid.body.code], [502, 479])
})

test('tanpa ack dibalas pending, bukan gagal', async () => {
  const { status, body } = await send({ to: '62899111000', message: 'x' })
  assert.deepEqual([status, body.status], [200, 'pending'])
})

test('media: base64 besar, data URL, URL, tanpa caption, dan isi rusak', async () => {
  const big = await send({ to: '6289900000001', type: 'image', image: Buffer.alloc(3_000_000, 7).toString('base64') })
  assert.equal(big.status, 200)
  assert.equal((await sentTo(big.body.id)).bytes, 3_000_000)
  const pdf = await send({ to: '6289900000001', type: 'document', document: 'data:application/pdf;base64,JVBERg==', fileName: 'a.pdf' })
  assert.equal((await sentTo(pdf.body.id)).bytes, 4)
  const url = await send({ to: '6289900000001', type: 'image', imageUrl: 'https://example.com/a.jpg', message: 'cap' })
  assert.equal((await sentTo(url.body.id)).url, 'https://example.com/a.jpg')
  assert.equal((await send({ to: '6289900000001', type: 'image', image: '/etc/passwd!' })).status, 400)
  assert.equal((await send({ to: '6289900000001', type: 'video', message: 'x' })).status, 400)
  assert.equal((await send({ to: '6289900000001', message: 'x'.repeat(65_537) })).status, 400)
})

test('grup: daftar lalu kirim memakai groupJid-nya', async () => {
  const { body } = await api('GET', `/api/groups/${BOT}`)
  assert.deepEqual(body.groups.map((g) => [g.name, g.participants]), [['Tim A', 2], ['Tim B', 3]])
  const r = await api('POST', '/api/send-group', { phone: BOT, groupJid: body.groups[0].groupJid, message: 'x' })
  assert.equal(r.body.jid, '120363000000000002@g.us')
  assert.equal((await api('POST', '/api/send-group', { phone: BOT, groupJid: '62899@s.whatsapp.net', message: 'x' })).status, 400)
})

test('cek nomor', async () => {
  assert.equal((await api('POST', '/api/check-number', { phone: '0899000001' })).body.exists, true)
  assert.equal((await api('POST', '/api/check-number', { phone: '6280000001' })).body.exists, false)
})

test('session lama berawalan 0 tetap bisa dipakai', async () => {
  assert.equal((await api('GET', `/api/pairing-status/${OLD}`)).body.connected, true)
  assert.equal((await api('POST', '/api/send', { phone: OLD, to: '6289900000001', message: 'x' })).status, 200)
})

test('pairing: nomor aktif 409 tanpa merusak auth, QR dan kode berhasil, ganda 429', async () => {
  assert.equal((await api('POST', '/api/pair', { phone: BOT, method: 'qr' })).status, 409)
  assert.ok(fs.existsSync(path.join(authDir, BOT, 'creds.json')))
  const both = await Promise.all([1, 2].map(() => api('POST', '/api/pair', { phone: '0855555555', method: 'qr' })))
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 429])
  const ok = both.find((r) => r.status === 200).body
  assert.equal(ok.phone, '62855555555')
  assert.match(ok.qr, /^data:image\/png/)
  assert.equal((await api('POST', '/api/pair', { phone: '62866666666' })).body.code, 'ABCD-EFGH')
  assert.equal((await api('POST', '/api/send', { phone: '62866666666', to: BOT, message: 'x' })).status, 503)
  assert.equal((await api('DELETE', '/api/sessions/62866666666')).status, 200)
  assert.equal((await api('DELETE', '/api/sessions/62866666666')).status, 404)
})

// Verifikasi seperti yang dilakukan penerima (Standard Webhooks)
function verified(hook, secret) {
  const key = secret.startsWith('whsec_') ? Buffer.from(secret.slice(6), 'base64') : secret
  const signed = `${hook.headers['webhook-id']}.${hook.headers['webhook-timestamp']}.${hook.raw}`
  return hook.headers['webhook-signature'] === `v1,${require('crypto').createHmac('sha256', key).update(signed).digest('base64')}`
}
const incoming = (id, remoteJid, extra) => emit(BOT, 'messages.upsert', {
  messages: [{ key: { remoteJid, id, ...extra }, message: { conversation: `isi ${id}` }, messageTimestamp: 1 }],
})
const received = (url, text) => hooks.filter((h) => h.url === url && h.raw.includes(`"${text}"`))

test('webhook: CRUD, validasi, dan secret hanya tampil sekali', async () => {
  for (const body of [{}, { url: 'ftp://x' }, { url: hookUrl, events: [] }, { url: hookUrl, events: ['x'] }, { url: hookUrl, events: ['constructor'] }]) {
    assert.equal((await api('POST', '/api/webhooks', body)).status, 400, JSON.stringify(body))
  }
  const { status, body } = await api('POST', '/api/webhooks', { url: hookUrl + '/crud', events: ['connection.open'], description: 'A' })
  assert.equal(status, 201)
  assert.match(body.secret, /^whsec_/)
  const url = `/api/webhooks/${body.webhook.id}`
  for (const r of [await api('GET', url), await api('GET', '/api/webhooks')]) assert.doesNotMatch(JSON.stringify(r.body), /whsec_|s3cret/)
  assert.equal((await api('PATCH', url, { active: 'ya' })).status, 400)
  const patched = (await api('PATCH', url, { description: 'B' })).body.webhook
  assert.deepEqual([patched.description, patched.url, patched.events], ['B', hookUrl + '/crud', ['connection.open']])
  const rotated = (await api('POST', url + '/rotate-secret')).body.secret
  assert.notEqual(rotated, body.secret)
  assert.equal((await api('POST', url + '/test')).body.success, true)
  assert.ok(verified(received('/crud', 'webhook.test')[0], rotated))
  assert.equal((await api('DELETE', url)).status, 200)
  assert.equal((await api('GET', url)).status, 404)
  assert.equal((await api('PATCH', '/api/webhooks/env', { active: false })).status, 409)
})

test('webhook: hanya event yang dilanggan, tanda tangan sah, status/story diabaikan', async () => {
  const { body } = await api('POST', '/api/webhooks', { url: hookUrl + '/filter', events: ['connection.open'] })
  await incoming('S1', 'status@broadcast')
  await incoming('M1', '6289900000009@s.whatsapp.net')
  const [hook] = await until(() => received('/', 'isi M1').length && received('/', 'isi M1'))
  assert.ok(verified(hook, 's3cret'))
  assert.equal(hook.body.type, 'message.incoming')
  assert.equal(hook.body.id, hook.headers['webhook-id'])
  assert.ok(Math.abs(Date.parse(hook.body.timestamp) - Date.now()) < 10_000)
  assert.equal(hook.body.data.from, '6289900000009')
  await incoming('G1', '120363000000000001@g.us', { participant: '999@lid', participantAlt: '6289900000008@s.whatsapp.net' })
  const [group] = await until(() => received('/', 'isi G1').length && received('/', 'isi G1'))
  assert.deepEqual([group.body.data.jid, group.body.data.from], ['120363000000000001@g.us', '6289900000008'])
  assert.equal(received('/', 'isi S1').length, 0)
  assert.equal(received('/filter', 'isi M1').length, 0)
  await api('DELETE', `/api/webhooks/${body.webhook.id}`)
})

test('webhook: gagal diulang otomatis dengan isi dan id sama, lalu bisa diulang manual', async () => {
  hookStatus['/flaky'] = 500
  const { body } = await api('POST', '/api/webhooks', { url: hookUrl + '/flaky', events: ['message.incoming'] })
  await incoming('R1', '6289900000009@s.whatsapp.net')
  const failed = await until(async () => (await api('GET', `/api/webhooks/deliveries?webhookId=${body.webhook.id}&status=failed`)).body.deliveries[0])
  assert.deepEqual([failed.attempts, failed.statusCode, failed.payload], [3, 500, undefined]) // jadwal test: 2 percobaan ulang
  hookStatus['/flaky'] = 200
  const retried = await api('POST', `/api/webhooks/deliveries/${failed.id}/retry`)
  assert.deepEqual([retried.body.success, retried.body.delivery.payload.data.text], [true, 'isi R1'])
  const all = received('/flaky', 'isi R1')
  assert.equal(all.length, 4)
  assert.equal(new Set(all.map((h) => h.raw + h.headers['webhook-id'])).size, 1)
  assert.ok(all.every((h) => verified(h, body.secret)))
  await api('DELETE', `/api/webhooks/${body.webhook.id}`)
})

test('webhook: 410 menonaktifkan, redirect tidak diikuti, penerima mati dilaporkan', async () => {
  const make = async (p) => (await api('POST', '/api/webhooks', { url: p.startsWith('http') ? p : hookUrl + p, events: ['connection.open'] })).body.webhook.id
  hookStatus['/gone'] = 410
  hookStatus['/redirect'] = 302
  const [gone, redirect, dead] = [await make('/gone'), await make('/redirect'), await make(`http://127.0.0.1:${await freePort()}/`)]
  assert.equal((await api('POST', `/api/webhooks/${gone}/test`)).body.success, false)
  assert.equal((await api('GET', `/api/webhooks/${gone}`)).body.webhook.active, false)
  assert.equal((await api('POST', `/api/webhooks/${redirect}/test`)).body.delivery.statusCode, 302)
  assert.equal(received('/tujuan-redirect', 'webhook.test').length, 0)
  assert.equal((await api('POST', `/api/webhooks/${dead}/test`)).body.delivery.error, 'ECONNREFUSED')
  for (const id of [gone, redirect, dead]) await api('DELETE', `/api/webhooks/${id}`)
})

test('koneksi putus sesaat: kirim menunggu reconnect; logout membersihkan session', async () => {
  const close = (code) => ({ connection: 'close', lastDisconnect: { error: { output: { statusCode: code } } } })
  await emit('62833333333', 'connection.update', close(500))
  const r = await api('POST', '/api/send', { phone: '62833333333', to: '6289900000001', message: 'x' })
  assert.equal(r.status, 200)
  await emit('62833333333', 'connection.update', close(401))
  await until(async () => !fs.existsSync(path.join(authDir, '62833333333')))
  assert.equal((await api('POST', '/api/send', { phone: '62833333333', to: BOT, message: 'x' })).status, 404)
})

test('login dibatasi dan variasi path berbagi kuota; 429 memuat Retry-After', async () => {
  const ok = await api('POST', '/api/login', { username: 'admin', password: 'rahasia' }, {})
  assert.equal((await api('GET', '/api/me', undefined, { Authorization: `Bearer ${ok.body.token}` })).body.authType, 'session')
  let last
  for (const p of ['login', 'login/', 'LOGIN', ...Array(8).fill('login')]) {
    last = await api('POST', `/api/${p}`, { username: 'admin', password: 'salah' }, {})
  }
  assert.equal(last.status, 429)
  assert.ok(Number(last.headers.get('retry-after')) > 0)
})

// Terakhir: menghentikan server
test('webhook: konfigurasi dan antrian selamat dari restart', async () => {
  hookStatus['/down'] = 503
  const { body } = await api('POST', '/api/webhooks', { url: hookUrl + '/down', events: ['message.incoming'] })
  const id = body.webhook.id
  await api('PATCH', `/api/webhooks/${id}`, { active: true })
  await incoming('P1', '6289900000009@s.whatsapp.net')
  await until(() => received('/down', 'isi P1').length)
  await api('PATCH', `/api/webhooks/${id}`, { active: false }) // tahan antrian sebelum percobaan habis
  const waiting = (await api('GET', `/api/webhooks/deliveries?webhookId=${id}`)).body.deliveries[0]
  assert.equal(waiting.status, 'pending')
  const file = path.join(authDir, 'webhooks.json')
  await until(() => fs.readFileSync(file, 'utf8').includes(waiting.id))
  const second = startServer() // port masih dipakai, jadi gagal start
  await new Promise((r) => second.once('exit', r))
  assert.ok(fs.readFileSync(file, 'utf8').includes(waiting.id), 'gagal start tidak boleh mengosongkan file')

  const exited = new Promise((r) => server.once('exit', r))
  server.kill('SIGTERM')
  await exited
  assert.equal(fs.statSync(file).mode & 0o777, 0o600)
  hookStatus['/down'] = 200
  server = startServer()
  await until(() => isUp(BOT).catch(() => false))
  assert.equal((await api('GET', `/api/webhooks/${id}`)).body.webhook.active, false)
  await api('PATCH', `/api/webhooks/${id}`, { active: true })
  const done = await until(async () => {
    const d = (await api('GET', `/api/webhooks/deliveries/${waiting.id}`)).body.delivery
    return d.status === 'success' && d
  })
  assert.equal(done.payload.data.text, 'isi P1')
  assert.ok(verified(received('/down', 'isi P1').at(-1), body.secret))
})
