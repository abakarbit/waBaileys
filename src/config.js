// Konfigurasi dari environment. Server berhenti bila API_KEY wajib tetapi kosong
const path = require('path')

const ROOT = path.join(__dirname, '..') // folder proyek: HTML dan assets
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

module.exports = {
  ROOT,
  AUTH_BASE,
  LOG_LEVEL,
  PORT,
  API_KEY,
  CORS_ORIGIN,
  TRUST_PROXY,
  WEBHOOK_URL,
  WEBHOOK_SECRET,
  WEBHOOK_TIMEOUT_MS,
  WEBHOOK_RETRY_SCHEDULE,
  DEFAULT_USERNAME,
  DEFAULT_PASSWORD,
  DEFAULT_DISPLAY_NAME,
  PAIRING_TTL,
  MAX_RECONNECT_DELAY,
  RECONNECT_BASE_DELAY,
  SSE_HEARTBEAT_INTERVAL,
  PAIRING_REQUEST_TIMEOUT,
  MAX_LOG_ENTRIES,
  MAX_MESSAGE_LENGTH,
  MAX_BODY_SIZE,
  SEND_RATE_LIMIT,
  DEFAULT_COUNTRY_CODE,
  SEND_ACK_TIMEOUT,
  RECONNECT_WAIT,
  MEDIA_BODY_LIMIT,
  CONTACTS_FILE,
}
