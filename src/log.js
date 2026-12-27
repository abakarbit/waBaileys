// Log ke stdout (pino) dan 500 entri terakhir untuk halaman Log dashboard
const pino = require('pino')
const { LOG_LEVEL, MAX_LOG_ENTRIES } = require('./config')
const { EventStream } = require('./sse')

// destination: 1 (fd stdout) — bukan '/dev/stdout', agar tetap jalan saat
// stdout berupa pipe (docker tanpa -t, systemd, dsb). '/dev/stdout' gagal ENXIO di pipe.
const logger = pino({
  level: LOG_LEVEL,
  transport: { target: 'pino/file', options: { destination: 1 } },
})

const logStore = []
const logStream = new EventStream()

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

  logStream.send(entry)
}

module.exports = { logStore, logStream, emitLog }
