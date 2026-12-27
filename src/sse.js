// Server-Sent Events untuk dashboard: log, status pairing, dan chat
const { SSE_HEARTBEAT_INTERVAL } = require('./config')

class EventStream {
  constructor() {
    this.clients = new Set()
  }

  // Buka koneksi, kirim data awal, lalu jaga dengan heartbeat agar proxy tidak memutusnya
  open(req, res, initial = []) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    for (const item of initial) res.write(`data: ${JSON.stringify(item)}\n\n`)
    this.clients.add(res)
    const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), SSE_HEARTBEAT_INTERVAL)
    req.on('close', () => {
      clearInterval(heartbeat)
      this.clients.delete(res)
    })
  }

  send(data) {
    const line = `data: ${JSON.stringify(data)}\n\n`
    for (const res of this.clients) {
      try {
        res.write(line)
      } catch {
        this.clients.delete(res)
      }
    }
  }
}

module.exports = { EventStream }
