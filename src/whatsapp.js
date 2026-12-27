// Pembantu data WhatsApp: teks pesan, JID kanonik (LID ke nomor), timestamp
const {
  isLidUser,
  isPnUser,
  isJidGroup,
  jidNormalizedUser,
} = require('baileys')

// ===== MESSAGE CONTENT HELPERS =====
// Ekstrak teks/keterangan dari konten pesan apa pun (teks, media, quote, viewOnce, dsb).
// `content` di sini adalah hasil extractMessageContent(msg.message) — sudah unwrap
// ephemeral/viewOnce/documentWithCaption/buttons/template.
function extractContentText(content) {
  if (!content) return ''
  if (typeof content === 'string') return content
  if (typeof content.conversation === 'string') return content.conversation
  if (content.extendedTextMessage?.text) return content.extendedTextMessage.text
  for (const field of [
    content.imageMessage?.caption,
    content.videoMessage?.caption,
    content.documentMessage?.caption,
    content.documentWithCaptionMessage?.message?.documentMessage?.caption,
    content.audioMessage?.text,
  ]) {
    if (typeof field === 'string' && field) return field
  }
  return ''
}

// ===== JID CANONICALIZATION =====
// Akun dengan LID membuat pesan masuk memakai `<lid>@lid` sedangkan pesan keluar
// memakai `<nomor>@s.whatsapp.net` — menghasilkan percakapan/kontak ganda.
// Semua jid dikanonikalkan ke bentuk PN (@s.whatsapp.net) bila memungkinkan.
async function resolveCanonicalJid(sock, jid, altJid) {
  if (!jid || typeof jid !== 'string') return jid
  // Grup: cukup normalisasi (buang device), domain tetap @g.us
  if (isJidGroup(jid)) return jidNormalizedUser(jid)

  const normalized = jidNormalizedUser(jid)
  if (isPnUser(normalized)) return normalized

  // jid berupa LID — pakai alt (PN) bila tersedia
  if (altJid && typeof altJid === 'string') {
    const normalizedAlt = jidNormalizedUser(altJid)
    if (isPnUser(normalizedAlt)) return normalizedAlt
  }

  // Terakhir: resolve lewat LID→PN mapping milik Baileys
  if (isLidUser(normalized)) {
    try {
      const pn = await sock?.signalRepository?.lidMapping?.getPNForLID(normalized)
      if (pn) {
        const normalizedPn = jidNormalizedUser(pn)
        if (isPnUser(normalizedPn)) return normalizedPn
      }
    } catch (e) {
      // biarkan pakai LID bila mapping gagal
    }
  }

  return normalized
}

// Ambil nomor (digit) dari jid/nomor apa pun. Kembalikan '' bila bukan nomor valid.
function phoneFromJid(value) {
  if (!value) return ''
  const user = String(value).split('@')[0].split(':')[0].replace(/[^\d]/g, '')
  return /^\d{6,20}$/.test(user) ? user : ''
}

// Normalisasi timestamp Baileys ke detik (integer). Baileys bisa memberi number atau Date.
function normalizeMessageTimestamp(ts) {
  if (typeof ts === 'number') return Math.floor(ts)
  if (ts instanceof Date) return Math.floor(ts.getTime() / 1000)
  return Math.floor(Date.now() / 1000)
}

module.exports = {
  extractContentText,
  resolveCanonicalJid,
  phoneFromJid,
  normalizeMessageTimestamp,
}
