// Route pemantauan: /health dan stream log
const express = require('express')
const { logStore, logStream } = require('../log')
const { sessionManager } = require('../sessions')
const { requireAuth } = require('../auth')

const router = express.Router()

// ── Health (publik: jangan sertakan nomor, JID, atau kode pairing) ──
router.get('/health', (req, res) => {
  const sessions = sessionManager.listSessions()
  res.json({
    status: sessions.some((s) => s.connected) ? 'connected' : 'disconnected',
    uptime: process.uptime(),
    sessionCount: sessionManager.countSessions(),
  })
})

// ── Stream log (EventSource tidak bisa mengirim header, jadi token lewat ?token=) ──
router.get('/api/logs', requireAuth, (req, res) => {
  logStream.open(req, res, logStore)
})

module.exports = router
