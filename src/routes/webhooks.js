// Route kelola webhook dan riwayat pengiriman
const express = require('express')
const { emitLog } = require('../log')
const { WEBHOOK_EVENTS, WEBHOOK_TEST_EVENT, newId, newWebhookSecret, parseWebhookUrl, webhooks } = require('../webhooks')
const { requireAuth } = require('../auth')

const router = express.Router()

function validateWebhook(body, { partial = false } = {}) {
  const out = {}
  if (!partial || body.url !== undefined) {
    out.url = parseWebhookUrl(body.url)
    if (!out.url) return { error: 'url wajib berupa alamat http:// atau https:// yang valid' }
  }
  if (!partial || body.events !== undefined) {
    const events = body.events ?? ['*']
    if (!Array.isArray(events) || events.length === 0) return { error: 'events harus berupa array berisi minimal satu event' }
    const unknown = events.find((e) => e !== '*' && !Object.hasOwn(WEBHOOK_EVENTS, e))
    if (unknown !== undefined) return { error: `Event tidak dikenal: ${unknown}. Pilihan: *, ${Object.keys(WEBHOOK_EVENTS).join(', ')}` }
    out.events = events.includes('*') ? ['*'] : [...new Set(events)]
  }
  if (!partial || body.description !== undefined) out.description = String(body.description ?? '').trim().slice(0, 100)
  if (body.active !== undefined) {
    if (typeof body.active !== 'boolean') return { error: 'active harus true atau false' }
    out.active = body.active
  }
  return { value: out }
}

function findWebhook(req, res, next) {
  req.webhook = webhooks.endpoints.get(req.params.id)
  if (!req.webhook) return res.status(404).json({ error: 'Webhook tidak ditemukan' })
  next()
}

function editableWebhook(req, res, next) {
  if (req.webhook.id === 'env') return res.status(409).json({ error: 'Webhook ini berasal dari .env. Ubah WEBHOOK_URL dan WEBHOOK_SECRET di sana.' })
  next()
}

router.get('/api/webhooks', requireAuth, (req, res) => {
  res.json({ webhooks: [...webhooks.endpoints.values()].map((e) => webhooks.view(e)) })
})

router.post('/api/webhooks', requireAuth, (req, res) => {
  const { value, error } = validateWebhook(req.body)
  if (error) return res.status(400).json({ error })
  const endpoint = {
    id: newId('wh'), active: true, ...value,
    secret: newWebhookSecret(), createdAt: new Date().toISOString(), disabledReason: null,
  }
  webhooks.endpoints.set(endpoint.id, endpoint)
  webhooks.saveNow()
  emitLog('info', `[Webhook] ${endpoint.id} dibuat`)
  res.status(201).json({ success: true, webhook: webhooks.view(endpoint), secret: endpoint.secret })
})

router.get('/api/webhooks/events', requireAuth, (req, res) => {
  res.json({ events: Object.entries(WEBHOOK_EVENTS).map(([type, description]) => ({ type, description })) })
})

router.get('/api/webhooks/deliveries', requireAuth, (req, res) => {
  const { webhookId, status, type } = req.query
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 50, 1), 200)
  const deliveries = [...webhooks.deliveries.values()].reverse()
    .filter((d) => (!webhookId || d.webhookId === webhookId) && (!status || d.status === status) && (!type || d.type === type))
    .slice(0, limit)
    .map((d) => webhooks.viewDelivery(d))
  res.json({ deliveries })
})

router.get('/api/webhooks/deliveries/:id', requireAuth, (req, res) => {
  const delivery = webhooks.deliveries.get(req.params.id)
  if (!delivery) return res.status(404).json({ error: 'Pengiriman tidak ditemukan' })
  res.json({ delivery: webhooks.viewDelivery(delivery, true) })
})

// Percobaan langsung di luar jadwal. Isi dan webhook-id sama persis dengan yang asli.
router.post('/api/webhooks/deliveries/:id/retry', requireAuth, async (req, res) => {
  const delivery = webhooks.deliveries.get(req.params.id)
  if (!delivery) return res.status(404).json({ error: 'Pengiriman tidak ditemukan' })
  const endpoint = webhooks.endpoints.get(delivery.webhookId)
  if (!endpoint) return res.status(409).json({ error: 'Webhook tujuan sudah dihapus' })
  if (!endpoint.active) return res.status(409).json({ error: 'Webhook tujuan sedang nonaktif' })
  if (webhooks.running.has(delivery.id)) return res.status(409).json({ error: 'Pengiriman ini sedang berjalan' })
  delivery.status = 'pending'
  await webhooks.attempt(delivery, endpoint)
  res.json({ success: delivery.status === 'success', delivery: webhooks.viewDelivery(delivery, true) })
})

router.get('/api/webhooks/:id', requireAuth, findWebhook, (req, res) => {
  res.json({ webhook: webhooks.view(req.webhook) })
})

router.patch('/api/webhooks/:id', requireAuth, findWebhook, editableWebhook, (req, res) => {
  const { value, error } = validateWebhook(req.body, { partial: true })
  if (error) return res.status(400).json({ error })
  Object.assign(req.webhook, value)
  if (value.active) req.webhook.disabledReason = null
  webhooks.saveNow()
  webhooks.pump()
  res.json({ success: true, webhook: webhooks.view(req.webhook) })
})

router.delete('/api/webhooks/:id', requireAuth, findWebhook, editableWebhook, (req, res) => {
  webhooks.endpoints.delete(req.webhook.id)
  for (const d of webhooks.deliveries.values()) {
    if (d.webhookId === req.webhook.id && d.status === 'pending') webhooks._finish(d, 'failed', 'Webhook dihapus')
  }
  webhooks.saveNow()
  emitLog('info', `[Webhook] ${req.webhook.id} dihapus`)
  res.json({ success: true })
})

router.post('/api/webhooks/:id/rotate-secret', requireAuth, findWebhook, editableWebhook, (req, res) => {
  req.webhook.secret = newWebhookSecret()
  webhooks.saveNow()
  emitLog('info', `[Webhook] Secret ${req.webhook.id} diganti`)
  res.json({ success: true, secret: req.webhook.secret })
})

// Satu percobaan tanpa percobaan ulang; hasilnya langsung dikembalikan
router.post('/api/webhooks/:id/test', requireAuth, findWebhook, async (req, res) => {
  if (!req.webhook.active) return res.status(409).json({ error: 'Webhook sedang nonaktif' })
  const delivery = webhooks._enqueue(req.webhook, {
    id: newId('evt'), type: WEBHOOK_TEST_EVENT, timestamp: new Date().toISOString(),
    data: { message: 'Uji webhook dari waBaileys' },
  })
  await webhooks.attempt(delivery, req.webhook)
  res.json({ success: delivery.status === 'success', delivery: webhooks.viewDelivery(delivery, true) })
})

module.exports = router
