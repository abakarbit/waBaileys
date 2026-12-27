// Route nomor bot: daftar, pairing, hapus, status pairing
const express = require('express')
const fs = require('fs')
const path = require('path')
const { AUTH_BASE, PAIRING_TTL } = require('../config')
const { isValidPhone } = require('../phone')
const { isPaired, pairingStream, resolveSessionPhone, sessionManager } = require('../sessions')
const { rateLimit, requireAuth } = require('../auth')

const router = express.Router()

// ── Daftar session ──
router.get('/api/sessions', requireAuth, (req, res) => {
  res.json({ sessions: sessionManager.listSessions() })
})

// ── Pairing (fleksibel: QR atau Pairing Code) ──
router.post('/api/pair', requireAuth, rateLimit(5, 60000), async (req, res) => {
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
router.delete('/api/sessions/:phone', requireAuth, async (req, res) => {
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

// ── Stream status pairing (token lewat ?token=) ──
router.get('/api/pairing-stream', requireAuth, (req, res) => {
  const current = [...sessionManager.sessions.values()].map((session) => ({
    phone: session.phone,
    code: session.pairingInfo?.code || null,
    time: session.pairingInfo?.time || null,
    expiresAt: session.pairingInfo?.expiresAt || null,
    qr: session.qrData || null,
    connected: session.connected,
    registered: isPaired(session.state.creds),
    status: session.connected ? 'paired' : (session.qrData ? 'qr' : (session.pairingInfo ? 'pairing' : 'idle')),
  }))
  pairingStream.open(req, res, current)
})

// ── Cek status pairing per nomor ──
router.get('/api/pairing-status/:phone', requireAuth, (req, res) => {
  const session = sessionManager.getSession(resolveSessionPhone(req.params.phone))
  if (!session) return res.json({ pairing: null })
  res.json({
    pairing: session.pairingInfo,
    connected: session.connected,
    registered: isPaired(session.state.creds),
  })
})

module.exports = router
