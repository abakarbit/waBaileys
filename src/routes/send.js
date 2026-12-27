// Route kirim: /api/send, /api/send-group, /api/check-number, /api/groups
const express = require('express')
const { MAX_MESSAGE_LENGTH, SEND_ACK_TIMEOUT, SEND_RATE_LIMIT } = require('../config')
const { emitLog } = require('../log')
const { raiseMessageAck, storeMessageAck, storeOutgoingMessage } = require('../messages')
const { isValidPhone, normalizePhone, toGroupJid, toPersonalJid } = require('../phone')
const { resolveCanonicalJid } = require('../whatsapp')
const { resolveSessionPhone, sessionManager } = require('../sessions')
const { rateLimit, requireAuth } = require('../auth')

const router = express.Router()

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
router.post('/api/check-number', requireAuth, rateLimit(10, 60000), async (req, res) => {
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
  const { sock } = session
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
router.post('/api/send', rateLimit(SEND_RATE_LIMIT, 60000), (req, res) =>
  handleSend(req, res, { target: 'to', toJid: (to) => toPersonalJid(to) || (String(to).includes('@g.us') ? toGroupJid(to) : null), label: 'Pesan' }))

// ── Kirim ke grup ──
router.post('/api/send-group', rateLimit(SEND_RATE_LIMIT, 60000), (req, res) =>
  handleSend(req, res, { target: 'groupJid', toJid: toGroupJid, label: 'Pesan grup' }))

// ── Daftar grup yang diikuti session (sumber groupJid untuk /api/send-group) ──
router.get('/api/groups/:phone', requireAuth, rateLimit(10, 60000), async (req, res) => {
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

module.exports = router
