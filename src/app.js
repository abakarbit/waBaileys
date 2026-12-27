// Aplikasi Express: header keamanan, CORS, body parser, route, dan jawaban galat JSON
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const express = require('express')
const { CORS_ORIGIN, MAX_BODY_SIZE, MEDIA_BODY_LIMIT, ROOT, TRUST_PROXY } = require('./config')
const { emitLog } = require('./log')
const { requireAuth } = require('./auth')
const authRoutes = require('./routes/auth')
const monitorRoutes = require('./routes/monitor')
const sessionsRoutes = require('./routes/sessions')
const sendRoutes = require('./routes/send')
const webhooksRoutes = require('./routes/webhooks')
const chatRoutes = require('./routes/chat')

const app = express()

app.use('/assets', express.static(path.join(ROOT, 'assets')))

// Trust proxy — agar req.ip akurat di belakang reverse proxy
if (TRUST_PROXY) {
  const hops = parseInt(TRUST_PROXY) || 1
  app.set('trust proxy', hops)
}

// ===== SECURITY HEADERS =====
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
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

for (const router of [authRoutes, monitorRoutes, sessionsRoutes, sendRoutes, webhooksRoutes, chatRoutes]) app.use(router)

// ── Login Page ──
app.get('/login', (req, res) => {
  const filePath = path.join(ROOT, 'login.html')
  if (!fs.existsSync(filePath)) {
    return res.status(404).send('login.html tidak ditemukan')
  }
  res.sendFile(filePath)
})

// ── Dashboard ──
app.get('/dashboard', (req, res) => {
  const filePath = path.join(ROOT, 'dashboard.html')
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

module.exports = { app }
