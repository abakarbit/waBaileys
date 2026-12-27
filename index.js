const {
  makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  getContentType,
  extractMessageContent,
  isLidUser,
  isPnUser,
  isJidGroup,
  jidNormalizedUser,
} = require('baileys')
const pino = require('pino')
const express = require('express')
const fs = require('fs')
const path = require('path')
const QRCode = require('qrcode')
const crypto = require('crypto')

// ===== CONFIG (dengan validasi) =====
const AUTH_BASE = process.env.AUTH_DIR || '/app/auth_info'
const LOG_LEVEL = process.env.LOG_LEVEL || 'info'
const PORT = parseInt(process.env.PORT || '3000')
const API_KEY = process.env.API_KEY || ''
const REQUIRE_API_KEY = process.env.REQUIRE_API_KEY !== 'false' // default true
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*' // ganti dengan domain spesifik di prod
const TRUST_PROXY = process.env.TRUST_PROXY || '' // 'true' atau jumlah hops

// ===== WEBHOOK CONFIG =====
const WEBHOOK_URL = process.env.WEBHOOK_URL || '' // Endpoint bawaan dari env (opsional)
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || ''
const WEBHOOK_TIMEOUT_MS = parseInt(process.env.WEBHOOK_TIMEOUT_MS || '10000') // Batas waktu tiap percobaan
// Jeda (detik) sebelum percobaan ke-2, ke-3, dst. Total percobaan = jumlah angka + 1
const WEBHOOK_RETRY_SCHEDULE = (process.env.WEBHOOK_RETRY_SCHEDULE || '10,60,300,1800,7200,21600,43200')
  .split(',').map(Number).filter((n) => n > 0)

// ===== USER CONFIG =====
const DEFAULT_USERNAME = process.env.DEFAULT_USERNAME || 'admin'
const DEFAULT_PASSWORD = process.env.DEFAULT_PASSWORD || ''
const DEFAULT_DISPLAY_NAME = process.env.DISPLAY_NAME || 'WhatsApp Bot'

const PAIRING_TTL = 5 * 60 * 1000
const MAX_RECONNECT_DELAY = 5 * 60 * 1000
const RECONNECT_BASE_DELAY = 3000
const SSE_HEARTBEAT_INTERVAL = 20000
const PAIRING_REQUEST_TIMEOUT = 30000
const MAX_LOG_ENTRIES = 500
const MAX_MESSAGE_LENGTH = 65536
const MAX_BODY_SIZE = '100kb'
const SEND_RATE_LIMIT = parseInt(process.env.SEND_RATE_LIMIT || '30') // pesan per menit per IP, per endpoint kirim
const DEFAULT_COUNTRY_CODE = (process.env.DEFAULT_COUNTRY_CODE || '62').replace(/\D/g, '') // pengganti awalan 0
const SEND_ACK_TIMEOUT = 5000 // batas tunggu konfirmasi server WhatsApp
const RECONNECT_WAIT = 8000 // toleransi saat session sedang reconnect
const MEDIA_BODY_LIMIT = process.env.MEDIA_BODY_LIMIT || '16mb' // khusus /api/send & /api/send-group (base64)
const CONTACTS_FILE = 'contacts.json'

// ===== VALIDASI STARTUP =====
if (REQUIRE_API_KEY && !API_KEY) {
  console.error('')
  console.error('╔══════════════════════════════════════════════════════════╗')
  console.error('║  ERROR: API_KEY tidak dikonfigurasi!                   ║')
  console.error('║                                                       ║')
  console.error('║  Set API_KEY di .env atau environment variable.        ║')
  console.error('║  Atau set REQUIRE_API_KEY=false untuk development.     ║')
  console.error('╚══════════════════════════════════════════════════════════╝')
  console.error('')
  process.exit(1)
}

// Trust proxy akan dipasang ke app Express setelah app dibuat (line ~490)

// ===== LOGGER =====
// destination: 1 (fd stdout) — bukan '/dev/stdout', agar tetap jalan saat
// stdout berupa pipe (docker tanpa -t, systemd, dsb). '/dev/stdout' gagal ENXIO di pipe.
const logger = pino({
  level: LOG_LEVEL,
  transport: { target: 'pino/file', options: { destination: 1 } },
})

// ===== LOG STORE (in-memory, untuk dashboard SSE) =====
const logStore = []
const logClients = new Set()

function removeLogClient(res) {
  logClients.delete(res)
}

function emitLog(level, msg, err) {
  if (level === 'error') {
    logger.error({ err: err || undefined }, msg)
  } else if (level === 'warn') {
    logger.warn(msg)
  } else {
    logger.info(msg)
  }

  const entry = { time: Date.now(), level, msg }
  logStore.push(entry)
  if (logStore.length > MAX_LOG_ENTRIES) logStore.shift()

  for (const res of logClients) {
    try {
      res.write(`data: ${JSON.stringify(entry)}\n\n`)
    } catch (e) {
      removeLogClient(res)
    }
  }
}

// ===== WEBHOOK =====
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

// ===== IN-MEMORY MESSAGE STORE (untuk web chat) =====
const messageStore = []
const MAX_STORED_MESSAGES = 2000

function storeMessage(msg) {
  messageStore.push(msg)
  if (messageStore.length > MAX_STORED_MESSAGES) messageStore.shift()
}

// Update status pengiriman (ack) untuk pesan outgoing di message store.
// Status Baileys: 0=error, 1=pending, 2=sent, 3=delivered, 4=read, 5=played.
function storeMessageAck(phone, id, ack) {
  if (!id) return null
  for (let i = messageStore.length - 1; i >= 0; i--) {
    const m = messageStore[i]
    if (m.phone === phone && m.fromMe && m.id === id) {
      m.ack = ack
      return m
    }
  }
  return null
}

// Naikkan ack tanpa menimpa status yang lebih maju (delivered/read bisa tiba lebih dulu)
function raiseMessageAck(phone, id, ack) {
  const m = messageStore.find((x) => x.phone === phone && x.fromMe && x.id === id)
  if (m && m.ack < ack) m.ack = ack
}

// Simpan pesan outgoing. Jika sudah ada entry dengan id yang sama (mis. status ack
// lebih dulu masuk via messages.update), jangan timpa status/ack yang lebih baru.
function storeOutgoingMessage(msg) {
  if (msg.id) {
    for (const m of messageStore) {
      if (m.phone === msg.phone && m.fromMe && m.id === msg.id) {
        m.text = msg.text
        m.msgType = msg.msgType
        m.timestamp = msg.timestamp
        return m
      }
    }
  }
  storeMessage(msg)
  return msg
}

function getConversations(phone) {
  const convs = new Map()
  for (const msg of messageStore) {
    if (msg.phone !== phone) continue
    const key = msg.jid
    if (!convs.has(key)) {
      convs.set(key, { jid: key, lastMsg: msg, pushName: msg.pushName || '' })
    } else {
      const existing = convs.get(key)
      if (msg.timestamp > existing.lastMsg.timestamp) {
        existing.lastMsg = msg
      }
    }
  }
  return Array.from(convs.values())
    .sort((a, b) => (b.lastMsg.timestamp || 0) - (a.lastMsg.timestamp || 0))
}

function getMessages(phone, jid, limit = 50) {
  return messageStore
    .filter(m => m.phone === phone && m.jid === jid)
    .slice(-limit)
}

// ===== VALIDASI =====
function isValidPhone(phone) {
  return typeof phone === 'string' && /^\d{8,15}$/.test(phone)
}

function sanitizePhone(phone) {
  return String(phone).replace(/[^\d+]/g, '').replace(/^\+/, '')
}

// Nomor internasional tidak pernah diawali 0, jadi 08xx aman diubah ke 628xx.
function normalizePhone(phone) {
  return sanitizePhone(phone).replace(/^0(?=\d)/, DEFAULT_COUNTRY_CODE)
}

// Nomor session dari input client. Session lama bisa tersimpan apa adanya (mis. 08xx),
// jadi bentuk asli dicoba dulu sebelum bentuk yang dinormalkan.
function resolveSessionPhone(phone) {
  const raw = sanitizePhone(phone)
  if (isValidPhone(raw) && (sessionManager.getSession(raw) || fs.existsSync(path.join(AUTH_BASE, raw)))) return raw
  return normalizePhone(phone)
}

// Ubah tujuan (nomor atau JID personal) menjadi JID. null bila tidak valid.
function toPersonalJid(to) {
  const value = String(to).trim()
  if (value.includes('@')) {
    return /^\d{6,20}(:\d+)?@(s\.whatsapp\.net|lid)$/.test(value) ? value : null
  }
  if (/[a-z]/i.test(value)) return null
  const phone = normalizePhone(value)
  return isValidPhone(phone) ? `${phone}@s.whatsapp.net` : null
}

function toGroupJid(group) {
  const value = String(group).trim()
  const jid = value.includes('@') ? value : `${value}@g.us`
  return /^\d+(-\d+)?@g\.us$/.test(jid) ? jid : null
}

// ===== MESSAGE CONTENT HELPERS =====
// Ekstrak teks/keterangan dari konten pesan apa pun (teks, media, quote, viewOnce, dsb).
// `content` di sini adalah hasil extractMessageContent(msg.message) — sudah unwrap
// ephemeral/viewOnce/documentWithCaption/buttons/template.
function extractContentText(content) {
  if (!content) return ''
  if (typeof content === 'string') return content
  if (typeof content.conversation === 'string') return content.conversation
  if (content.extendedTextMessage?.text) return content.extendedTextMessage.text
  for (const field of [
    content.imageMessage?.caption,
    content.videoMessage?.caption,
    content.documentMessage?.caption,
    content.documentWithCaptionMessage?.message?.documentMessage?.caption,
    content.audioMessage?.text,
  ]) {
    if (typeof field === 'string' && field) return field
  }
  return ''
}

// ===== JID CANONICALIZATION =====
// Akun dengan LID membuat pesan masuk memakai `<lid>@lid` sedangkan pesan keluar
// memakai `<nomor>@s.whatsapp.net` — menghasilkan percakapan/kontak ganda.
// Semua jid dikanonikalkan ke bentuk PN (@s.whatsapp.net) bila memungkinkan.
async function resolveCanonicalJid(sock, jid, altJid) {
  if (!jid || typeof jid !== 'string') return jid
  // Grup: cukup normalisasi (buang device), domain tetap @g.us
  if (isJidGroup(jid)) return jidNormalizedUser(jid)

  const normalized = jidNormalizedUser(jid)
  if (isPnUser(normalized)) return normalized

  // jid berupa LID — pakai alt (PN) bila tersedia
  if (altJid && typeof altJid === 'string') {
    const normalizedAlt = jidNormalizedUser(altJid)
    if (isPnUser(normalizedAlt)) return normalizedAlt
  }

  // Terakhir: resolve lewat LID→PN mapping milik Baileys
  if (isLidUser(normalized)) {
    try {
      const pn = await sock?.signalRepository?.lidMapping?.getPNForLID(normalized)
      if (pn) {
        const normalizedPn = jidNormalizedUser(pn)
        if (isPnUser(normalizedPn)) return normalizedPn
      }
    } catch (e) {
      // biarkan pakai LID bila mapping gagal
    }
  }

  return normalized
}

// Ambil nomor (digit) dari jid/nomor apa pun. Kembalikan '' bila bukan nomor valid.
function phoneFromJid(value) {
  if (!value) return ''
  const user = String(value).split('@')[0].split(':')[0].replace(/[^\d]/g, '')
  return /^\d{6,20}$/.test(user) ? user : ''
}

// Normalisasi timestamp Baileys ke detik (integer). Baileys bisa memberi number atau Date.
function normalizeMessageTimestamp(ts) {
  if (typeof ts === 'number') return Math.floor(ts)
  if (ts instanceof Date) return Math.floor(ts.getTime() / 1000)
  return Math.floor(Date.now() / 1000)
}

// ===== RECONNECT STATE TRACKER =====
const reconnectState = new Map()

function getReconnectDelay(phone) {
  const state = reconnectState.get(phone) || { attempts: 0, lastAttempt: 0 }
  return Math.min(RECONNECT_BASE_DELAY * Math.pow(2, state.attempts), MAX_RECONNECT_DELAY)
}

function recordReconnectAttempt(phone) {
  const state = reconnectState.get(phone) || { attempts: 0, lastAttempt: 0 }
  state.attempts += 1
  state.lastAttempt = Date.now()
  reconnectState.set(phone, state)
}

function resetReconnectState(phone) {
  reconnectState.delete(phone)
}

// Baileys hanya mengisi creds.registered lewat pairing code. Session hasil scan QR
// dikenali dari creds.account, yang baru terisi setelah pairing benar-benar sukses.
function isPaired(creds) {
  return !!(creds?.registered || creds?.account)
}

// ===== SESSION MANAGER =====
class SessionManager {
  constructor() {
    this.sessions = new Map()
    this.pairingLocks = new Set()
  }

  async startSession(phone) {
    const authDir = path.join(AUTH_BASE, phone)
    fs.mkdirSync(authDir, { recursive: true })

    const { state, saveCreds } = await useMultiFileAuthState(authDir)
    const { version } = await fetchLatestBaileysVersion()

    const sock = makeWASocket({
      version,
      logger: pino({ level: 'warn' }),
      auth: state,
      printQRInTerminal: false,
      markOnlineOnConnect: false,
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
      emitOwnEvents: false,
      shouldSyncHistoryMessage: () => true,
      defaultQueryTimeoutMs: 30_000,
      browser: ['WaBaileys', 'Chrome', '1.0.0'],
    })

    const session = {
      sock, state, phone,
      connected: false,
      saveCreds,
      _removed: false,
      pairingInfo: null,
      pairingLock: null,
      qrData: null,
      contacts: this._loadContacts(phone, authDir),
    }
    this.sessions.set(phone, session)

    // Simpan kontak ke disk (debounce) agar tahan restart
    let contactsSaveTimer = null
    const scheduleSaveContacts = () => {
      if (contactsSaveTimer) clearTimeout(contactsSaveTimer)
      contactsSaveTimer = setTimeout(() => this._saveContacts(phone), 1000)
    }

    sock.ev.on('creds.update', saveCreds)

    // Kontak: kumpulkan dari berbagai event Baileys
    sock.ev.on('contacts.upsert', (contacts) => {
      if (!Array.isArray(contacts)) return
      for (const c of contacts) {
        if (!c?.id) continue
        const prev = session.contacts.get(c.id) || {}
        session.contacts.set(c.id, { ...prev, ...c })
      }
      scheduleSaveContacts()
    })
    sock.ev.on('contacts.update', (updates) => {
      if (!Array.isArray(updates)) return
      for (const c of updates) {
        if (!c?.id) continue
        const prev = session.contacts.get(c.id) || {}
        session.contacts.set(c.id, { ...prev, ...c })
      }
      scheduleSaveContacts()
    })
    sock.ev.on('messaging-history.set', ({ contacts, chats } = {}) => {
      // Kontak dari history sync (RECENT/INITIAL_BOOTSTRAP/PUSH_NAME)
      if (Array.isArray(contacts)) {
        for (const c of contacts) {
          if (!c?.id) continue
          const prev = session.contacts.get(c.id) || {}
          session.contacts.set(c.id, { ...prev, ...c })
        }
      }
      // Nama chat (grup/1:1) bisa dijadikan nama kontak jika belum ada
      if (Array.isArray(chats)) {
        for (const chat of chats) {
          if (!chat?.id || !chat.name || chat.id.includes('@g.us')) continue
          const prev = session.contacts.get(chat.id) || {}
          if (!prev.name && !prev.notify && !prev.pushName) {
            session.contacts.set(chat.id, { ...prev, name: chat.name })
          }
        }
      }
      scheduleSaveContacts()
    })

    // Webhook: pesan masuk
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (!messages || messages.length === 0) return
      for (const msg of messages) {
        // Skip pesan dari bot sendiri
        if (msg.key?.fromMe) continue
        // Status/story bukan percakapan: jangan diteruskan ke webhook dan web chat
        if (msg.key?.remoteJid === 'status@broadcast') continue
        const content = msg.message ? extractMessageContent(msg.message) : null
        const contentType = content ? getContentType(content) : null
        const text = extractContentText(content)
        // Kanonikalkan jid (LID → PN) agar percakapan tidak terpecah dua
        const canonicalJid = await resolveCanonicalJid(sock, msg.key?.remoteJid, msg.key?.remoteJidAlt)
        // Di grup, `jid` adalah grupnya sedangkan `from` orang yang menulis
        const isGroup = !!canonicalJid?.endsWith('@g.us')
        const senderJid = isGroup
          ? await resolveCanonicalJid(sock, msg.key?.participant, msg.key?.participantAlt)
          : canonicalJid
        const msgData = {
          phone,
          jid: canonicalJid,
          from: senderJid && isPnUser(senderJid) ? senderJid.split('@')[0] : null, // null: nomornya disembunyikan WhatsApp
          isGroup,
          fromMe: msg.key?.fromMe || false,
          text,
          msgType: contentType || (msg.message ? Object.keys(msg.message)[0] : null),
          id: msg.key?.id,
          timestamp: normalizeMessageTimestamp(msg.messageTimestamp),
          pushName: msg.pushName || '',
        }
        // Simpan ke message store untuk web chat
        storeMessage(msgData)
        emitChatEvent(msgData)
        // Kirim webhook
        webhooks.emit('message.incoming', msgData)
      }
    })

    // Webhook: status pengiriman pesan (sent/delivered/read/error)
    sock.ev.on('messages.update', async (updates) => {
      if (!updates || updates.length === 0) return
      const statusNames = ['error', 'pending', 'sent', 'delivered', 'read', 'played']
      for (const update of updates) {
        if (!update.key) continue
        const status = update.update?.status
        if (typeof status !== 'number') continue
        const canonicalJid = await resolveCanonicalJid(sock, update.key.remoteJid, update.key.remoteJidAlt)
        const payload = {
          phone,
          jid: canonicalJid,
          fromMe: update.key.fromMe || false,
          id: update.key.id,
          status,
          statusName: statusNames[status] || 'unknown',
        }
        webhooks.emit('message.status', payload)
        // Update status pengiriman untuk pesan outgoing di web chat
        if (payload.fromMe) {
          storeMessageAck(phone, payload.id, status)
          emitChatEvent({
            kind: 'status',
            phone,
            jid: payload.jid,
            id: payload.id,
            ack: status,
            statusName: payload.statusName,
            fromMe: true,
          })
        }
      }
    })

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (qr) {
        try {
          session.qrData = await QRCode.toDataURL(qr)
          emitPairingEvent(phone, { qr: session.qrData, status: 'qr' })
          emitLog('info', `[${phone}] QR code siap discan`)
        } catch (err) {
          emitLog('error', `[${phone}] Gagal generate QR: ${err.message}`)
        }
      }
      if (connection === 'open') {
        session.connected = true
        session.pairingInfo = null
        session.qrData = null
        resetReconnectState(phone)
        emitPairingEvent(phone, {
          code: null, time: null, expiresAt: null, qr: null,
          status: 'paired', connected: true, registered: true,
        })
        emitLog('info', `[${phone}] Terhubung`)
        webhooks.emit('connection.open', { phone, jid: sock.user?.id })
      }

      if (connection === 'close') {
        session.connected = false
        if (session._removed || !this.sessions.has(phone)) {
          emitLog('info', `[${phone}] Session dihapus, skip reconnect`)
          return
        }

        const statusCode = lastDisconnect?.error?.output?.statusCode
        const isRegistered = isPaired(session.state.creds)
        const isLoggedOut = statusCode === DisconnectReason.loggedOut
        const isUnauthorized = [401, 403, 419].includes(statusCode)
        const shouldReconnect = !isLoggedOut

        emitLog('warn', `[${phone}] Disconnected (code: ${statusCode}, registered: ${isRegistered}, reconnect: ${shouldReconnect})`)
        webhooks.emit('connection.close', { phone, statusCode, reason: lastDisconnect?.error?.message, willReconnect: shouldReconnect })

        if (isUnauthorized && !isRegistered) {
          emitLog('warn', `[${phone}] Pairing belum selesai. Pairing ulang di dashboard`)
          return
        }

        if (shouldReconnect) {
          const delay = getReconnectDelay(phone)
          recordReconnectAttempt(phone)
          emitLog('info', `[${phone}] Reconnect dalam ${Math.round(delay / 1000)}s (attempt ${reconnectState.get(phone)?.attempts})`)
          setTimeout(() => {
            if (this.sessions.has(phone) && !session._removed) {
              this.startSession(phone).catch((err) => {
                emitLog('error', `[${phone}] Reconnect gagal: ${err.message}`, err)
              })
            }
          }, delay)
        } else {
          emitLog('warn', `[${phone}] Logged out permanent, hapus auth`)
          session._removed = true
          this.sessions.delete(phone)
          this._cleanupAuth(phone)
          resetReconnectState(phone)
        }
      }
    })

    return session
  }

  // Kunci dipasang sebelum operasi async pertama agar dua request bersamaan tidak lolos
  async _withPairingLock(phone, fn) {
    if (this.pairingLocks.has(phone)) {
      throw new Error('Sedang ada proses pairing aktif untuk nomor ini. Tunggu sejenak.')
    }
    this.pairingLocks.add(phone)
    try {
      return await fn()
    } finally {
      this.pairingLocks.delete(phone)
    }
  }

  // Tunggu session yang sedang reconnect (putus sesaat itu wajar) sebelum menyerah.
  async waitConnected(phone, timeoutMs = RECONNECT_WAIT) {
    const deadline = Date.now() + timeoutMs
    let session = this.getSession(phone)
    while (session && !session.connected && isPaired(session.state.creds) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 200))
      session = this.getSession(phone)
    }
    return session
  }

  getSession(phone) {
    return this.sessions.get(phone) || null
  }

  listSessions() {
    return Array.from(this.sessions.values()).map((s) => ({
      phone: s.phone,
      connected: s.connected,
      registered: isPaired(s.state.creds),
      jid: s.sock?.user?.id || null,
      pairing: s.pairingInfo,
    }))
  }

  countSessions() {
    return this.sessions.size
  }

  _cleanupAuth(phone) {
    const authDir = path.join(AUTH_BASE, phone)
    try {
      if (fs.existsSync(authDir)) {
        fs.rmSync(authDir, { recursive: true, force: true })
      }
    } catch (e) {
      emitLog('error', `[${phone}] Gagal hapus auth dir: ${e.message}`)
    }
  }

  // Bersihkan sisa pairing yang gagal. Session yang ternyata sudah ter-pair tidak
  // boleh disentuh: menghapus auth-nya berarti nomor harus pairing ulang.
  _discardUnpaired(phone, fallback) {
    const session = this.sessions.get(phone) || fallback
    if (!session || session._removed || isPaired(session.state.creds)) return
    session._removed = true
    this._safeEndSocket(session)
    this.sessions.delete(phone)
    this._cleanupAuth(phone)
  }

  _loadContacts(phone, authDir) {
    try {
      const file = path.join(authDir, CONTACTS_FILE)
      if (fs.existsSync(file)) {
        const data = JSON.parse(fs.readFileSync(file, 'utf8'))
        return new Map(Object.entries(data || {}))
      }
    } catch (e) {
      emitLog('warn', `[${phone}] Gagal load contacts: ${e.message}`)
    }
    return new Map()
  }

  _saveContacts(phone) {
    const session = this.sessions.get(phone)
    if (!session?.contacts) return
    try {
      const file = path.join(AUTH_BASE, phone, CONTACTS_FILE)
      fs.writeFileSync(file, JSON.stringify(Object.fromEntries(session.contacts)))
    } catch (e) {
      emitLog('warn', `[${phone}] Gagal simpan contacts: ${e.message}`)
    }
  }

  _safeEndSocket(session) {
    try {
      if (session.sock) {
        session.sock.end(new Error('Session removed'))
      }
    } catch (e) {
      // abaikan
    }
  }

  async removeSession(phone) {
    emitLog('info', `[${phone}] Menghapus session...`)
    const session = this.sessions.get(phone)
    this.sessions.delete(phone)
    resetReconnectState(phone)

    if (session) {
      session._removed = true
      this._safeEndSocket(session)
    }

    this._cleanupAuth(phone)
    emitLog('info', `[${phone}] Auth dihapus, siap pairing ulang`)
    emitPairingEvent(phone, {
      code: null, time: null, expiresAt: null, qr: null,
      status: 'removed', connected: false, registered: false,
    })
  }

  requestPairing(phone) {
    return this._withPairingLock(phone, () => this._requestPairing(phone))
  }

  async _requestPairing(phone) {
    // Restart session jika sudah ada, biar socket segar
    const existing = this.sessions.get(phone)
    if (existing) {
      existing._removed = true
      this._safeEndSocket(existing)
      this.sessions.delete(phone)
      resetReconnectState(phone)
    }

    await this.startSession(phone)
    let session = this.sessions.get(phone)
    if (!session) {
      throw new Error('Gagal membuat session')
    }

    if (isPaired(session.state.creds)) {
      throw new Error('Session sudah terdaftar, tidak perlu pairing ulang')
    }

    const MAX_RETRIES = 3
    const RETRY_DELAY = 4000

    return (async () => {
      try {
        let lastError = null

        for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
          try {
            if (!this.sessions.has(phone) || session._removed) {
              emitLog('info', `[${phone}] Session mati, restart untuk pairing (attempt ${attempt}/${MAX_RETRIES})`)
              await this.startSession(phone)
              await new Promise((r) => setTimeout(r, 2000))
              session = this.sessions.get(phone)
              if (!session) {
                throw new Error('Gagal restart session')
              }
            }

            const code = await Promise.race([
              session.sock.requestPairingCode(phone),
              new Promise((_, reject) =>
                setTimeout(() => reject(new Error('Request pairing code timeout')), PAIRING_REQUEST_TIMEOUT)
              ),
            ])

            const formatted = code.match(/.{1,4}/g)?.join('-') || code
            const now = Date.now()
            session.pairingInfo = {
              code: formatted,
              time: now,
              expiresAt: now + PAIRING_TTL,
            }

            emitLog('info', `[${phone}] Pairing code: ${formatted}`)
            emitLog('info', `[${phone}] Buka WA > Perangkat Tertaut > Masukkan kode: ${formatted}`)
            emitPairingEvent(phone, session.pairingInfo)
            return { code: formatted, info: session.pairingInfo }
          } catch (err) {
            lastError = err
            const msg = err?.message || String(err)
            const isRetryable = msg.includes('Connection Closed')
              || msg.includes('timeout')
              || msg.includes('closed')
              || msg.includes('EOF')
              || msg.includes('socket')

            if (attempt < MAX_RETRIES && isRetryable) {
              emitLog('warn', `[${phone}] Pairing attempt ${attempt}/${MAX_RETRIES} gagal: ${msg}. Coba lagi...`)
              await new Promise((r) => setTimeout(r, RETRY_DELAY))
              continue
            }

            throw err
          }
        }

        throw lastError || new Error('Gagal pairing setelah beberapa percobaan')
      } catch (err) {
        const msg = err?.message || String(err)
        emitLog('error', `[${phone}] Pairing gagal: ${msg}`)
        this._discardUnpaired(phone, session)
        throw new Error(`Gagal pairing: ${msg}. Coba lagi dari dashboard.`)
      }
    })()
  }

  startQRPairing(phone) {
    return this._withPairingLock(phone, () => this._startQRPairing(phone))
  }

  async _startQRPairing(phone) {
    // Jika session sudah ada, end socket lama agar QR baru muncul
    const existing = this.sessions.get(phone)
    if (existing) {
      existing._removed = true
      this._safeEndSocket(existing)
      this.sessions.delete(phone)
      resetReconnectState(phone)
      // Jangan hapus auth biar tetap bisa pairing ulang
    }

    await this.startSession(phone)
    const session = this.sessions.get(phone)
    if (!session) {
      throw new Error('Gagal membuat session')
    }

    if (isPaired(session.state.creds)) {
      throw new Error('Session sudah terdaftar, tidak perlu pairing ulang')
    }

    return (async () => {
      try {
        const qrData = await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
            reject(new Error('QR code timeout. Coba lagi.'))
          }, PAIRING_REQUEST_TIMEOUT)

          const interval = setInterval(() => {
            const s = this.sessions.get(phone)
            if (!s || s._removed) {
              clearInterval(interval)
              clearTimeout(timeout)
              reject(new Error('Session dihapus saat menunggu QR'))
              return
            }
            if (s.connected) {
              clearInterval(interval)
              clearTimeout(timeout)
              reject(new Error('Session sudah terhubung'))
              return
            }
            if (s.qrData) {
              clearInterval(interval)
              clearTimeout(timeout)
              resolve(s.qrData)
            }
          }, 500)
        })

        emitLog('info', `[${phone}] QR code siap — scan dari WhatsApp`)
        return { qr: qrData }
      } catch (err) {
        const msg = err?.message || String(err)
        emitLog('error', `[${phone}] QR pairing gagal: ${msg}`)
        this._discardUnpaired(phone, session)
        throw new Error(`Gagal QR pairing: ${msg}`)
      }
    })()
  }
}

const sessionManager = new SessionManager()

// ===== PAIRING EVENT STREAM =====
const pairingClients = new Set()

function removePairingClient(res) {
  pairingClients.delete(res)
}

function emitPairingEvent(phone, info) {
  const session = sessionManager.getSession(phone)
  const enriched = {
    phone,
    code: info.code ?? session?.pairingInfo?.code ?? null,
    time: info.time ?? session?.pairingInfo?.time ?? null,
    expiresAt: info.expiresAt ?? session?.pairingInfo?.expiresAt ?? null,
    qr: info.qr ?? session?.qrData ?? null,
    connected: session?.connected || false,
    registered: isPaired(session?.state?.creds),
    ...info,
  }
  const data = JSON.stringify(enriched)
  for (const res of pairingClients) {
    try {
      res.write(`data: ${JSON.stringify(enriched)}\n\n`)
    } catch (e) {
      removePairingClient(res)
    }
  }
}

// ===== CHAT SSE (web chat real-time) =====
const chatClients = new Set()

function removeChatClient(res) {
  chatClients.delete(res)
}

function emitChatEvent(msgData) {
  for (const res of chatClients) {
    try {
      res.write(`data: ${JSON.stringify(msgData)}\n\n`)
    } catch (e) {
      removeChatClient(res)
    }
  }
}

// ===== EXPRESS APP =====
const app = express()

// Serve static files secara eksplisit untuk folder /assets
app.use('/assets', express.static(path.join(__dirname, 'assets'), {
  setHeaders: (res, filepath) => {
    if (filepath.endsWith('.css')) res.setHeader('Content-Type', 'text/css')
    else if (filepath.endsWith('.js')) res.setHeader('Content-Type', 'application/javascript')
  }
}))

// Trust proxy — agar req.ip akurat di belakang reverse proxy
if (TRUST_PROXY) {
  const hops = parseInt(TRUST_PROXY) || 1
  app.set('trust proxy', hops)
}

// ===== SECURITY HEADERS =====
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('X-XSS-Protection', '1; mode=block')
  res.setHeader('Referrer-Policy', 'same-origin')
  res.setHeader('X-DNS-Prefetch-Control', 'off')
  if (req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }
  next()
})

// ===== CORS — configurable via env =====
const CORS_ALLOWLIST = CORS_ORIGIN.split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean)
app.use((req, res, next) => {
  if (CORS_ORIGIN === '*') {
    res.header('Access-Control-Allow-Origin', '*')
  } else {
    res.header('Vary', 'Origin')
    if (CORS_ALLOWLIST.includes(req.headers.origin)) {
      res.header('Access-Control-Allow-Origin', req.headers.origin)
    }
  }
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key')
  res.header('Access-Control-Expose-Headers', 'X-Request-Id')
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  next()
})

// Generate request ID untuk tracing
app.use((req, res, next) => {
  req.requestId = crypto.randomUUID().slice(0, 8)
  res.setHeader('X-Request-Id', req.requestId)
  next()
})

// Body parser. Endpoint kirim menerima media base64 sehingga limitnya lebih besar;
// auth dicek dulu agar body besar tidak dibaca dari client tanpa kredensial.
app.use(['/api/send', '/api/send-group'], requireAuth, express.json({ limit: MEDIA_BODY_LIMIT }))
app.use(express.json({ limit: MAX_BODY_SIZE }))
app.use((req, res, next) => {
  if (!req.body || typeof req.body !== 'object') req.body = {}
  next()
})

// ===== SESSION MANAGER (dashboard login sessions) =====
const dashboardSessions = new Map() // token -> { username, displayName, createdAt }

const SESSION_TTL = 24 * 60 * 60 * 1000 // 24 jam

function createSession() {
  // Buat session baru untuk dashboard
  const token = crypto.randomUUID()
  const session = {
    token,
    username: DEFAULT_USERNAME,
    displayName: DEFAULT_DISPLAY_NAME,
    createdAt: Date.now(),
  }
  dashboardSessions.set(token, session)

  return session
}

function getSession(token) {
  if (!token) return null
  const session = dashboardSessions.get(token)
  if (!session) return null
  if (Date.now() - session.createdAt > SESSION_TTL) {
    dashboardSessions.delete(token)
    return null
  }
  // Extend session setiap kali diakses — 24 jam dari aktivitas terakhir
  session.createdAt = Date.now()
  return session
}

// Periodik cleanup session expired (setiap jam)
setInterval(() => {
  const now = Date.now()
  for (const [token, session] of dashboardSessions) {
    if (now - session.createdAt > SESSION_TTL) dashboardSessions.delete(token)
  }
}, 60 * 60 * 1000)

// Perbandingan rahasia dengan waktu konstan
function safeEqual(a, b) {
  const digest = (v) => crypto.createHash('sha256').update(String(v)).digest()
  return crypto.timingSafeEqual(digest(a), digest(b))
}

// ===== AUTH MIDDLEWARE ====
// Support: Authorization: Bearer *** atau X-API-Key: ***
// Untuk session dashboard: Authorization: Bearer ***
function requireAuth(req, res, next) {
  // Allow public assets without auth
  if (req.path.startsWith('/assets/')) {
    return next()
  }

  const auth = req.headers.authorization || ''
  const apiKeyHeader = req.headers['x-api-key'] || ''
  const queryKey = req.query.token || ''
  const credentials = auth.replace(/^Bearer\s+/i, '') || apiKeyHeader || queryKey

  if (!credentials) {
    return res.status(401).json({ error: 'Unauthorized. Sertakan API_KEY atau session token.' })
  }

  // Cek apakah ini session token dashboard
  const session = getSession(credentials)
  if (session) {
    req.user = { username: session.username, displayName: session.displayName }
    req.authType = 'session'
    return next()
  }

  // Cek apakah ini API_KEY langsung
  if (API_KEY && safeEqual(credentials, API_KEY)) {
    req.user = { username: DEFAULT_USERNAME, displayName: DEFAULT_DISPLAY_NAME }
    req.authType = 'apikey'
    return next()
  }

  return res.status(401).json({ error: 'Unauthorized. API_KEY atau session token tidak valid.' })
}

// ── LOGIN ──
app.post('/api/login', rateLimit(10, 5 * 60 * 1000), (req, res) => {
  const { username, password } = req.body || {}

  if (!username || !password) {
    return res.status(400).json({ error: 'username dan password wajib diisi' })
  }

  // Fallback: jika DEFAULT_PASSWORD belum dikonfigurasi, gunakan API_KEY sebagai password.
  // Pesan error disamakan agar username yang valid tidak bisa ditebak.
  const expectedPassword = DEFAULT_PASSWORD || API_KEY
  const usernameOk = safeEqual(username, DEFAULT_USERNAME)
  const passwordOk = !!expectedPassword && safeEqual(password, expectedPassword)
  if (!usernameOk || !passwordOk) {
    return res.status(401).json({ error: 'Username atau password salah' })
  }

  const session = createSession()
  res.json({
    success: true,
    token: session.token,
    user: {
      username: session.username,
      displayName: session.displayName,
    },
  })
})

// ── GET CURRENT USER ──
app.get('/api/me', requireAuth, (req, res) => {
  res.json({
    user: req.user,
    authType: req.authType,
  })
})

// ── UPDATE DISPLAY NAME ──
app.put('/api/me', requireAuth, (req, res) => {
  // Display name hanya disimpan per session dashboard, jadi wajib auth via session token
  if (req.authType !== 'session') {
    return res.status(400).json({ error: 'Ubah nama tampilan hanya berlaku untuk session dashboard (login), bukan API key.' })
  }

  const auth = req.headers.authorization || ''
  const credentials = auth.replace(/^Bearer\s+/i, '')

  const session = getSession(credentials)
  if (!session) return res.status(401).json({ error: 'Session tidak valid. Login ulang.' })

  const { displayName } = req.body
  if (!displayName || typeof displayName !== 'string' || displayName.trim().length === 0) {
    return res.status(400).json({ error: 'displayName wajib diisi' })
  }

  session.displayName = displayName.trim().slice(0, 50)
  res.json({
    success: true,
    user: {
      username: session.username,
      displayName: session.displayName,
    },
  })
})

// ── LOGOUT ──
app.post('/api/logout', (req, res) => {
  const auth = req.headers.authorization || ''
  const credentials = auth.replace(/^Bearer\s+/i, '')
  if (dashboardSessions.has(credentials)) {
    dashboardSessions.delete(credentials)
  }
  res.json({ success: true, message: 'Logged out' })
})

// ===== RATE LIMITER =====
const rateLimitMap = new Map()
function rateLimit(maxRequests, windowMs) {
  return function (req, res, next) {
    // Pakai path route, bukan req.path: /api/login/ dan /API/login harus berbagi kuota
    const key = `${req.ip}:${req.route.path}`
    const now = Date.now()
    const entry = rateLimitMap.get(key) || { count: 0, resetAt: now + windowMs }

    if (now > entry.resetAt) {
      entry.count = 0
      entry.resetAt = now + windowMs
    }

    entry.count += 1
    rateLimitMap.set(key, entry)

    if (entry.count > maxRequests) {
      res.setHeader('Retry-After', Math.max(1, Math.ceil((entry.resetAt - now) / 1000)))
      return res.status(429).json({ error: 'Terlalu banyak request. Coba lagi nanti.' })
    }
    next()
  }
}

// Periodik cleanup rate limit map (setiap 10 menit)
setInterval(() => {
  const now = Date.now()
  for (const [key, entry] of rateLimitMap) {
    if (now > entry.resetAt) rateLimitMap.delete(key)
  }
}, 10 * 60 * 1000)

// ── Health (publik: jangan sertakan nomor, JID, atau kode pairing) ──
app.get('/health', (req, res) => {
  const sessions = sessionManager.listSessions()
  res.json({
    status: sessions.some((s) => s.connected) ? 'connected' : 'disconnected',
    uptime: process.uptime(),
    sessionCount: sessionManager.countSessions(),
  })
})

// ── Daftar session ──
app.get('/api/sessions', requireAuth, (req, res) => {
  res.json({ sessions: sessionManager.listSessions() })
})

// ── Pairing (fleksibel: QR atau Pairing Code) ──
app.post('/api/pair', requireAuth, rateLimit(5, 60000), async (req, res) => {
  const rawPhone = req.body.phone
  const method = req.body.method || 'code'
  if (!rawPhone) return res.status(400).json({ error: 'phone wajib diisi' })

  if (!['qr', 'code'].includes(method)) {
    return res.status(400).json({ error: 'method harus "qr" atau "code"' })
  }

  const phone = resolveSessionPhone(rawPhone)
  if (!isValidPhone(phone)) {
    return res.status(400).json({ error: 'Format nomor tidak valid (8-15 digit, contoh 6281234567890)' })
  }

  try {
    const existing = sessionManager.getSession(phone)
    if (existing && isPaired(existing.state.creds)) {
      return res.status(409).json({
        error: 'Session sudah terdaftar, tidak perlu pairing ulang',
        registered: true,
        connected: existing.connected,
      })
    }

    if (method === 'qr') {
      const result = await sessionManager.startQRPairing(phone)
      res.json({
        success: true,
        method: 'qr',
        qr: result.qr,
        phone: phone,
        registered: false,
        connected: false,
      })
    } else {
      const result = await sessionManager.requestPairing(phone)
      const session = sessionManager.getSession(phone)
      const info = session?.pairingInfo || { code: result.code, time: Date.now(), expiresAt: Date.now() + PAIRING_TTL }
      res.json({
        success: true,
        method: 'code',
        phone,
        code: result.code,
        qr: session?.qrData || null,
        time: info.time,
        expiresAt: info.expiresAt,
        ttlSeconds: 300,
        registered: false,
        connected: false,
      })
    }
  } catch (err) {
    const msg = err?.message || String(err)
    const status = msg.includes('proses pairing aktif')
      ? 429
      : (msg.includes('sudah terdaftar') || msg.includes('sudah terhubung') ? 409 : 500)
    res.status(status).json({ error: msg })
  }
})

// ── Hapus session ──
app.delete('/api/sessions/:phone', requireAuth, async (req, res) => {
  const phone = resolveSessionPhone(req.params.phone)
  if (!isValidPhone(phone)) {
    return res.status(400).json({ error: 'Format nomor tidak valid' })
  }
  if (!sessionManager.getSession(phone) && !fs.existsSync(path.join(AUTH_BASE, phone))) {
    return res.status(404).json({ error: 'Session tidak ditemukan' })
  }
  await sessionManager.removeSession(phone)
  res.json({ success: true, message: 'Session dihapus' })
})

// ── Helper: ubah input media jadi format yang diterima Baileys ──
// Menerima URL http(s), data URL, atau base64 mentah. null bila tidak valid.
function parseMedia(input) {
  if (typeof input !== 'string') return null
  const value = input.trim()
  if (/^https?:\/\//i.test(value)) return { url: value }
  const base64 = value.replace(/^data:[^,]*;base64,/i, '').replace(/\s+/g, '')
  if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null
  const buffer = Buffer.from(base64, 'base64')
  return buffer.length > 0 ? buffer : null
}

function isMediaType(type) {
  return type === 'image' || type === 'document'
}

// ── Helper: build message content ──
function buildMessageContent(req) {
  const { type, image, imageUrl, document, documentUrl, fileName, mimetype } = req.body
  const message = req.body.message == null ? '' : String(req.body.message)
  const msgType = type || 'text'

  if (msgType === 'image') {
    // image: bisa base64 string atau URL
    const media = parseMedia(image || imageUrl)
    if (!media) return null
    return {
      image: media,
      caption: message || '',
    }
  }

  if (msgType === 'document') {
    const media = parseMedia(document || documentUrl)
    if (!media) return null
    return {
      document: media,
      fileName: String(fileName || 'document'),
      mimetype: String(mimetype || 'application/octet-stream'),
      caption: message || '',
    }
  }

  // Default: text
  return { text: message || '' }
}

// ── Cek nomor WhatsApp ──
app.post('/api/check-number', requireAuth, rateLimit(10, 60000), async (req, res) => {
  const { phone } = req.body
  if (!phone) return res.status(400).json({ error: 'phone wajib diisi' })
  const cleanPhone = normalizePhone(phone)
  if (!isValidPhone(cleanPhone)) {
    return res.status(400).json({ error: 'Format nomor tidak valid' })
  }

  // Cari session yang terhubung untuk melakukan pengecekan
  const sessions = sessionManager.listSessions()
  const connected = sessions.find((s) => s.connected)
  if (!connected) return res.status(503).json({ error: 'Tidak ada session terhubung untuk cek nomor' })

  try {
    const session = sessionManager.getSession(connected.phone)
    if (!session || !session.sock) throw new Error('Session tidak tersedia')
    const jid = `${cleanPhone}@s.whatsapp.net`
    const [result] = await session.sock.onWhatsApp(jid)
    if (result) {
      res.json({
        success: true,
        jid: result.jid,
        exists: result.exists,
        phone: cleanPhone,
      })
    } else {
      res.json({ success: true, exists: false, phone: cleanPhone })
    }
  } catch (err) {
    emitLog('error', `[check-number] Gagal cek ${cleanPhone}: ${err.message}`, err)
    res.status(500).json({ error: err.message })
  }
})

// ── Helper: kirim lalu tunggu konfirmasi (ack) server WhatsApp ──
// Mengembalikan { id, status }: "sent" bila server mengonfirmasi, "pending" bila belum
// ada jawaban sampai batas waktu (pesan tetap bisa terkirim; pantau message.status).
async function sendAndConfirm(session, jid, content, onQueued) {
  const { sock, phone } = session
  const acks = new Map() // ack bisa tiba sebelum sendMessage selesai
  let notify = () => {}
  const onAck = ({ attrs }) => {
    acks.set(attrs.id, attrs.error || null)
    notify()
  }

  sock.ws.on('CB:ack,class:message', onAck)
  try {
    const sent = await sock.sendMessage(jid, content)
    const id = sent?.key?.id
    if (!id) throw new Error('WhatsApp tidak mengembalikan ID pesan')
    onQueued(id)

    if (!acks.has(id)) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, SEND_ACK_TIMEOUT)
        notify = () => {
          if (!acks.has(id)) return
          clearTimeout(timer)
          resolve()
        }
      })
    }
    if (!acks.has(id)) return { id, status: 'pending' }

    const errorCode = acks.get(id)
    if (errorCode) {
      const err = new Error(`Pesan ditolak WhatsApp (kode ${errorCode})`)
      err.waCode = Number(errorCode) || errorCode
      err.messageId = id
      throw err
    }
    return { id, status: 'sent' }
  } finally {
    sock.ws.off('CB:ack,class:message', onAck)
  }
}

// ── Handler bersama /api/send dan /api/send-group ──
async function handleSend(req, res, { target, toJid, label }) {
  const { phone, message, type = 'text' } = req.body
  const rawTarget = req.body[target]

  if (!['text', 'image', 'document'].includes(type)) {
    return res.status(400).json({ error: 'type harus "text", "image", atau "document"' })
  }
  if (!phone || !rawTarget || (!message && !isMediaType(type))) {
    return res.status(400).json({ error: `phone, ${target}, dan message wajib diisi (message opsional untuk image/document)` })
  }
  const text = message == null ? '' : String(message)
  if (text.length > MAX_MESSAGE_LENGTH) {
    return res.status(400).json({ error: `message maksimal ${MAX_MESSAGE_LENGTH} karakter` })
  }
  const cleanPhone = resolveSessionPhone(phone)
  if (!isValidPhone(cleanPhone)) {
    return res.status(400).json({ error: 'Format nomor session tidak valid' })
  }
  const rawJid = toJid(rawTarget)
  if (!rawJid) {
    return res.status(400).json({ error: `Format ${target} tidak valid. Contoh: ${target === 'to' ? '6281234567890' : '120363000000000000@g.us'}` })
  }
  const content = buildMessageContent(req)
  if (!content) {
    return res.status(400).json({ error: 'Konten pesan tidak valid. Untuk image/document, kirim data/base64 atau URL.' })
  }

  if (!sessionManager.getSession(cleanPhone)) return res.status(404).json({ error: 'Session tidak ditemukan' })
  const session = await sessionManager.waitConnected(cleanPhone)
  if (!session?.connected) return res.status(503).json({ error: 'Session belum terhubung' })

  // Kanonikalkan tujuan (LID → PN) agar pesan & status tersimpan di percakapan yang sama
  const jid = await resolveCanonicalJid(session.sock, rawJid)
  try {
    const { id, status } = await sendAndConfirm(session, jid, content, (messageId) => {
      // Disimpan sebelum menunggu ack supaya status delivered/read yang cepat tidak hilang
      storeOutgoingMessage({
        phone: cleanPhone,
        jid,
        fromMe: true,
        text,
        msgType: type,
        id: messageId,
        timestamp: Math.floor(Date.now() / 1000),
        pushName: '',
        ack: 1,
      })
    })
    if (status === 'sent') raiseMessageAck(cleanPhone, id, 2)
    emitLog('info', `[${cleanPhone}] ${label} ${status === 'sent' ? 'terkirim' : 'dikirim, menunggu konfirmasi,'} ke ${jid}`)
    res.json({ success: true, id, jid, status })
  } catch (err) {
    const msg = err?.message || String(err)
    if (err.messageId) storeMessageAck(cleanPhone, err.messageId, 0)
    emitLog('error', `[${cleanPhone}] ${label} gagal: ${msg}`, err)
    if (err.waCode === 463) {
      return res.status(403).json({
        error: 'Pesan gagal: akun WhatsApp bot dibatasi atau tidak boleh memulai chat ke kontak ini. Hentikan pengiriman dan periksa akun.',
        code: 463,
      })
    }
    if (err.waCode) return res.status(502).json({ error: msg, code: err.waCode })
    res.status(500).json({ error: msg })
  }
}

// ── Kirim pesan ──
app.post('/api/send', rateLimit(SEND_RATE_LIMIT, 60000), (req, res) =>
  handleSend(req, res, { target: 'to', toJid: (to) => toPersonalJid(to) || (String(to).includes('@g.us') ? toGroupJid(to) : null), label: 'Pesan' }))

// ── Kirim ke grup ──
app.post('/api/send-group', rateLimit(SEND_RATE_LIMIT, 60000), (req, res) =>
  handleSend(req, res, { target: 'groupJid', toJid: toGroupJid, label: 'Pesan grup' }))

// ── Daftar grup yang diikuti session (sumber groupJid untuk /api/send-group) ──
app.get('/api/groups/:phone', requireAuth, rateLimit(10, 60000), async (req, res) => {
  const phone = resolveSessionPhone(req.params.phone)
  if (!sessionManager.getSession(phone)) return res.status(404).json({ error: 'Session tidak ditemukan' })
  const session = await sessionManager.waitConnected(phone)
  if (!session?.connected) return res.status(503).json({ error: 'Session belum terhubung' })
  try {
    const groups = Object.values(await session.sock.groupFetchAllParticipating())
      .map((g) => ({
        groupJid: g.id,
        name: g.subject || g.id,
        participants: g.size ?? g.participants?.length ?? 0,
        announceOnly: !!g.announce,
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
    res.json({ success: true, total: groups.length, groups })
  } catch (err) {
    emitLog('error', `[${phone}] Gagal memuat grup: ${err.message}`, err)
    res.status(500).json({ error: err.message })
  }
})

// ── SSE: Log streaming (wajib auth via query param ?token=) ──
app.get('/api/logs', requireAuth, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })

  logStore.forEach((entry) => {
    res.write(`data: ${JSON.stringify(entry)}\n\n`)
  })

  logClients.add(res)
  req.on('close', () => removeLogClient(res))

  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n')
    } catch (e) {
      clearInterval(heartbeat)
      removeLogClient(res)
    }
  }, SSE_HEARTBEAT_INTERVAL)

  req.on('close', () => clearInterval(heartbeat))
})

// ── SSE: Pairing status stream (wajib auth via query param ?token=) ──
app.get('/api/pairing-stream', requireAuth, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })

  for (const [, session] of sessionManager.sessions) {
    const data = {
      phone: session.phone,
      code: session.pairingInfo?.code || null,
      time: session.pairingInfo?.time || null,
      expiresAt: session.pairingInfo?.expiresAt || null,
      qr: session.qrData || null,
      connected: session.connected,
      registered: isPaired(session.state.creds),
      status: session.connected ? 'paired' : (session.qrData ? 'qr' : (session.pairingInfo ? 'pairing' : 'idle')),
    }
    res.write(`data: ${JSON.stringify(data)}\n\n`)
  }

  pairingClients.add(res)
  req.on('close', () => removePairingClient(res))

  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n')
    } catch (e) {
      clearInterval(heartbeat)
      removePairingClient(res)
    }
  }, SSE_HEARTBEAT_INTERVAL)

  req.on('close', () => clearInterval(heartbeat))
})

// ── Cek status pairing per nomor ──
app.get('/api/pairing-status/:phone', requireAuth, (req, res) => {
  const session = sessionManager.getSession(resolveSessionPhone(req.params.phone))
  if (!session) return res.json({ pairing: null })
  res.json({
    pairing: session.pairingInfo,
    connected: session.connected,
    registered: isPaired(session.state.creds),
  })
})

// ── Webhook: kelola endpoint ──
function validateWebhook(body, { partial = false } = {}) {
  const out = {}
  if (!partial || body.url !== undefined) {
    out.url = parseWebhookUrl(body.url)
    if (!out.url) return { error: 'url wajib berupa alamat http:// atau https:// yang valid' }
  }
  if (!partial || body.events !== undefined) {
    const events = body.events ?? ['*']
    if (!Array.isArray(events) || events.length === 0) return { error: 'events harus berupa array berisi minimal satu event' }
    const unknown = events.find((e) => e !== '*' && !Object.hasOwn(WEBHOOK_EVENTS, e))
    if (unknown !== undefined) return { error: `Event tidak dikenal: ${unknown}. Pilihan: *, ${Object.keys(WEBHOOK_EVENTS).join(', ')}` }
    out.events = events.includes('*') ? ['*'] : [...new Set(events)]
  }
  if (!partial || body.description !== undefined) out.description = String(body.description ?? '').trim().slice(0, 100)
  if (body.active !== undefined) {
    if (typeof body.active !== 'boolean') return { error: 'active harus true atau false' }
    out.active = body.active
  }
  return { value: out }
}

function findWebhook(req, res, next) {
  req.webhook = webhooks.endpoints.get(req.params.id)
  if (!req.webhook) return res.status(404).json({ error: 'Webhook tidak ditemukan' })
  next()
}

function editableWebhook(req, res, next) {
  if (req.webhook.id === 'env') return res.status(409).json({ error: 'Webhook ini berasal dari .env. Ubah WEBHOOK_URL dan WEBHOOK_SECRET di sana.' })
  next()
}

app.get('/api/webhooks', requireAuth, (req, res) => {
  res.json({ webhooks: [...webhooks.endpoints.values()].map((e) => webhooks.view(e)) })
})

app.post('/api/webhooks', requireAuth, (req, res) => {
  const { value, error } = validateWebhook(req.body)
  if (error) return res.status(400).json({ error })
  const endpoint = {
    id: newId('wh'), active: true, ...value,
    secret: newWebhookSecret(), createdAt: new Date().toISOString(), disabledReason: null,
  }
  webhooks.endpoints.set(endpoint.id, endpoint)
  webhooks.saveNow()
  emitLog('info', `[Webhook] ${endpoint.id} dibuat`)
  res.status(201).json({ success: true, webhook: webhooks.view(endpoint), secret: endpoint.secret })
})

app.get('/api/webhooks/events', requireAuth, (req, res) => {
  res.json({ events: Object.entries(WEBHOOK_EVENTS).map(([type, description]) => ({ type, description })) })
})

app.get('/api/webhooks/deliveries', requireAuth, (req, res) => {
  const { webhookId, status, type } = req.query
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 50, 1), 200)
  const deliveries = [...webhooks.deliveries.values()].reverse()
    .filter((d) => (!webhookId || d.webhookId === webhookId) && (!status || d.status === status) && (!type || d.type === type))
    .slice(0, limit)
    .map((d) => webhooks.viewDelivery(d))
  res.json({ deliveries })
})

app.get('/api/webhooks/deliveries/:id', requireAuth, (req, res) => {
  const delivery = webhooks.deliveries.get(req.params.id)
  if (!delivery) return res.status(404).json({ error: 'Pengiriman tidak ditemukan' })
  res.json({ delivery: webhooks.viewDelivery(delivery, true) })
})

// Percobaan langsung di luar jadwal. Isi dan webhook-id sama persis dengan yang asli.
app.post('/api/webhooks/deliveries/:id/retry', requireAuth, async (req, res) => {
  const delivery = webhooks.deliveries.get(req.params.id)
  if (!delivery) return res.status(404).json({ error: 'Pengiriman tidak ditemukan' })
  const endpoint = webhooks.endpoints.get(delivery.webhookId)
  if (!endpoint) return res.status(409).json({ error: 'Webhook tujuan sudah dihapus' })
  if (!endpoint.active) return res.status(409).json({ error: 'Webhook tujuan sedang nonaktif' })
  if (webhooks.running.has(delivery.id)) return res.status(409).json({ error: 'Pengiriman ini sedang berjalan' })
  delivery.status = 'pending'
  await webhooks.attempt(delivery, endpoint)
  res.json({ success: delivery.status === 'success', delivery: webhooks.viewDelivery(delivery, true) })
})

app.get('/api/webhooks/:id', requireAuth, findWebhook, (req, res) => {
  res.json({ webhook: webhooks.view(req.webhook) })
})

app.patch('/api/webhooks/:id', requireAuth, findWebhook, editableWebhook, (req, res) => {
  const { value, error } = validateWebhook(req.body, { partial: true })
  if (error) return res.status(400).json({ error })
  Object.assign(req.webhook, value)
  if (value.active) req.webhook.disabledReason = null
  webhooks.saveNow()
  webhooks.pump()
  res.json({ success: true, webhook: webhooks.view(req.webhook) })
})

app.delete('/api/webhooks/:id', requireAuth, findWebhook, editableWebhook, (req, res) => {
  webhooks.endpoints.delete(req.webhook.id)
  for (const d of webhooks.deliveries.values()) {
    if (d.webhookId === req.webhook.id && d.status === 'pending') webhooks._finish(d, 'failed', 'Webhook dihapus')
  }
  webhooks.saveNow()
  emitLog('info', `[Webhook] ${req.webhook.id} dihapus`)
  res.json({ success: true })
})

app.post('/api/webhooks/:id/rotate-secret', requireAuth, findWebhook, editableWebhook, (req, res) => {
  req.webhook.secret = newWebhookSecret()
  webhooks.saveNow()
  emitLog('info', `[Webhook] Secret ${req.webhook.id} diganti`)
  res.json({ success: true, secret: req.webhook.secret })
})

// Satu percobaan tanpa percobaan ulang; hasilnya langsung dikembalikan
app.post('/api/webhooks/:id/test', requireAuth, findWebhook, async (req, res) => {
  if (!req.webhook.active) return res.status(409).json({ error: 'Webhook sedang nonaktif' })
  const delivery = webhooks._enqueue(req.webhook, {
    id: newId('evt'), type: WEBHOOK_TEST_EVENT, timestamp: new Date().toISOString(),
    data: { message: 'Uji webhook dari waBaileys' },
  })
  await webhooks.attempt(delivery, req.webhook)
  res.json({ success: delivery.status === 'success', delivery: webhooks.viewDelivery(delivery, true) })
})

// ── Chat: SSE endpoint untuk real-time messages ──
app.get('/api/chat/stream', requireAuth, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })
  chatClients.add(res)
  req.on('close', () => removeChatClient(res))
  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n')
    } catch (e) {
      clearInterval(heartbeat)
      removeChatClient(res)
    }
  }, SSE_HEARTBEAT_INTERVAL)
  req.on('close', () => clearInterval(heartbeat))
})

// ── Chat: Daftar percakapan ──
app.get('/api/chat/conversations/:phone', requireAuth, (req, res) => {
  const phone = resolveSessionPhone(req.params.phone)
  if (!phone) {
    emitLog('warn', '[Chat] Invalid phone number in conversations request')
    return res.status(400).json({ error: 'Nomor session diperlukan' })
  }
  try {
    const convs = getConversations(phone)
    emitLog('info', `[Chat] Loaded ${convs.length} conversations for ${phone}`)
    res.json({ conversations: convs })
  } catch (err) {
    emitLog('error', `[Chat] Error loading conversations for ${phone}: ${err.message}`)
    res.status(500).json({ error: 'Internal server error: ' + err.message })
  }
})

// ── Chat: Daftar kontak tersedia (dari session) ──
app.get('/api/contacts/:phone', requireAuth, async (req, res) => {
  const phone = resolveSessionPhone(req.params.phone)
  if (!phone) return res.status(400).json({ error: 'Nomor session diperlukan' })

  const session = sessionManager.getSession(phone)
  if (!session) return res.status(404).json({ error: 'Session tidak ditemukan' })
  if (!session.connected) return res.status(503).json({ error: 'Session belum terhubung' })

  try {
    // Kontak dikumpulkan dari event Baileys (contacts.upsert/update, messaging-history.set).
    // Baileys v7 tidak menyediakan sock.store, jadi dikelola sendiri per session.
    const contactMap = session.contacts || new Map()
    // Dedupe per nomor PN: satu kontak bisa tercatat dua kali (key LID dan key nomor)
    const byPhone = new Map()

    // Prioritas sumber nama: name (buku kontak) > notify > pushName > nomor
    const pickName = (contact) => {
      if (contact.name) return { name: contact.name, rank: 3 }
      if (contact.notify) return { name: contact.notify, rank: 2 }
      if (contact.pushName) return { name: contact.pushName, rank: 1 }
      return { name: '', rank: 0 }
    }

    const mergeContact = (rawPhone, jid, contact) => {
      if (!rawPhone) return
      const existing = byPhone.get(rawPhone)
      const picked = pickName(contact)
      // Nama dengan peringkat lebih tinggi menang; peringkat sama -> yang sudah ada dipertahankan
      const useNew = !existing || picked.rank > existing._nameRank
      byPhone.set(rawPhone, {
        jid: `${rawPhone}@s.whatsapp.net`,
        phone: rawPhone,
        name: (useNew ? picked.name : existing.name) || existing?.name || rawPhone,
        pushName: contact.pushName || existing?.pushName || '',
        shortName: contact.shortName || existing?.shortName || '',
        isBusiness: contact.isBusiness || existing?.isBusiness || false,
        isMyContact: contact.isMyContact || existing?.isMyContact || false,
        _nameRank: useNew ? picked.rank : existing._nameRank,
      })
    }

    for (const [jid, contact] of contactMap) {
      if (isJidGroup(jid)) continue // hanya kontak individual
      let rawPhone = phoneFromJid(contact.phoneNumber) || (isPnUser(jid) ? phoneFromJid(jid) : '')
      if (!rawPhone && isLidUser(jid)) {
        // Kontak hanya punya LID — resolve ke nomor lewat mapping Baileys
        const canonical = await resolveCanonicalJid(session.sock, jid)
        rawPhone = isPnUser(canonical) ? phoneFromJid(canonical) : ''
      }
      if (!rawPhone) continue
      mergeContact(rawPhone, jid, contact)
    }

    // Fallback: jika belum ada data kontak, ambil nomor dari percakapan yang tersimpan
    if (byPhone.size === 0) {
      for (const conv of getConversations(phone)) {
        if (isJidGroup(conv.jid)) continue
        const rawPhone = phoneFromJid(conv.jid)
        if (!rawPhone) continue
        mergeContact(rawPhone, conv.jid, { notify: conv.pushName || '', pushName: conv.pushName || '' })
      }
    }

    const contactList = Array.from(byPhone.values())
      .map(({ _nameRank, ...c }) => c)
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''))

    res.json({
      success: true,
      total: contactList.length,
      contacts: contactList
    })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── Chat: Riwayat pesan per kontak ──
app.get('/api/chat/messages/:phone', requireAuth, (req, res) => {
  const phone = resolveSessionPhone(req.params.phone)
  const jid = req.query.jid
  if (!phone || !jid) return res.status(400).json({ error: 'phone dan jid diperlukan' })
  const limit = Math.min(parseInt(req.query.limit) || 50, 200)
  const msgs = getMessages(phone, jid, limit)
  res.json({ messages: msgs })
})

// ── Chat: Hapus percakapan ──
app.delete('/api/chat/conversations/:phone/:jid', requireAuth, (req, res) => {
  const phone = resolveSessionPhone(req.params.phone)
  const jid = req.params.jid
  if (!phone || !jid) return res.status(400).json({ error: 'phone dan jid diperlukan' })
  let removed = 0
  for (let i = messageStore.length - 1; i >= 0; i--) {
    if (messageStore[i].phone === phone && messageStore[i].jid === jid) {
      messageStore.splice(i, 1)
      removed++
    }
  }
  emitLog('info', `[Chat] ${removed} pesan dihapus untuk ${jid} (session ${phone})`)
  res.json({ success: true, removed })
})

// ── Chat: Mulai percakapan baru (validasi nomor) ──
app.post('/api/chat/new', requireAuth, rateLimit(10, 60000), async (req, res) => {
  const { phone, to } = req.body
  if (!phone || !to) return res.status(400).json({ error: 'phone dan to wajib diisi' })
  const cleanPhone = resolveSessionPhone(phone)
  const cleanTo = normalizePhone(to)
  if (!isValidPhone(cleanPhone)) return res.status(400).json({ error: 'Format nomor session tidak valid' })
  if (!isValidPhone(cleanTo)) return res.status(400).json({ error: 'Format nomor tujuan tidak valid' })

  const session = sessionManager.getSession(cleanPhone)
  if (!session) return res.status(404).json({ error: 'Session tidak ditemukan' })
  if (!session.connected) return res.status(503).json({ error: 'Session belum terhubung' })

  try {
    const targetJid = `${cleanTo}@s.whatsapp.net`
    const [result] = await session.sock.onWhatsApp(targetJid)
    if (!result || !result.exists) {
      return res.status(404).json({ error: 'Nomor tidak terdaftar di WhatsApp', exists: false })
    }
    // Selalu kembalikan jid PN agar konsisten dengan percakapan yang tersimpan
    const canonicalJid = await resolveCanonicalJid(session.sock, result.jid || targetJid)
    res.json({ success: true, jid: canonicalJid, exists: true })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── Login Page ──
app.get('/login', (req, res) => {
  const filePath = path.join(__dirname, 'login.html')
  if (!fs.existsSync(filePath)) {
    return res.status(404).send('login.html tidak ditemukan')
  }
  res.sendFile(filePath)
})

// ── Dashboard ──
app.get('/dashboard', (req, res) => {
  const filePath = path.join(__dirname, 'dashboard.html')
  if (!fs.existsSync(filePath)) {
    return res.status(404).send('dashboard.html tidak ditemukan')
  }
  res.sendFile(filePath)
})

app.get('/', (req, res) => {
  res.redirect('/login')
})

// ── Semua kegagalan di /api dan body rusak dibalas JSON, tanpa stack trace ──
app.use('/api', (req, res) => {
  res.status(404).json({ error: `Endpoint tidak ditemukan: ${req.method} ${req.originalUrl.split('?')[0]}` })
})

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err)
  const status = err.status || err.statusCode || 500
  const known = {
    'entity.parse.failed': 'Body bukan JSON yang valid',
    'entity.too.large': `Body melebihi batas ukuran (${/^\/api\/send/.test(req.path) ? MEDIA_BODY_LIMIT : MAX_BODY_SIZE})`,
  }
  if (status >= 500) emitLog('error', `[${req.requestId}] ${req.method} ${req.path}: ${err.message}`, err)
  res.status(status).json({
    error: known[err.type] || (status >= 500 ? 'Kesalahan internal server' : err.message),
    requestId: req.requestId,
  })
})

// ===== START =====
async function restoreExistingSessions() {
  try {
    emitLog('info', `🔍 Starting session restore from ${AUTH_BASE}...`)

    if (!fs.existsSync(AUTH_BASE)) {
      emitLog('info', `📁 No auth folder found at ${AUTH_BASE}`)
      return
    }

    const dirs = fs.readdirSync(AUTH_BASE, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
    emitLog('info', `📂 Found ${dirs.length} directories in auth folder: ${dirs.join(', ')}`)

    if (dirs.length === 0) {
      emitLog('info', `Auth folder empty. No sessions to restore.`)
      return
    }

    let restored = 0
    let skipped = 0
    let invalid = 0

    for (const name of dirs) {
      const credsPath = path.join(AUTH_BASE, name, 'creds.json')
      emitLog('debug', `Checking credentials for ${name} at ${credsPath}`)

      if (!fs.existsSync(credsPath)) {
        emitLog('warn', `⏭️  No creds.json for ${name}, skipping`)
        skipped++
        continue
      }

      try {
        const credsContent = fs.readFileSync(credsPath, 'utf8')
        const creds = JSON.parse(credsContent)
        emitLog('debug', `Creds loaded for ${name}: registered=${creds.registered}, paired=${isPaired(creds)}`)

        if (isPaired(creds)) {
          emitLog('info', `🚀 Starting session for ${name}...`)
          await sessionManager.startSession(name)
          restored++
          emitLog('info', `✅ Session restored: ${name}`)
        } else {
          invalid++
          emitLog('warn', `⚠️  Session not registered: ${name} (needs re-pairing)`)
        }
      } catch (e) {
        invalid++
        emitLog('error', `❌ Error processing ${name}: ${e.message}`)
      }
    }

    emitLog('info', `📊 Session restore summary: ${restored} restored, ${invalid} invalid, ${skipped} skipped`)
    if (restored === 0 && dirs.length > 0) {
      emitLog('warn', `⚠️  No valid sessions restored. Check auth folder or re-pair.`)
    }
  } catch (e) {
    emitLog('error', `Session restore failed: ${e.message}`)
  }
}

app.listen(PORT, '0.0.0.0', async () => {
  emitLog('info', `waBaileys server berjalan di port ${PORT}`)
  emitLog('info', `Dashboard: http://localhost:${PORT}/dashboard`)
  emitLog('info', `API: POST /api/pair, /api/send, /api/send-group, /api/webhooks`)
  emitLog('info', `API: GET /api/sessions, /api/chat/conversations, /api/chat/messages`)
  emitLog('info', `CORS origin: ${CORS_ORIGIN}`)
  if (TRUST_PROXY) emitLog('info', `Trust proxy: ${TRUST_PROXY} hop(s)`)
  emitLog('info', `API_KEY: ${API_KEY ? '[TERKONFIGURASI]' : '[TIDAK TERKONFIGURASI]'}`)
  webhooks.load()
  emitLog('info', `Webhook: ${webhooks.endpoints.size} endpoint, timeout ${WEBHOOK_TIMEOUT_MS} ms, maksimal ${WEBHOOK_RETRY_SCHEDULE.length + 1} percobaan`)

  // Log session storage location untuk debugging
  const authExists = fs.existsSync(AUTH_BASE)
  emitLog('info', `Auth storage: ${AUTH_BASE} (${authExists ? 'ada' : 'tidak ada'})`)
  if (!authExists) {
    emitLog('warn', `⚠️  Auth folder tidak ditemukan. Akan dibuat saat pairing pertama.`)
  }

  // Restore session WhatsApp yang sudah pernah dipair
  await restoreExistingSessions()
})

// ===== GRACEFUL SHUTDOWN =====
async function shutdown(signal) {
  emitLog('info', `${signal} diterima, menghentikan semua session...`)
  for (const [phone, session] of sessionManager.sessions) {
    session._removed = true
    try {
      session.sock.end(new Error('Server shutdown'))
    } catch (e) {
      // abaikan
    }
  }
  webhooks.stop()
  setTimeout(() => process.exit(0), 2000)
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))

process.on('uncaughtException', (err) => {
  webhooks.stop()
  emitLog('error', `Uncaught exception: ${err.message}`, err)
  process.exit(1)
})

process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? reason.message : String(reason)
  const err = reason instanceof Error ? reason : undefined
  emitLog('error', `Unhandled rejection: ${msg}`, err)
})
