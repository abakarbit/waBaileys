// Pengiriman webhook: antrian tersimpan, tanda tangan, dan percobaan ulang (D15, D16)
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { AUTH_BASE, WEBHOOK_RETRY_SCHEDULE, WEBHOOK_SECRET, WEBHOOK_TIMEOUT_MS, WEBHOOK_URL } = require('./config')
const { emitLog } = require('./log')

// Mengikuti Standard Webhooks (standardwebhooks.com): header webhook-id, webhook-timestamp,
// webhook-signature; pengiriman minimal sekali (at-least-once) dengan percobaan ulang berjadwal.
const WEBHOOK_EVENTS = {
  'message.incoming': 'Pesan masuk dari kontak atau grup',
  'message.status': 'Status pesan keluar berubah (sent, delivered, read, error)',
  'connection.open': 'Nomor bot terhubung',
  'connection.close': 'Nomor bot terputus',
}
const WEBHOOK_TEST_EVENT = 'webhook.test'
const MAX_FINISHED_DELIVERIES = 500
const MAX_PENDING_DELIVERIES = 5000
const MAX_CONCURRENT_PER_ENDPOINT = 5
const MAX_TIMER_MS = 60_000

const newId = (prefix) => `${prefix}_${crypto.randomBytes(12).toString('hex')}`
const newWebhookSecret = () => `whsec_${crypto.randomBytes(24).toString('base64')}`

// Kunci whsec_ berisi base64 (sesuai spesifikasi); kunci lain dipakai apa adanya.
function signWebhook(secret, id, timestamp, body) {
  const key = secret.startsWith('whsec_') ? Buffer.from(secret.slice(6), 'base64') : Buffer.from(secret)
  return `v1,${crypto.createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64')}`
}

function parseWebhookUrl(value) {
  try {
    const url = new URL(String(value))
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

class WebhookManager {
  constructor() {
    this.file = path.join(AUTH_BASE, 'webhooks.json') // satu-satunya folder yang persisten
    this.endpoints = new Map()
    this.deliveries = new Map() // urutan masuk = urutan waktu
    this.inFlight = new Map() // endpointId -> jumlah pengiriman berjalan
    this.running = new Set() // id delivery yang sedang dikirim
    this.timer = null
    this.saveTimer = null
    this.saving = false
    this.revision = 0 // naik tiap saveNow, agar tulisan async yang lebih lama tidak menimpanya
    this.stopped = false
    this.loaded = false
  }

  load() {
    this.loaded = true
    try {
      if (fs.existsSync(this.file)) {
        const data = JSON.parse(fs.readFileSync(this.file, 'utf8'))
        for (const e of data.endpoints || []) this.endpoints.set(e.id, e)
        for (const d of data.deliveries || []) this.deliveries.set(d.id, d)
      }
    } catch (err) {
      // Jangan timpa file yang rusak: simpan salinannya untuk diperiksa
      emitLog('error', `[Webhook] ${this.file} tidak bisa dibaca: ${err.message}`, err)
      try { fs.renameSync(this.file, `${this.file}.rusak-${Date.now()}`) } catch {}
    }
    this.endpoints.delete('env')
    const envUrl = WEBHOOK_URL && parseWebhookUrl(WEBHOOK_URL)
    if (WEBHOOK_URL && !envUrl) emitLog('error', '[Webhook] WEBHOOK_URL bukan URL http(s) yang valid, diabaikan')
    if (envUrl) {
      this.endpoints.set('env', {
        id: 'env', url: envUrl, description: 'Dari .env', events: ['*'], active: true,
        secret: WEBHOOK_SECRET, createdAt: null, disabledReason: null,
      })
      if (!WEBHOOK_SECRET) emitLog('warn', '[Webhook] WEBHOOK_SECRET kosong: kiriman ke WEBHOOK_URL tidak ditandatangani')
    }
    for (const d of this.deliveries.values()) {
      if (d.status === 'pending' && !this.endpoints.has(d.webhookId)) this._finish(d, 'failed', 'Webhook dihapus')
    }
    this.pump()
  }

  // ── Penyimpanan: tulis ke file sementara lalu ganti nama, agar tidak pernah setengah jadi ──
  _snapshot() {
    return JSON.stringify({
      endpoints: [...this.endpoints.values()].filter((e) => e.id !== 'env'),
      deliveries: [...this.deliveries.values()],
    })
  }

  save() {
    if (this.saveTimer || this.stopped) return
    this.saveTimer = setTimeout(async () => {
      this.saveTimer = null
      if (this.saving) return this.save()
      this.saving = true
      const revision = this.revision
      try {
        await fs.promises.mkdir(AUTH_BASE, { recursive: true })
        await fs.promises.writeFile(`${this.file}.tmp`, this._snapshot(), { mode: 0o600 })
        if (revision === this.revision) fs.renameSync(`${this.file}.tmp`, this.file)
      } catch (err) {
        emitLog('error', `[Webhook] Gagal menyimpan: ${err.message}`, err)
      } finally {
        this.saving = false
      }
    }, 500)
  }

  // Konfigurasi ditulis langsung: jangan sampai client menerima secret yang belum tersimpan
  saveNow() {
    clearTimeout(this.saveTimer)
    this.saveTimer = null
    this.revision += 1
    fs.mkdirSync(AUTH_BASE, { recursive: true })
    fs.writeFileSync(`${this.file}.sync`, this._snapshot(), { mode: 0o600 })
    fs.renameSync(`${this.file}.sync`, this.file)
  }

  stop() {
    this.stopped = true
    clearTimeout(this.timer)
    if (!this.loaded) return // gagal start: jangan timpa file dengan data kosong
    try {
      this.saveNow()
    } catch (err) {
      emitLog('error', `[Webhook] Gagal menyimpan saat berhenti: ${err.message}`, err)
    }
  }

  // ── Pengiriman ──
  emit(type, data) {
    const targets = [...this.endpoints.values()]
      .filter((e) => e.active && (e.events.includes('*') || e.events.includes(type)))
    if (targets.length === 0) return
    const event = { id: newId('evt'), type, timestamp: new Date().toISOString(), data }
    for (const endpoint of targets) this._enqueue(endpoint, event)
    this.pump()
  }

  _enqueue(endpoint, event) {
    const delivery = {
      id: newId('dlv'), webhookId: endpoint.id, eventId: event.id, type: event.type,
      status: 'pending', attempts: 0, nextAttemptAt: Date.now(), createdAt: Date.now(),
      lastAttemptAt: null, statusCode: null, error: null, response: null, durationMs: null,
      body: JSON.stringify(event), // disimpan sebagai teks agar isi percobaan ulang identik
    }
    this.deliveries.set(delivery.id, delivery)
    this._prune()
    this.save()
    return delivery
  }

  _prune() {
    const drop = (status, max) => {
      const list = [...this.deliveries.values()].filter((d) => (d.status === 'pending') === status && !this.running.has(d.id))
      const excess = list.slice(0, Math.max(0, list.length - max))
      for (const d of excess) this.deliveries.delete(d.id)
      return excess.length
    }
    if (this.deliveries.size <= MAX_FINISHED_DELIVERIES) return
    drop(false, MAX_FINISHED_DELIVERIES)
    const lost = drop(true, MAX_PENDING_DELIVERIES)
    if (lost) emitLog('error', `[Webhook] Antrian penuh, ${lost} pengiriman terlama dibuang`)
  }

  pump() {
    if (this.stopped) return
    clearTimeout(this.timer)
    const now = Date.now()
    let next = Infinity
    for (const d of this.deliveries.values()) {
      if (d.status !== 'pending' || this.running.has(d.id)) continue
      const endpoint = this.endpoints.get(d.webhookId)
      if (!endpoint?.active) continue // ditahan sampai webhook diaktifkan lagi
      if (d.nextAttemptAt > now) {
        next = Math.min(next, d.nextAttemptAt)
      } else if ((this.inFlight.get(endpoint.id) || 0) < MAX_CONCURRENT_PER_ENDPOINT) {
        this.attempt(d, endpoint).catch((err) => emitLog('error', `[Webhook] ${err.message}`, err))
      }
    }
    if (next !== Infinity) this.timer = setTimeout(() => this.pump(), Math.min(next - now, MAX_TIMER_MS))
  }

  async attempt(d, endpoint) {
    this.running.add(d.id)
    this.inFlight.set(endpoint.id, (this.inFlight.get(endpoint.id) || 0) + 1)
    const start = Date.now()
    d.attempts += 1
    d.lastAttemptAt = start
    d.statusCode = null
    d.response = null
    d.error = null
    try {
      const timestamp = Math.floor(start / 1000)
      const headers = {
        'Content-Type': 'application/json',
        'User-Agent': 'waBaileys-Webhook/1.0',
        'webhook-id': d.eventId,
        'webhook-timestamp': String(timestamp),
      }
      if (endpoint.secret) headers['webhook-signature'] = signWebhook(endpoint.secret, d.eventId, timestamp, d.body)
      const res = await fetch(endpoint.url, {
        method: 'POST', headers, body: d.body,
        redirect: 'manual', // payload tidak diteruskan ke alamat yang tidak didaftarkan
        signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
      })
      d.statusCode = res.status
      d.response = await this._readResponse(res)
      if (!res.ok) d.error = `HTTP ${res.status}`
    } catch (err) {
      d.error = err.name === 'TimeoutError'
        ? `Tidak ada jawaban dalam ${WEBHOOK_TIMEOUT_MS} ms`
        : (err.cause?.code || err.cause?.message || err.message)
    } finally {
      d.durationMs = Date.now() - start
      this.running.delete(d.id)
      this.inFlight.set(endpoint.id, this.inFlight.get(endpoint.id) - 1)
    }

    if (!d.error) {
      this._finish(d, 'success')
    } else if (d.statusCode === 410) {
      this._finish(d, 'failed')
      if (this.endpoints.get(endpoint.id) === endpoint) {
        endpoint.active = false
        endpoint.disabledReason = 'Penerima membalas 410 Gone'
        emitLog('warn', `[Webhook] ${endpoint.id} dinonaktifkan: penerima membalas 410 Gone`)
      }
    } else if (d.type === WEBHOOK_TEST_EVENT || !this.endpoints.has(endpoint.id) || d.attempts > WEBHOOK_RETRY_SCHEDULE.length) {
      this._finish(d, 'failed')
      emitLog('warn', `[Webhook] ${d.type} ke ${endpoint.id} gagal setelah ${d.attempts} percobaan: ${d.error}`)
    } else {
      // Variasi 0-10% agar percobaan ulang tidak menumpuk di detik yang sama
      const delay = WEBHOOK_RETRY_SCHEDULE[d.attempts - 1] * 1000 * (1 + Math.random() * 0.1)
      d.nextAttemptAt = Date.now() + delay
      emitLog('warn', `[Webhook] ${d.type} ke ${endpoint.id}: ${d.error}, percobaan ${d.attempts + 1} dalam ${Math.round(delay / 1000)} detik`)
    }
    this.save()
    this.pump()
    return d
  }

  // Cukup potongan awal untuk diagnosis; sisa body tidak diunduh
  async _readResponse(res) {
    if (!res.body) return ''
    const reader = res.body.getReader()
    const { value } = await reader.read().catch(() => ({})) // status sudah diterima, body tidak menentukan
    reader.cancel().catch(() => {})
    return value ? Buffer.from(value).toString('utf8').slice(0, 500) : ''
  }

  _finish(d, status, error) {
    d.status = status
    d.nextAttemptAt = null
    if (error) d.error = error
  }

  // ── Bentuk untuk API: secret hanya keluar saat dibuat atau diganti ──
  view({ secret, ...endpoint }) {
    return { ...endpoint, signed: !!secret, editable: endpoint.id !== 'env' }
  }

  viewDelivery({ body, response, ...d }, detail = false) {
    return detail ? { ...d, payload: JSON.parse(body), response } : d
  }
}

const webhooks = new WebhookManager()

module.exports = {
  WEBHOOK_EVENTS,
  WEBHOOK_TEST_EVENT,
  newId,
  newWebhookSecret,
  parseWebhookUrl,
  webhooks,
}
