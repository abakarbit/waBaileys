/**
 * Gelembung pesan di halaman Chat: kiri untuk pesan masuk, kanan untuk pesan keluar,
 * pemisah tanggal, dan status pengiriman. Dipakai assets/app.js lewat window.ChatImprovements.
 * escapeHtml() di sini juga dipakai assets/app.js dan assets/api-explorer.js.
 */

function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// timestamp dalam milidetik
function formatMessageTime(timestamp) {
  return new Date(timestamp).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

function formatMessageDate(timestamp) {
  var date = new Date(timestamp);
  var today = new Date();
  var yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Hari ini';
  if (date.toDateString() === yesterday.toDateString()) return 'Kemarin';
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Status Baileys: 0=error, 1=pending, 2=sent, 3=delivered, 4=read, 5=played
var ACK_CLASSES = ['error', 'sending', 'sent', 'delivered', 'read', 'played'];
var STATUS_ICONS = { sending: '⏱', sent: '✓', delivered: '✓✓', read: '✓✓', played: '✓✓', error: '!' };

function ackStatusClass(ack) {
  return ACK_CLASSES[ack] || 'sent';
}

function statusColorForClass(statusClass) {
  return (statusClass === 'read' || statusClass === 'played') ? '#1f97ff' : 'inherit';
}

var lastMessageDate = null;

function appendChatMessage(msg, isOptimistic) {
  var container = document.getElementById('chatMessages');
  if (!container) return;

  var empty = container.querySelector('.chat-empty-state');
  if (empty) container.innerHTML = '';
  // Percakapan lain dimuat ke wadah kosong: pemisah tanggal harus muncul lagi
  if (!container.querySelector('.msg-date-separator')) lastMessageDate = null;

  var timestamp = msg.timestamp ? msg.timestamp * 1000 : Date.now();
  var dateStr = formatMessageDate(timestamp);
  if (lastMessageDate !== dateStr) {
    var separator = document.createElement('div');
    separator.className = 'msg-date-separator';
    separator.textContent = dateStr;
    container.appendChild(separator);
    lastMessageDate = dateStr;
  }

  var statusClass = isOptimistic ? 'sending' : ackStatusClass(msg.ack);
  var meta = '<span class="chat-msg-time">' + formatMessageTime(timestamp) + '</span>';
  if (msg.fromMe) {
    meta += '<span class="chat-msg-status" style="color: ' + statusColorForClass(statusClass) + '">' + STATUS_ICONS[statusClass] + '</span>';
  }

  var msgDiv = document.createElement('div');
  msgDiv.className = 'chat-msg ' + (msg.fromMe ? 'outgoing' : 'incoming');
  // id ditentukan pengirim pesan: hanya dipakai lewat properti DOM, tidak disisipkan ke HTML
  msgDiv.id = 'msg-' + (msg.id || Math.random().toString(36));
  msgDiv.innerHTML =
    '<div class="chat-msg-content">' + escapeHtml(msg.text || '') + '</div>' +
    '<div class="chat-msg-outgoing-meta">' + meta + '</div>';
  container.appendChild(msgDiv);

  setTimeout(function() { container.scrollTop = container.scrollHeight; }, 50);
}

function updateMessageStatus(msgId, ack) {
  if (!msgId) return;
  var el = document.getElementById('msg-' + msgId);
  var statusEl = el && el.querySelector('.chat-msg-status');
  if (!statusEl) return;
  var statusClass = ackStatusClass(ack);
  statusEl.textContent = STATUS_ICONS[statusClass];
  statusEl.style.color = statusColorForClass(statusClass);
}

window.ChatImprovements = {
  appendMessage: appendChatMessage,
  updateMessageStatus: updateMessageStatus
};
