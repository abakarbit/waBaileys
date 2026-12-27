// Normalisasi dan validasi nomor serta JID tujuan dari client (D4)
const { DEFAULT_COUNTRY_CODE } = require('./config')

function isValidPhone(phone) {
  return typeof phone === 'string' && /^\d{8,15}$/.test(phone)
}

function sanitizePhone(phone) {
  return String(phone).replace(/[^\d+]/g, '').replace(/^\+/, '')
}

// Nomor internasional tidak pernah diawali 0, jadi 08xx aman diubah ke 628xx.
function normalizePhone(phone) {
  return sanitizePhone(phone).replace(/^0(?=\d)/, DEFAULT_COUNTRY_CODE)
}

// Ubah tujuan (nomor atau JID personal) menjadi JID. null bila tidak valid.
function toPersonalJid(to) {
  const value = String(to).trim()
  if (value.includes('@')) {
    return /^\d{6,20}(:\d+)?@(s\.whatsapp\.net|lid)$/.test(value) ? value : null
  }
  if (/[a-z]/i.test(value)) return null
  const phone = normalizePhone(value)
  return isValidPhone(phone) ? `${phone}@s.whatsapp.net` : null
}

function toGroupJid(group) {
  const value = String(group).trim()
  const jid = value.includes('@') ? value : `${value}@g.us`
  return /^\d+(-\d+)?@g\.us$/.test(jid) ? jid : null
}

module.exports = { isValidPhone, sanitizePhone, normalizePhone, toPersonalJid, toGroupJid }
