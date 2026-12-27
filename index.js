// Titik masuk: menjalankan server, memulihkan session tersimpan, dan berhenti dengan rapi
const fs = require('fs')
const path = require('path')
const { API_KEY, AUTH_BASE, CORS_ORIGIN, PORT, TRUST_PROXY, WEBHOOK_RETRY_SCHEDULE, WEBHOOK_TIMEOUT_MS } = require('./src/config')
const { emitLog } = require('./src/log')
const { webhooks } = require('./src/webhooks')
const { isPaired, sessionManager } = require('./src/sessions')
const { app } = require('./src/app')

async function restoreExistingSessions() {
  try {
    emitLog('info', `Memulihkan session dari ${AUTH_BASE}`)

    if (!fs.existsSync(AUTH_BASE)) {
      emitLog('info', `Folder auth ${AUTH_BASE} belum ada`)
      return
    }

    const dirs = fs.readdirSync(AUTH_BASE, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
    emitLog('info', `${dirs.length} folder session: ${dirs.join(', ')}`)

    if (dirs.length === 0) {
      emitLog('info', 'Belum ada session untuk dipulihkan')
      return
    }

    let restored = 0
    let skipped = 0
    let invalid = 0

    for (const name of dirs) {
      const credsPath = path.join(AUTH_BASE, name, 'creds.json')
      emitLog('debug', `[${name}] Memeriksa ${credsPath}`)

      if (!fs.existsSync(credsPath)) {
        emitLog('warn', `[${name}] Tidak ada creds.json, dilewati`)
        skipped++
        continue
      }

      try {
        const credsContent = fs.readFileSync(credsPath, 'utf8')
        const creds = JSON.parse(credsContent)
        emitLog('debug', `[${name}] registered=${creds.registered}, paired=${isPaired(creds)}`)

        if (isPaired(creds)) {
          emitLog('info', `[${name}] Memulai session`)
          await sessionManager.startSession(name)
          restored++
          emitLog('info', `[${name}] Session dipulihkan`)
        } else {
          invalid++
          emitLog('warn', `[${name}] Belum ter-pair, perlu pairing ulang`)
        }
      } catch (e) {
        invalid++
        emitLog('error', `[${name}] Gagal dipulihkan: ${e.message}`)
      }
    }

    emitLog('info', `Pemulihan selesai: ${restored} dipulihkan, ${invalid} tidak valid, ${skipped} dilewati`)
    if (restored === 0 && dirs.length > 0) {
      emitLog('warn', 'Tidak ada session yang dipulihkan. Periksa folder auth atau pairing ulang')
    }
  } catch (e) {
    emitLog('error', `Pemulihan session gagal: ${e.message}`)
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
    emitLog('warn', 'Folder auth tidak ditemukan. Akan dibuat saat pairing pertama')
  }

  // Restore session WhatsApp yang sudah pernah dipair
  await restoreExistingSessions()
})

// ===== GRACEFUL SHUTDOWN =====
async function shutdown(signal) {
  emitLog('info', `${signal} diterima, menghentikan semua session...`)
  for (const session of sessionManager.sessions.values()) {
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
