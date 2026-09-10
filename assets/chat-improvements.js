/**
 * WhatsApp Web-like Chat Improvements
 * 
 * Fitur:
 * 1. Bubble kanan-kiri seperti WhatsApp
 * 2. Delivery status (sent ✓, delivered ✓✓, read ✓✓)
 * 3. Typing indicator (3 dot animation)
 * 4. Date group separator
 * 5. Message actions (hover)
 * 6. Better UX
 */

// === MESSAGE FORMATTING ===
function formatMessageTime(timestamp) {
  var date = new Date(timestamp * 1000 || timestamp);
  return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

function formatMessageDate(timestamp) {
  var date = new Date(timestamp * 1000 || timestamp);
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

// === DELIVERY STATUS ICONS ===
// var (bukan const) — agar tidak bentrok dengan `var STATUS_ICONS` di dashboard.html.
// const di script eksternal yang dimuat setelah inline script akan melempar
// SyntaxError: Identifier 'STATUS_ICONS' has already been declared.
var STATUS_ICONS = {
  sending: '⏱',    // clock
  sent: '✓',       // single check
  delivered: '✓✓', // double check
  read: '✓✓'       // double check (same, but could add color diff)
};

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
  var date = new Date(timestamp);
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
  var statusClass = 'sent';
  if (isOptimistic) statusClass = 'sending';
  else if (msg.ack === 2) statusClass = 'delivered';
  else if (msg.ack === 3) statusClass = 'read';
  
  var statusIcon = STATUS_ICONS[statusClass] || '';
  var statusColor = (msg.ack === 3) ? 'color: #1f97ff' : 'color: inherit';

  // Build message HTML
  var msgDiv = document.createElement('div');
  msgDiv.className = 'chat-msg ' + (isOutgoing ? 'outgoing' : 'incoming');
  msgDiv.id = 'msg-' + msgId;
  msgDiv.innerHTML = 
    '<div class="chat-msg-content">' + escapeHtml(text) + '</div>' +
    (isOutgoing ? 
      '<div class="chat-msg-outgoing-meta">' +
        '<span class="chat-msg-time">' + time + '</span>' +
        '<span class="chat-msg-status" style="' + statusColor + '">' + statusIcon + '</span>' +
      '</div>'
      : '<div class="chat-msg-outgoing-meta"><span class="chat-msg-time">' + time + '</span></div>'
    );

  // Hover actions
  var actions = document.createElement('div');
  actions.className = 'msg-actions';
  actions.innerHTML = 
    '<button class="msg-action-btn" title="React" onclick="alert(\'Soon\')">😊</button>' +
    '<button class="msg-action-btn" title="Forward" onclick="alert(\'Soon\')">↗</button>' +
    '<button class="msg-action-btn" title="Delete" onclick="deleteMessage(\'' + msgId + '\')" style="color:var(--danger)">🗑</button>';
  
  msgDiv.appendChild(actions);
  container.appendChild(msgDiv);

  // Auto-scroll
  setTimeout(() => {
    var scrollDiv = document.getElementById('chatMessages');
    scrollDiv.scrollTop = scrollDiv.scrollHeight;
  }, 50);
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
  var typing = document.getElementById('chatMessages').querySelector('.typing-bubble');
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
  showTyping: showTypingIndicator,
  hideTyping: hideTypingIndicator,
  deleteMessage: deleteMessage
};
