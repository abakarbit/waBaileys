// Preload untuk test: mengganti socket Baileys dengan tiruan. Tidak ada koneksi ke WhatsApp.
// Perilaku tujuan: ...463 ditolak 463, ...479 ditolak 479, ...000 tidak pernah di-ack.
const { isMainThread } = require('worker_threads')
if (isMainThread) {
  const Module = require('module')
  const EventEmitter = require('events')
  const fs = require('fs')
  const http = require('http')
  const path = require('path')

  const real = require('baileys')
  const load = Module._load
  const socks = {}
  const sent = []
  let seq = 0

  function makeWASocket({ auth }) {
    const phone = auth.creds._phone
    const ev = new EventEmitter()
    const ws = new EventEmitter()
    const sock = {
      ev, ws,
      user: { id: `${phone}:1@s.whatsapp.net` },
      end() {},
      requestPairingCode: async () => 'ABCDEFGH',
      onWhatsApp: async (jid) => [{ jid, exists: !jid.startsWith('62800') }],
      groupFetchAllParticipating: async () => ({
        '120363000000000001@g.us': { id: '120363000000000001@g.us', subject: 'Tim B', size: 3 },
        '120363000000000002@g.us': { id: '120363000000000002@g.us', subject: 'Tim A', participants: [{}, {}], announce: true },
      }),
      async sendMessage(jid, content) {
        const id = `MSG${++seq}`
        const media = content.image || content.document
        sent.push({ jid, id, text: content.text ?? content.caption, bytes: Buffer.isBuffer(media) ? media.length : null, url: media?.url })
        const user = jid.split('@')[0]
        const error = user.endsWith('463') ? '463' : user.endsWith('479') ? '479' : undefined
        if (!user.endsWith('000')) setTimeout(() => ws.emit('CB:ack,class:message', { attrs: { id, error } }), 20)
        return { key: { id, remoteJid: jid, fromMe: true } }
      },
    }
    socks[phone] = sock
    setTimeout(() => ev.emit('connection.update', auth.creds.account ? { connection: 'open' } : { qr: 'qr' }), 50)
    return sock
  }

  Module._load = function (request, ...rest) {
    if (request !== 'baileys') return load.call(this, request, ...rest)
    return {
      ...real,
      makeWASocket,
      fetchLatestBaileysVersion: async () => ({ version: [1] }),
      useMultiFileAuthState: async (dir) => {
        let creds = {}
        try { creds = JSON.parse(fs.readFileSync(path.join(dir, 'creds.json'))) } catch {}
        creds._phone = path.basename(dir)
        return { state: { creds }, saveCreds() {} }
      },
    }
  }

  // Kanal kendali: test memicu event WhatsApp dan membaca pesan yang "terkirim"
  http.createServer((req, res) => {
    let body = ''
    req.on('data', (d) => { body += d }).on('end', () => {
      if (req.method === 'POST') {
        const { phone, event, data } = JSON.parse(body)
        socks[phone].ev.emit(event, data)
      }
      res.end(JSON.stringify(sent))
    })
  }).listen(Number(process.env.MOCK_PORT), '127.0.0.1')
}
