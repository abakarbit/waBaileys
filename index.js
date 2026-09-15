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
const { Boom } = require('@hapi/boom')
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
const WEBHOOK_URL = process.env.WEBHOOK_URL || '' // URL default dari env
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || '' // Secret default dari env
const WEBHOOK_TOKEN = process.env.WEBHOOK_TOKEN || '' // Token statis default dari env (untuk n8n Header Auth / akses sederhana)
const WEBHOOK_TIMEOUT_MS = parseInt(process.env.WEBHOOK_TIMEOUT_MS || '10000') // Timeout tiap percobaan kirim
const WEBHOOK_RETRIES = parseInt(process.env.WEBHOOK_RETRIES || '2') // Jumlah retry otomatis saat gagal
const WEBHOOK_RETRY_DELAY_MS = parseInt(process.env.WEBHOOK_RETRY_DELAY_MS || '1000') // Delay antar retry

// Runtime override (bisa diubah via dashboard, tanpa restart)
let runtimeWebhookUrl = ''
let runtimeWebhookSecret = ''
let runtimeWebhookToken = ''

function getEffectiveWebhookUrl() {
  return runtimeWebhookUrl || WEBHOOK_URL
}

function getEffectiveWebhookSecret() {
  return runtimeWebhookSecret || WEBHOOK_SECRET
}

function getEffectiveWebhookToken() {
  return runtimeWebhookToken || WEBHOOK_TOKEN
}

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
// Bangun payload webhook standar. `id` unik per event berguna untuk dedupe di n8n.
function buildWebhookPayload(event, data) {
  return {
    id: crypto.randomUUID(),
    event,
    data,
    time: Date.now(),
  }
}

// Kirim payload ke URL webhook dengan timeout + retry otomatis.
// Respons HTTP apa pun (2xx/4xx/5xx) dikembalikan sebagai { statusCode, ok } —
// hanya error jaringan (koneksi gagal, timeout) yang throw setelah semua retry habis.
async function postWebhook(url, payload, event, options = {}) {
  const { timeoutMs = WEBHOOK_TIMEOUT_MS, retries = WEBHOOK_RETRIES, retryDelayMs = WEBHOOK_RETRY_DELAY_MS } = options
  const secret = getEffectiveWebhookSecret()
  const token = getEffectiveWebhookToken()
  const body = JSON.stringify(payload)
  const signature = secret
    ? crypto.createHmac('sha256', secret).update(body).digest('hex')
    : ''

  const headers = {
    'Content-Type': 'application/json',
    'X-Webhook-Event': event,
    'User-Agent': 'waBaileys/1.0',
  }
  if (signature) headers['X-Webhook-Signature'] = signature
  if (token) headers['X-Webhook-Token'] = token

  let lastErr = null
  let lastStatusCode = 0
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, retryDelayMs * Math.pow(2, attempt - 1)))
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(url, { method: 'POST', headers, body, signal: controller.signal })
      clearTimeout(timer)
      const ok = response.ok
      const status = response.status
      if (ok) {
        return { statusCode: status, ok: true }
      }
      lastErr = new Error(`HTTP ${status}`)
      lastStatusCode = status
      if (attempt < retries) {
        emitLog('warn', `[Webhook] ${event}: HTTP ${status}, retry ${attempt + 1}/${retries}`)
      }
    } catch (err) {
      clearTimeout(timer)
      lastErr = err
      if (attempt < retries) {
        emitLog('warn', `[Webhook] ${event}: ${err.message}, retry ${attempt + 1}/${retries}`)
      }
    }
  }
  // Ada respons HTTP non-2xx: kembalikan hasilnya, caller yang memutuskan.
  if (lastStatusCode) return { statusCode: lastStatusCode, ok: false }
  throw lastErr || new Error('Webhook delivery failed')
}

async function sendWebhook(event, data) {
  const url = getEffectiveWebhookUrl()
  if (!url) return
  const payload = buildWebhookPayload(event, data)
  try {
    const { statusCode, ok } = await postWebhook(url, payload, event)
    if (ok) {
      recordWebhookDelivery(event, statusCode, 'success')
    } else {
      recordWebhookDelivery(event, statusCode, 'error', `HTTP ${statusCode}`)
      emitLog('warn', `[Webhook] Gagal kirim event "${event}": HTTP ${statusCode} (sudah dicoba ${WEBHOOK_RETRIES + 1}x)`)
    }
  } catch (err) {
    recordWebhookDelivery(event, 0, 'error', err.message)
    emitLog('warn', `[Webhook] Gagal kirim event "${event}" setelah ${WEBHOOK_RETRIES + 1} percobaan: ${err.message}`)
  }
}

// ===== WEBHOOK DELIVERY LOG =====
const webhookLogStore = []
const MAX_WEBHOOK_LOG = 200

function recordWebhookDelivery(event, statusCode, result, errorMsg) {
  const entry = {
    time: Date.now(),
    event,
    statusCode,
    result,
    error: errorMsg || null,
    url: getEffectiveWebhookUrl(),
  }
  webhookLogStore.push(entry)
  if (webhookLogStore.length > MAX_WEBHOOK_LOG) webhookLogStore.shift()
}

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

function isValidJid(jid) {
  return typeof jid === 'string' &&
    jid.length > 5 &&
    (jid.includes('@s.whatsapp.net') || jid.includes('@g.us') || /^\d+$/.test(jid))
}

function sanitizeMessage(msg) {
  if (typeof msg !== 'string') return ''
  if (msg.length > MAX_MESSAGE_LENGTH) return msg.slice(0, MAX_MESSAGE_LENGTH)
  return msg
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

// ===== SESSION MANAGER =====
class SessionManager {
  constructor() {
    this.sessions = new Map()
    this.pairingLocks = new Map()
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
        const content = msg.message ? extractMessageContent(msg.message) : null
        const contentType = content ? getContentType(content) : null
        const text = extractContentText(content)
        // Kanonikalkan jid (LID → PN) agar percakapan tidak terpecah dua
        const canonicalJid = await resolveCanonicalJid(sock, msg.key?.remoteJid, msg.key?.remoteJidAlt)
        const msgData = {
          phone,
          jid: canonicalJid,
          from: canonicalJid?.split('@')[0] || null,
          isGroup: !!canonicalJid?.endsWith('@g.us'),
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
        sendWebhook('message.incoming', msgData)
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
        sendWebhook('message.status', payload)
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
        sendWebhook('connection.open', { phone, jid: sock.user?.id })
      }

      if (connection === 'close') {
        session.connected = false
        if (session._removed || !this.sessions.has(phone)) {
          emitLog('info', `[${phone}] Session dihapus, skip reconnect`)
          return
        }

        const statusCode = lastDisconnect?.error?.output?.statusCode
        const isRegistered = session.state.creds?.registered
        const isLoggedOut = statusCode === DisconnectReason.loggedOut
        const isUnauthorized = [401, 403, 419].includes(statusCode)
        const shouldReconnect = !isLoggedOut || isUnauthorized

        emitLog('warn', `[${phone}] Disconnected (code: ${statusCode}, registered: ${isRegistered}, reconnect: ${shouldReconnect})`)
        sendWebhook('connection.close', { phone, statusCode, reason: lastDisconnect?.error?.message, willReconnect: shouldReconnect })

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
              this.startSession(phone)
            }
          }, delay)
        } else {
          emitLog('warn', `[${phone}] Logged out permanent, hapus auth`)
          this._cleanupAuth(phone)
          this.sessions.delete(phone)
          resetReconnectState(phone)
        }
      }
    })

    return session
  }

  getSession(phone) {
    return this.sessions.get(phone) || null
  }

  listSessions() {
    return Array.from(this.sessions.values()).map((s) => ({
      phone: s.phone,
      connected: s.connected,
      registered: s.state.creds?.registered || false,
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

  async requestPairing(phone) {
    if (this.pairingLocks.has(phone)) {
      throw new Error('Sedang ada request pairing aktif untuk nomor ini. Tunggu sejenak.')
    }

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

    if (session.state.creds?.registered) {
      throw new Error('Session sudah terdaftar, tidak perlu pairing ulang')
    }

    const MAX_RETRIES = 3
    const RETRY_DELAY = 4000

    const lockPromise = (async () => {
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
        if (session && !session._removed) {
          session._removed = true
          this.sessions.delete(phone)
          this._cleanupAuth(phone)
        }
        throw new Error(`Gagal pairing: ${msg}. Coba lagi dari dashboard.`)
      } finally {
        this.pairingLocks.delete(phone)
      }
    })()

    this.pairingLocks.set(phone, lockPromise)
    return lockPromise
  }

  async startQRPairing(phone) {
    if (this.pairingLocks.has(phone)) {
      throw new Error('Sedang ada proses pairing aktif untuk nomor ini.')
    }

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

    if (session.state.creds?.registered) {
      throw new Error('Session sudah terdaftar, tidak perlu pairing ulang')
    }

    const lockPromise = (async () => {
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
        if (session && !session._removed) {
          session._removed = true
          this.sessions.delete(phone)
          this._cleanupAuth(phone)
        }
        throw new Error(`Gagal QR pairing: ${msg}`)
      } finally {
        this.pairingLocks.delete(phone)
      }
    })()

    this.pairingLocks.set(phone, lockPromise)
    return lockPromise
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
    registered: session?.state?.creds?.registered || false,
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

// Body parser dengan limit
app.use(express.json({ limit: MAX_BODY_SIZE }))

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
app.use((req, res, next) => {
  const origin = CORS_ORIGIN === '*' ? '*' : CORS_ORIGIN
  if (origin === '*') {
    res.header('Access-Control-Allow-Origin', '*')
  } else if (origin.includes(req.headers.origin || '')) {
    res.header('Access-Control-Allow-Origin', req.headers.origin)
  }
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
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

  // Cleanup sessions expired
  setTimeout(() => dashboardSessions.delete(token), SESSION_TTL)

  return session
}

function getSession(token) {
  if (!token) return null
  const session = dashboardSessions.get(token)
  if (!session) return null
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
  if (credentials === API_KEY) {
    req.user = { username: DEFAULT_USERNAME, displayName: DEFAULT_DISPLAY_NAME }
    req.authType = 'apikey'
    return next()
  }

  return res.status(401).json({ error: 'Unauthorized. API_KEY atau session token tidak valid.' })
}

// ── LOGIN ──
app.post('/api/login', (req, res) => {
  const { username, password } = req.body

  if (!username || !password) {
    return res.status(400).json({ error: 'username dan password wajib diisi' })
  }

  // Cek kredensial
  if (username !== DEFAULT_USERNAME) {
    return res.status(401).json({ error: 'Username tidak terdaftar' })
  }

  if (DEFAULT_PASSWORD && password !== DEFAULT_PASSWORD) {
    return res.status(401).json({ error: 'Password salah' })
  }

  if (!DEFAULT_PASSWORD) {
    // Fallback: jika DEFAULT_PASSWORD belum dikonfigurasi, gunakan API_KEY sebagai password
    if (password !== API_KEY) {
      return res.status(401).json({ error: 'Password salah' })
    }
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
    const key = `${req.ip}:${req.path}`
    const now = Date.now()
    const entry = rateLimitMap.get(key) || { count: 0, resetAt: now + windowMs }

    if (now > entry.resetAt) {
      entry.count = 0
      entry.resetAt = now + windowMs
    }

    entry.count += 1
    rateLimitMap.set(key, entry)

    if (entry.count > maxRequests) {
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

// ── Health ──
app.get('/health', (req, res) => {
  const sessions = sessionManager.listSessions()
  res.json({
    status: sessions.some((s) => s.connected) ? 'connected' : 'disconnected',
    uptime: process.uptime(),
    sessionCount: sessionManager.countSessions(),
    sessions,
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

  const phone = sanitizePhone(rawPhone)
  if (!isValidPhone(phone)) {
    return res.status(400).json({ error: 'Format nomor tidak valid (hanya digit, 8-15 karakter)' })
  }

  try {
    const existing = sessionManager.getSession(phone)
    if (existing?.state?.creds?.registered) {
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
    const status = msg.includes('Sedang ada request') || msg.includes('proses pairing aktif') ? 429 : 500
    res.status(status).json({ error: msg })
  }
})

// ── Hapus session ──
app.delete('/api/sessions/:phone', requireAuth, async (req, res) => {
  const phone = sanitizePhone(req.params.phone)
  if (!isValidPhone(phone)) {
    return res.status(400).json({ error: 'Format nomor tidak valid' })
  }
  await sessionManager.removeSession(phone)
  res.json({ message: 'Session dihapus' })
})

// ── Helper: build message content ──
function buildMessageContent(req) {
  const { type, message, image, imageUrl, document, documentUrl, fileName, mimetype } = req.body
  const msgType = type || 'text'

  if (msgType === 'image') {
    // image: bisa base64 string atau URL
    const imgData = image || imageUrl || ''
    if (!imgData) return null
    return {
      image: imgData.startsWith('http') ? { url: imgData } : imgData,
      caption: message || '',
    }
  }

  if (msgType === 'document') {
    const docData = document || documentUrl || ''
    if (!docData) return null
    return {
      document: docData.startsWith('http') ? { url: docData } : docData,
      fileName: fileName || 'document',
      mimetype: mimetype || 'application/octet-stream',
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
  const cleanPhone = sanitizePhone(phone)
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

// ── Helper: kirim pesan dengan deteksi error 463 async ──
async function sendWithErrorCheck(sock, jid, content, phone, timeoutMs = 2000) {
  let matchKey = null
  let errorStatus = null
  let resolveWait = null
  const waitPromise = new Promise(resolve => { resolveWait = resolve })

  const onUpdate = (updates) => {
    for (const update of updates) {
      if (!matchKey) continue
      if (!update.key?.fromMe) continue
      if (update.key?.id !== matchKey.id) continue
      if (update.update?.status !== 0) continue // WAMessageStatus.ERROR
      errorStatus = update.update
      if (resolveWait) resolveWait()
    }
  }

  sock.ev.on('messages.update', onUpdate)
  try {
    const sent = await sock.sendMessage(jid, content)
    matchKey = sent?.key
    if (matchKey) {
      await Promise.race([
        waitPromise,
        new Promise(resolve => setTimeout(resolve, timeoutMs)),
      ])
      if (errorStatus) {
        emitLog('error', `[${phone}] Pesan gagal (error 463): akun dibatasi atau kontak memblokir`)
        throw new Boom('Pesan gagal: Akun WhatsApp bot dibatasi atau kontak memblokir nomor bot. Coba pairing ulang.', {
          statusCode: 403,
          data: { code: 463 },
        })
      }
    }
    return sent
  } finally {
    sock.ev.off('messages.update', onUpdate)
  }
}

// ── Kirim pesan ──
app.post('/api/send', requireAuth, rateLimit(30, 60000), async (req, res) => {
  const { phone, to, message } = req.body
  if (!phone || !to || !message) {
    return res.status(400).json({ error: 'phone, to, dan message wajib diisi' })
  }

  const cleanPhone = sanitizePhone(phone)
  if (!isValidPhone(cleanPhone)) {
    return res.status(400).json({ error: 'Format nomor session tidak valid' })
  }

  const session = sessionManager.getSession(cleanPhone)
  if (!session) return res.status(404).json({ error: 'Session tidak ditemukan' })
  if (!session.connected) return res.status(503).json({ error: 'Session belum terhubung' })

  const rawTo = to.includes('@') ? to : `${sanitizePhone(to)}@s.whatsapp.net`
  // Kanonikalkan tujuan (LID → PN) agar pesan & status tersimpan di percakapan yang sama
  const cleanTo = await resolveCanonicalJid(session.sock, rawTo)
  const content = buildMessageContent(req)
  if (!content) return res.status(400).json({ error: 'Konten pesan tidak valid. Untuk image/document, kirim data/base64 atau URL.' })

  try {
    const sent = await sendWithErrorCheck(session.sock, cleanTo, content, cleanPhone)
    emitLog('info', `[${phone}] Pesan terkirim ke ${cleanTo}`)
    // Simpan ke message store untuk web chat
    storeOutgoingMessage({
      phone: cleanPhone,
      jid: cleanTo,
      fromMe: true,
      text: req.body.message || '',
      msgType: req.body.type || 'text',
      id: sent?.key?.id || null,
      timestamp: Math.floor(Date.now() / 1000),
      pushName: '',
      ack: 2,
    })
    res.json({ success: true, id: sent?.key?.id })
  } catch (err) {
    const msg = err?.message || String(err)
    emitLog('error', `[${phone}] Gagal kirim: ${msg}`, err)
    if (msg.includes('463') || msg.includes('tctoken') || msg.includes('restricted')) {
      return res.status(403).json({
        error: 'Pesan gagal: Akun WhatsApp bot dibatasi atau kontak memblokir nomor bot. Coba pairing ulang.',
        code: 463,
      })
    }
    res.status(500).json({ error: msg })
  }
})

// ── Kirim ke grup ──
app.post('/api/send-group', requireAuth, rateLimit(30, 60000), async (req, res) => {
  const { phone, groupJid, message } = req.body
  if (!phone || !groupJid || !message) {
    return res.status(400).json({ error: 'phone, groupJid, dan message wajib diisi' })
  }

  const cleanPhone = sanitizePhone(phone)
  if (!isValidPhone(cleanPhone)) {
    return res.status(400).json({ error: 'Format nomor session tidak valid' })
  }

  const session = sessionManager.getSession(cleanPhone)
  if (!session) return res.status(404).json({ error: 'Session tidak ditemukan' })
  if (!session.connected) return res.status(503).json({ error: 'Session belum terhubung' })

  const jid = jidNormalizedUser(groupJid.includes('@') ? groupJid : `${groupJid}@g.us`)
  const content = buildMessageContent(req)
  if (!content) return res.status(400).json({ error: 'Konten pesan tidak valid.' })

  try {
    const sent = await sendWithErrorCheck(session.sock, jid, content, cleanPhone)
    emitLog('info', `[${phone}] Pesan grup terkirim ke ${jid}`)
    // Simpan ke message store untuk web chat
    storeOutgoingMessage({
      phone: cleanPhone,
      jid: jid,
      fromMe: true,
      text: req.body.message || '',
      msgType: req.body.type || 'text',
      id: sent?.key?.id || null,
      timestamp: Math.floor(Date.now() / 1000),
      pushName: '',
      ack: 2,
    })
    res.json({ success: true, id: sent?.key?.id })
  } catch (err) {
    const msg = err?.message || String(err)
    emitLog('error', `[${phone}] Gagal kirim grup: ${msg}`, err)
    if (msg.includes('463') || msg.includes('tctoken') || msg.includes('restricted')) {
      return res.status(403).json({
        error: 'Pesan gagal: Akun WhatsApp bot dibatasi atau kontak memblokir nomor bot.',
        code: 463,
      })
    }
    res.status(500).json({ error: msg })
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
      registered: session.state.creds?.registered || false,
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
  const session = sessionManager.getSession(sanitizePhone(req.params.phone))
  if (!session) return res.json({ pairing: null })
  res.json({
    pairing: session.pairingInfo,
    connected: session.connected,
    registered: session.state.creds?.registered || false,
  })
})

// ── Webhook Config ──
app.get('/api/webhook-config', requireAuth, (req, res) => {
  res.json({
    url: getEffectiveWebhookUrl(),
    secretConfigured: !!getEffectiveWebhookSecret(),
    tokenConfigured: !!getEffectiveWebhookToken(),
    runtimeUrl: runtimeWebhookUrl,
    runtimeSecretConfigured: !!runtimeWebhookSecret,
    runtimeTokenConfigured: !!runtimeWebhookToken,
    envUrl: WEBHOOK_URL,
    timeoutMs: WEBHOOK_TIMEOUT_MS,
    retries: WEBHOOK_RETRIES,
  })
})

app.put('/api/webhook-config', requireAuth, (req, res) => {
  const { url, secret, token } = req.body
  if (url !== undefined) {
    if (url && !url.startsWith('http')) {
      return res.status(400).json({ error: 'URL webhook harus dimulai dengan http:// atau https://' })
    }
    runtimeWebhookUrl = url || ''
  }
  if (secret !== undefined) {
    runtimeWebhookSecret = secret || ''
  }
  if (token !== undefined) {
    runtimeWebhookToken = token || ''
  }
  emitLog('info', `[Webhook] Config diubah: url=${runtimeWebhookUrl ? '[TERKONFIGURASI]' : '[KOSONG]'}, secret=${runtimeWebhookSecret ? '[TERKONFIGURASI]' : '[KOSONG]'}, token=${runtimeWebhookToken ? '[TERKONFIGURASI]' : '[KOSONG]'}`)
  res.json({
    success: true,
    url: getEffectiveWebhookUrl(),
    secretConfigured: !!getEffectiveWebhookSecret(),
    tokenConfigured: !!getEffectiveWebhookToken(),
  })
})

// ── Webhook Test ──
app.post('/api/webhook-test', requireAuth, async (req, res) => {
  const url = getEffectiveWebhookUrl()
  if (!url) {
    return res.status(400).json({ error: 'Webhook URL belum dikonfigurasi' })
  }
  try {
    const testPayload = buildWebhookPayload('test', { message: 'Test webhook dari waBaileys dashboard' })
    const { statusCode, ok } = await postWebhook(url, testPayload, 'test')
    recordWebhookDelivery('test', statusCode, ok ? 'success' : 'error', ok ? null : `HTTP ${statusCode}`)
    if (!ok) {
      const hint = statusCode === 404
        ? '404 dari n8n = webhook tidak terdaftar. Kemungkinan: workflow belum di-Active (toggle kanan atas), atau path di Production URL tidak cocok. "Listen for test event" hanya menghidupkan Test URL, bukan Production URL.'
        : (statusCode === 401 || statusCode === 403
          ? 'Endpoint menolak request (401/403). Jika memakai Header Auth di n8n, pastikan Name/Value X-Webhook-Token sama persis dengan yang dikonfigurasi di waBaileys.'
          : `Endpoint merespons HTTP ${statusCode}. Pastikan workflow n8n aktif dan path webhook benar.`)
      return res.status(502).json({ error: `Endpoint merespons HTTP ${statusCode}`, success: false, statusCode, hint })
    }
    res.json({
      success: true,
      statusCode,
      note: 'Webhook diterima. Jika memakai n8n Webhook node, cek workflow sudah aktif dan HTTP Method = POST.',
    })
  } catch (err) {
    recordWebhookDelivery('test', 0, 'error', err.message)
    res.status(502).json({ error: `Gagal: ${err.message}`, success: false })
  }
})

// ── Webhook Delivery Log ──
app.get('/api/webhook-log', requireAuth, (req, res) => {
  // Bawakan index asli di store agar retry (POST /api/webhook-retry) memakai index yang sama
  const start = Math.max(0, webhookLogStore.length - 100)
  const log = []
  for (let i = webhookLogStore.length - 1; i >= start; i--) {
    log.push({ ...webhookLogStore[i], index: i })
  }
  res.json({ log })
})

// ── Webhook Events List ──
app.get('/api/webhook-events', requireAuth, (req, res) => {
  const events = [
    { event: 'message.incoming', description: 'Pesan baru masuk dari kontak', icon: 'inbox' },
    { event: 'message.status', description: 'Status pengiriman pesan (sent/delivered/read/error)', icon: 'check-circle' },
    { event: 'connection.open', description: 'Session WhatsApp berhasil terhubung', icon: 'link' },
    { event: 'connection.close', description: 'Session WhatsApp terputus', icon: 'unlink' },
    { event: 'test', description: 'Event test untuk verifikasi webhook', icon: 'zap' },
  ]
  res.json({ events })
})

// ── Webhook Config Reset ──
app.post('/api/webhook-config/reset', requireAuth, (req, res) => {
  runtimeWebhookUrl = ''
  runtimeWebhookSecret = ''
  runtimeWebhookToken = ''
  emitLog('info', `[Webhook] Config di-reset ke default env`)
  res.json({
    success: true,
    url: getEffectiveWebhookUrl(),
    secretConfigured: !!getEffectiveWebhookSecret(),
    tokenConfigured: !!getEffectiveWebhookToken(),
  })
})

// ── Webhook Retry ──
app.post('/api/webhook-retry', requireAuth, async (req, res) => {
  const { index } = req.body
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= webhookLogStore.length) {
    return res.status(400).json({ error: 'Index tidak valid' })
  }
  const entry = webhookLogStore[index]
  const url = entry.url
  if (!url) return res.status(400).json({ error: 'Tidak ada URL webhook untuk entry ini' })

  try {
    const payload = buildWebhookPayload(entry.event, { retry: true, originalTime: entry.time })
    const { statusCode, ok } = await postWebhook(url, payload, entry.event)
    recordWebhookDelivery(entry.event + ' (retry)', statusCode, ok ? 'success' : 'error', ok ? null : `HTTP ${statusCode}`)
    if (!ok) {
      return res.status(502).json({ error: `Endpoint merespons HTTP ${statusCode}`, success: false, statusCode })
    }
    res.json({ success: true, statusCode })
  } catch (err) {
    recordWebhookDelivery(entry.event + ' (retry)', 0, 'error', err.message)
    res.status(502).json({ error: err.message })
  }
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
  const phone = sanitizePhone(req.params.phone)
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
  const phone = sanitizePhone(req.params.phone)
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
  const phone = sanitizePhone(req.params.phone)
  const jid = req.query.jid
  if (!phone || !jid) return res.status(400).json({ error: 'phone dan jid diperlukan' })
  const limit = Math.min(parseInt(req.query.limit) || 50, 200)
  const msgs = getMessages(phone, jid, limit)
  res.json({ messages: msgs })
})

// ── Chat: Hapus percakapan ──
app.delete('/api/chat/conversations/:phone/:jid', requireAuth, (req, res) => {
  const phone = sanitizePhone(req.params.phone)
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
  const cleanPhone = sanitizePhone(phone)
  const cleanTo = sanitizePhone(to)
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

// ===== START =====
async function restoreExistingSessions() {
  try {
    emitLog('info', `🔍 Starting session restore from ${AUTH_BASE}...`)

    if (!fs.existsSync(AUTH_BASE)) {
      emitLog('info', `📁 No auth folder found at ${AUTH_BASE}`)
      return
    }

    const dirs = fs.readdirSync(AUTH_BASE)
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
        emitLog('debug', `Creds loaded for ${name}: registered=${creds.registered}`)

        if (creds.registered) {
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
  emitLog('info', `API: POST /api/pair, /api/send, /api/send-group, /api/webhook-test`)
  emitLog('info', `API: GET /api/webhook-config, /api/webhook-log, /api/chat/conversations, /api/chat/messages`)
  emitLog('info', `CORS origin: ${CORS_ORIGIN}`)
  if (TRUST_PROXY) emitLog('info', `Trust proxy: ${TRUST_PROXY} hop(s)`)
  emitLog('info', `API_KEY: ${API_KEY ? '[TERKONFIGURASI]' : '[TIDAK TERKONFIGURASI]'}`)
  emitLog('info', `Webhook: ${WEBHOOK_URL ? '[TERKONFIGURASI]' : '[TIDAK ADA]'}`)
  if (WEBHOOK_TOKEN) emitLog('info', `Webhook token: [TERKONFIGURASI] (dikirim sebagai X-Webhook-Token)`)
  emitLog('info', `Webhook delivery: timeout ${WEBHOOK_TIMEOUT_MS}ms, retry ${WEBHOOK_RETRIES}x`)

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
  setTimeout(() => process.exit(0), 2000)
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))

process.on('uncaughtException', (err) => {
  emitLog('error', `Uncaught exception: ${err.message}`, err)
  process.exit(1)
})

process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? reason.message : String(reason)
  const err = reason instanceof Error ? reason : undefined
  emitLog('error', `Unhandled rejection: ${msg}`, err)
})
