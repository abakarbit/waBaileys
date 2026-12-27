// Login dashboard, pemeriksaan API key atau token, dan rate limit
const crypto = require('crypto')
const { API_KEY, DEFAULT_DISPLAY_NAME, DEFAULT_USERNAME } = require('./config')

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

// ===== AUTH MIDDLEWARE =====
// Support: Authorization: Bearer *** atau X-API-Key: ***
// Untuk session dashboard: Authorization: Bearer ***
function requireAuth(req, res, next) {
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

module.exports = { dashboardSessions, createSession, getSession, safeEqual, requireAuth, rateLimit }
