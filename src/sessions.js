// Session WhatsApp per nomor bot: koneksi, reconnect, pairing, dan event ke webhook
const {
  makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  getContentType,
  extractMessageContent,
  isPnUser,
} = require('baileys')
const fs = require('fs')
const path = require('path')
const pino = require('pino')
const QRCode = require('qrcode')
const { AUTH_BASE, CONTACTS_FILE, MAX_RECONNECT_DELAY, PAIRING_REQUEST_TIMEOUT, PAIRING_TTL, RECONNECT_BASE_DELAY, RECONNECT_WAIT } = require('./config')
const { emitLog } = require('./log')
const { EventStream } = require('./sse')
const { webhooks } = require('./webhooks')
const { emitChatEvent, storeMessage, storeMessageAck } = require('./messages')
const { isValidPhone, normalizePhone, sanitizePhone } = require('./phone')
const { extractContentText, normalizeMessageTimestamp, resolveCanonicalJid } = require('./whatsapp')

// ===== RECONNECT STATE TRACKER =====
const reconnectState = new Map()

function getReconnectDelay(phone) {
  const state = reconnectState.get(phone) || { attempts: 0 }
  return Math.min(RECONNECT_BASE_DELAY * Math.pow(2, state.attempts), MAX_RECONNECT_DELAY)
}

function recordReconnectAttempt(phone) {
  const state = reconnectState.get(phone) || { attempts: 0 }
  state.attempts += 1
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

const pairingStream = new EventStream()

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
  pairingStream.send(enriched)
}

// Nomor session dari input client. Session lama bisa tersimpan apa adanya (mis. 08xx),
// jadi bentuk asli dicoba dulu sebelum bentuk yang dinormalkan.
function resolveSessionPhone(phone) {
  const raw = sanitizePhone(phone)
  if (isValidPhone(raw) && (sessionManager.getSession(raw) || fs.existsSync(path.join(AUTH_BASE, raw)))) return raw
  return normalizePhone(phone)
}

module.exports = {
  isPaired,
  sessionManager,
  pairingStream,
  resolveSessionPhone,
}
