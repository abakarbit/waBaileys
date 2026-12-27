// Route login dashboard: /api/login, /api/me, /api/logout
const express = require('express')
const { API_KEY, DEFAULT_PASSWORD, DEFAULT_USERNAME } = require('../config')
const { createSession, dashboardSessions, getSession, rateLimit, requireAuth, safeEqual } = require('../auth')

const router = express.Router()

// ── LOGIN ──
router.post('/api/login', rateLimit(10, 5 * 60 * 1000), (req, res) => {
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
router.get('/api/me', requireAuth, (req, res) => {
  res.json({
    user: req.user,
    authType: req.authType,
  })
})

// ── UPDATE DISPLAY NAME ──
router.put('/api/me', requireAuth, (req, res) => {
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
router.post('/api/logout', (req, res) => {
  const auth = req.headers.authorization || ''
  const credentials = auth.replace(/^Bearer\s+/i, '')
  if (dashboardSessions.has(credentials)) {
    dashboardSessions.delete(credentials)
  }
  res.json({ success: true, message: 'Logged out' })
})

module.exports = router
