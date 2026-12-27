// Route chat dashboard: stream, percakapan, kontak, dan mulai chat baru
const express = require('express')
const {
  isLidUser,
  isPnUser,
  isJidGroup,
} = require('baileys')
const { emitLog } = require('../log')
const { chatStream, getConversations, getMessages, messageStore } = require('../messages')
const { isValidPhone, normalizePhone } = require('../phone')
const { phoneFromJid, resolveCanonicalJid } = require('../whatsapp')
const { resolveSessionPhone, sessionManager } = require('../sessions')
const { rateLimit, requireAuth } = require('../auth')

const router = express.Router()

// ── Chat: SSE endpoint untuk real-time messages ──
router.get('/api/chat/stream', requireAuth, (req, res) => {
  chatStream.open(req, res)
})

// ── Chat: Daftar percakapan ──
router.get('/api/chat/conversations/:phone', requireAuth, (req, res) => {
  const phone = resolveSessionPhone(req.params.phone)
  if (!phone) {
    emitLog('warn', '[Chat] Invalid phone number in conversations request')
    return res.status(400).json({ error: 'Nomor session diperlukan' })
  }
  try {
    const convs = getConversations(phone)
    emitLog('info', `[Chat] Loaded ${convs.length} conversations for ${phone}`)
    res.json({ conversations: convs })
  } catch (err) {
    emitLog('error', `[Chat] Error loading conversations for ${phone}: ${err.message}`)
    res.status(500).json({ error: 'Internal server error: ' + err.message })
  }
})

// ── Chat: Daftar kontak tersedia (dari session) ──
router.get('/api/contacts/:phone', requireAuth, async (req, res) => {
  const phone = resolveSessionPhone(req.params.phone)
  if (!phone) return res.status(400).json({ error: 'Nomor session diperlukan' })

  const session = sessionManager.getSession(phone)
  if (!session) return res.status(404).json({ error: 'Session tidak ditemukan' })
  if (!session.connected) return res.status(503).json({ error: 'Session belum terhubung' })

  try {
    // Kontak dikumpulkan dari event Baileys (contacts.upsert/update, messaging-history.set).
    // Baileys v7 tidak menyediakan sock.store, jadi dikelola sendiri per session.
    const contactMap = session.contacts || new Map()
    // Dedupe per nomor PN: satu kontak bisa tercatat dua kali (key LID dan key nomor)
    const byPhone = new Map()

    // Prioritas sumber nama: name (buku kontak) > notify > pushName > nomor
    const pickName = (contact) => {
      if (contact.name) return { name: contact.name, rank: 3 }
      if (contact.notify) return { name: contact.notify, rank: 2 }
      if (contact.pushName) return { name: contact.pushName, rank: 1 }
      return { name: '', rank: 0 }
    }

    const mergeContact = (rawPhone, jid, contact) => {
      if (!rawPhone) return
      const existing = byPhone.get(rawPhone)
      const picked = pickName(contact)
      // Nama dengan peringkat lebih tinggi menang; peringkat sama -> yang sudah ada dipertahankan
      const useNew = !existing || picked.rank > existing._nameRank
      byPhone.set(rawPhone, {
        jid: `${rawPhone}@s.whatsapp.net`,
        phone: rawPhone,
        name: (useNew ? picked.name : existing.name) || existing?.name || rawPhone,
        pushName: contact.pushName || existing?.pushName || '',
        shortName: contact.shortName || existing?.shortName || '',
        isBusiness: contact.isBusiness || existing?.isBusiness || false,
        isMyContact: contact.isMyContact || existing?.isMyContact || false,
        _nameRank: useNew ? picked.rank : existing._nameRank,
      })
    }

    for (const [jid, contact] of contactMap) {
      if (isJidGroup(jid)) continue // hanya kontak individual
      let rawPhone = phoneFromJid(contact.phoneNumber) || (isPnUser(jid) ? phoneFromJid(jid) : '')
      if (!rawPhone && isLidUser(jid)) {
        // Kontak hanya punya LID — resolve ke nomor lewat mapping Baileys
        const canonical = await resolveCanonicalJid(session.sock, jid)
        rawPhone = isPnUser(canonical) ? phoneFromJid(canonical) : ''
      }
      if (!rawPhone) continue
      mergeContact(rawPhone, jid, contact)
    }

    // Fallback: jika belum ada data kontak, ambil nomor dari percakapan yang tersimpan
    if (byPhone.size === 0) {
      for (const conv of getConversations(phone)) {
        if (isJidGroup(conv.jid)) continue
        const rawPhone = phoneFromJid(conv.jid)
        if (!rawPhone) continue
        mergeContact(rawPhone, conv.jid, { notify: conv.pushName || '', pushName: conv.pushName || '' })
      }
    }

    const contactList = Array.from(byPhone.values())
      .map(({ _nameRank, ...c }) => c)
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''))

    res.json({
      success: true,
      total: contactList.length,
      contacts: contactList
    })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── Chat: Riwayat pesan per kontak ──
router.get('/api/chat/messages/:phone', requireAuth, (req, res) => {
  const phone = resolveSessionPhone(req.params.phone)
  const jid = req.query.jid
  if (!phone || !jid) return res.status(400).json({ error: 'phone dan jid diperlukan' })
  const limit = Math.min(parseInt(req.query.limit) || 50, 200)
  const msgs = getMessages(phone, jid, limit)
  res.json({ messages: msgs })
})

// ── Chat: Hapus percakapan ──
router.delete('/api/chat/conversations/:phone/:jid', requireAuth, (req, res) => {
  const phone = resolveSessionPhone(req.params.phone)
  const jid = req.params.jid
  if (!phone || !jid) return res.status(400).json({ error: 'phone dan jid diperlukan' })
  let removed = 0
  for (let i = messageStore.length - 1; i >= 0; i--) {
    if (messageStore[i].phone === phone && messageStore[i].jid === jid) {
      messageStore.splice(i, 1)
      removed++
    }
  }
  emitLog('info', `[Chat] ${removed} pesan dihapus untuk ${jid} (session ${phone})`)
  res.json({ success: true, removed })
})

// ── Chat: Mulai percakapan baru (validasi nomor) ──
router.post('/api/chat/new', requireAuth, rateLimit(10, 60000), async (req, res) => {
  const { phone, to } = req.body
  if (!phone || !to) return res.status(400).json({ error: 'phone dan to wajib diisi' })
  const cleanPhone = resolveSessionPhone(phone)
  const cleanTo = normalizePhone(to)
  if (!isValidPhone(cleanPhone)) return res.status(400).json({ error: 'Format nomor session tidak valid' })
  if (!isValidPhone(cleanTo)) return res.status(400).json({ error: 'Format nomor tujuan tidak valid' })

  const session = sessionManager.getSession(cleanPhone)
  if (!session) return res.status(404).json({ error: 'Session tidak ditemukan' })
  if (!session.connected) return res.status(503).json({ error: 'Session belum terhubung' })

  try {
    const targetJid = `${cleanTo}@s.whatsapp.net`
    const [result] = await session.sock.onWhatsApp(targetJid)
    if (!result || !result.exists) {
      return res.status(404).json({ error: 'Nomor tidak terdaftar di WhatsApp', exists: false })
    }
    // Selalu kembalikan jid PN agar konsisten dengan percakapan yang tersimpan
    const canonicalJid = await resolveCanonicalJid(session.sock, result.jid || targetJid)
    res.json({ success: true, jid: canonicalJid, exists: true })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

module.exports = router
