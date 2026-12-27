/**
 * WhatsApp Web-like Chat Improvements
 *
 * Single source of truth untuk logika web chat (bubble, status, date separator, dsb).
 * Dipakai dashboard.html melalui window.ChatImprovements.
 *
 * Fitur:
 * 1. Bubble kanan-kiri seperti WhatsApp
 * 2. Delivery status (sending ⏱, sent ✓, delivered ✓✓, read ✓✓)
 * 3. Typing indicator (3 dot animation)
 * 4. Date group separator
 * 5. Message actions (hover)
 */

// === UTILS ===
function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// === MESSAGE FORMATTING ===
// timestamp dalam milidetik
function formatMessageTime(timestamp) {
  var date = new Date(timestamp);
  return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

function formatMessageDate(timestamp) {
  var date = new Date(timestamp);
  var today = new Date();
  var yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  if (date.toDateString() === today.toDateString()) {
    return 'Hari ini';
  } else if (date.toDateString() === yesterday.toDateString()) {
    return 'Kemarin';
  }
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

// === DELIVERY STATUS ===
// Status Baileys: 0=error, 1=pending, 2=sent, 3=delivered, 4=read, 5=played
var STATUS_ICONS = {
  sending: '⏱',    // clock
  sent: '✓',       // single check
  delivered: '✓✓', // double check
  read: '✓✓',      // double check (blue)
  played: '✓✓',    // double check (blue)
  error: '!'       // error mark
};

function ackStatusClass(ack) {
  switch (ack) {
    case 0: return 'error';
    case 1: return 'sending';
    case 2: return 'sent';
    case 3: return 'delivered';
    case 4: return 'read';
    case 5: return 'played';
    default: return 'sent';
  }
}

function statusColorForClass(statusClass) {
  return (statusClass === 'read' || statusClass === 'played') ? '#1f97ff' : 'inherit';
}

// === APPEND MESSAGE WITH GROUPING ===
var lastMessageDate = null;
var lastMessageSender = null;

function appendChatMessage(msg, isOptimistic) {
  var container = document.getElementById('chatMessages');
  if (!container) return;

  // Remove empty state
  var empty = container.querySelector('.chat-empty-state');
  if (empty) container.innerHTML = '';

  var isOutgoing = msg.fromMe;
  var timestamp = msg.timestamp ? msg.timestamp * 1000 : Date.now();
  var time = formatMessageTime(timestamp);
  var dateStr = formatMessageDate(timestamp);

  var text = msg.text || '';
  var msgId = msg.id || Math.random().toString(36);

  // Add date separator jika hari beda
  if (lastMessageDate !== dateStr) {
    var separator = document.createElement('div');
    separator.className = 'msg-date-separator';
    separator.textContent = dateStr;
    container.appendChild(separator);
    lastMessageDate = dateStr;
    lastMessageSender = null; // Reset sender untuk new day
  }

  // Determine status icon untuk outgoing
  var statusClass = isOptimistic ? 'sending' : ackStatusClass(msg.ack);
  var statusIcon = STATUS_ICONS[statusClass] || '';
  var statusColor = statusColorForClass(statusClass);

  // Build message HTML
  var msgDiv = document.createElement('div');
  msgDiv.className = 'chat-msg ' + (isOutgoing ? 'outgoing' : 'incoming');
  msgDiv.id = 'msg-' + msgId;
  msgDiv.innerHTML =
    '<div class="chat-msg-content">' + escapeHtml(text) + '</div>' +
    (isOutgoing ?
      '<div class="chat-msg-outgoing-meta">' +
        '<span class="chat-msg-time">' + time + '</span>' +
        '<span class="chat-msg-status" style="color: ' + statusColor + '">' + statusIcon + '</span>' +
      '</div>'
      : '<div class="chat-msg-outgoing-meta"><span class="chat-msg-time">' + time + '</span></div>'
    );

  // Hover actions
  var actions = document.createElement('div');
  actions.className = 'msg-actions';
  actions.innerHTML =
    '<button class="msg-action-btn" title="React" onclick="alert(\'Soon\')">😊</button>' +
    '<button class="msg-action-btn" title="Forward" onclick="alert(\'Soon\')">↗</button>' +
    '<button class="msg-action-btn" title="Delete" data-action="delete" style="color:var(--danger)">🗑</button>';
  // msgId ditentukan pengirim pesan, jadi jangan pernah disisipkan ke HTML
  actions.querySelector('[data-action="delete"]').addEventListener('click', function() {
    deleteMessage(msgId);
  });

  msgDiv.appendChild(actions);
  container.appendChild(msgDiv);

  // Auto-scroll
  setTimeout(() => {
    var scrollDiv = document.getElementById('chatMessages');
    if (scrollDiv) scrollDiv.scrollTop = scrollDiv.scrollHeight;
  }, 50);
}

// === UPDATE DELIVERY STATUS (real-time ack) ===
function updateMessageStatus(msgId, ack) {
  if (!msgId) return;
  var el = document.getElementById('msg-' + msgId);
  if (!el) return;
  var statusEl = el.querySelector('.chat-msg-status');
  if (!statusEl) return;

  var statusClass = ackStatusClass(ack);
  statusEl.textContent = STATUS_ICONS[statusClass] || '';
  statusEl.style.color = statusColorForClass(statusClass);
  el.classList.toggle('msg-error', statusClass === 'error');
}

// === TYPING INDICATOR ===
function showTypingIndicator(senderName) {
  var container = document.getElementById('chatMessages');
  if (!container) return;

  // Check if already shown
  if (container.querySelector('.typing-bubble')) return;

  var typing = document.createElement('div');
  typing.className = 'chat-msg incoming typing-bubble';
  typing.innerHTML =
    '<div style="display:flex;gap:4px;height:16px">' +
      '<span style="width:8px;height:8px;border-radius:50%;background:var(--text-muted);animation:typingDot 1.4s infinite"></span>' +
      '<span style="width:8px;height:8px;border-radius:50%;background:var(--text-muted);animation:typingDot 1.4s infinite 0.2s"></span>' +
      '<span style="width:8px;height:8px;border-radius:50%;background:var(--text-muted);animation:typingDot 1.4s infinite 0.4s"></span>' +
    '</div>';

  container.appendChild(typing);
  container.scrollTop = container.scrollHeight;
}

function hideTypingIndicator() {
  var container = document.getElementById('chatMessages');
  if (!container) return;
  var typing = container.querySelector('.typing-bubble');
  if (typing) typing.remove();
}

// === DELETE MESSAGE ===
function deleteMessage(msgId) {
  if (confirm('Hapus pesan ini?')) {
    var msgEl = document.getElementById('msg-' + msgId);
    if (msgEl) {
      msgEl.style.opacity = '0';
      setTimeout(() => msgEl.remove(), 200);
    }
    // TODO: send DELETE to API
  }
}

// === INJECT TYPING ANIMATION CSS ===
(function() {
  var style = document.createElement('style');
  style.textContent = `
    @keyframes typingDot {
      0%, 60%, 100% { transform: translateY(0); opacity: 0.7; }
      30% { transform: translateY(-8px); opacity: 1; }
    }
  `;
  document.head.appendChild(style);
})();

// === EXPORT ===
window.ChatImprovements = {
  appendMessage: appendChatMessage,
  formatTime: formatMessageTime,
  formatDate: formatMessageDate,
  updateMessageStatus: updateMessageStatus,
  showTyping: showTypingIndicator,
  hideTyping: hideTypingIndicator,
  deleteMessage: deleteMessage
};