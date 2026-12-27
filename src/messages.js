// Riwayat chat di memori (2.000 pesan, semua nomor) dan stream chat dashboard
const { EventStream } = require('./sse')

const messageStore = []
const MAX_STORED_MESSAGES = 2000

function storeMessage(msg) {
  messageStore.push(msg)
  if (messageStore.length > MAX_STORED_MESSAGES) messageStore.shift()
}

// Update status pengiriman (ack) untuk pesan outgoing di message store.
// Status Baileys: 0=error, 1=pending, 2=sent, 3=delivered, 4=read, 5=played.
function storeMessageAck(phone, id, ack) {
  if (!id) return null
  for (let i = messageStore.length - 1; i >= 0; i--) {
    const m = messageStore[i]
    if (m.phone === phone && m.fromMe && m.id === id) {
      m.ack = ack
      return m
    }
  }
  return null
}

// Naikkan ack tanpa menimpa status yang lebih maju (delivered/read bisa tiba lebih dulu)
function raiseMessageAck(phone, id, ack) {
  const m = messageStore.find((x) => x.phone === phone && x.fromMe && x.id === id)
  if (m && m.ack < ack) m.ack = ack
}

// Simpan pesan outgoing. Jika sudah ada entry dengan id yang sama (mis. status ack
// lebih dulu masuk via messages.update), jangan timpa status/ack yang lebih baru.
function storeOutgoingMessage(msg) {
  if (msg.id) {
    for (const m of messageStore) {
      if (m.phone === msg.phone && m.fromMe && m.id === msg.id) {
        m.text = msg.text
        m.msgType = msg.msgType
        m.timestamp = msg.timestamp
        return m
      }
    }
  }
  storeMessage(msg)
  return msg
}

function getConversations(phone) {
  const convs = new Map()
  for (const msg of messageStore) {
    if (msg.phone !== phone) continue
    const key = msg.jid
    if (!convs.has(key)) {
      convs.set(key, { jid: key, lastMsg: msg, pushName: msg.pushName || '' })
    } else {
      const existing = convs.get(key)
      if (msg.timestamp > existing.lastMsg.timestamp) {
        existing.lastMsg = msg
      }
    }
  }
  return Array.from(convs.values())
    .sort((a, b) => (b.lastMsg.timestamp || 0) - (a.lastMsg.timestamp || 0))
}

function getMessages(phone, jid, limit = 50) {
  return messageStore
    .filter(m => m.phone === phone && m.jid === jid)
    .slice(-limit)
}

const chatStream = new EventStream()

function emitChatEvent(msgData) {
  chatStream.send(msgData)
}

module.exports = {
  messageStore,
  storeMessage,
  storeMessageAck,
  raiseMessageAck,
  storeOutgoingMessage,
  getConversations,
  getMessages,
  chatStream,
  emitChatEvent,
}
