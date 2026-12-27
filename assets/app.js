// === SVG Icons untuk toast ===
const ICONS = {
  success: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
  error: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'
};

// === UTILITAS ===
// Aman untuk isi elemen maupun atribut ber-kutip. JANGAN dipakai di dalam string JS
// pada onclick (entity di-decode dulu oleh browser) — pakai atribut data-*.
function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function clearLog() {
  document.getElementById('logBox').innerHTML = '';
}

function toast(type, msg) {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.innerHTML = ICONS[type] + '<span>' + escapeHtml(msg) + '</span>';
  container.appendChild(el);
  setTimeout(function() {
    el.classList.add('out');
    setTimeout(function() { el.remove(); }, 300);
  }, 4000);
}

// === AUTENTIKASI (via session login) ===
// Token didapat dari halaman login, tersimpan di localStorage
function getToken() {
  var t = localStorage.getItem('wabaileys_token');
  if (t) return t;
  // Belum login — redirect ke login page
  window.location.href = '/login';
  return null;
}

function getUser() {
  var raw = localStorage.getItem('wabaileys_user');
  if (raw) {
    try { return JSON.parse(raw); } catch(e) {}
  }
  return null;
}

// Helper fetch dengan auth header (session token atau API_KEY langsung)
function apiFetch(url, opts) {
  opts = opts || {};
  opts.headers = opts.headers || {};
  var token = getToken();
  if (token) opts.headers['Authorization'] = 'Bearer ' + token;
  return fetch(url, opts);
}

// SSE EventSource dengan token via query param
function apiEventSource(path) {
  var token = getToken();
  var url = token ? path + '?token=' + encodeURIComponent(token) : path;
  return new EventSource(url);
}

// Update user info di header
function updateUserInfo() {
  var user = getUser();
  if (user && user.displayName) {
    document.getElementById('userDisplayName').textContent = user.displayName;
  }
  // Fetch user info from server
  apiFetch('/api/me')
    .then(function(r) { return r.json(); })
    .then(function(data) {
      if (data.user) {
        localStorage.setItem('wabaileys_user', JSON.stringify(data.user));
        document.getElementById('userDisplayName').textContent = data.user.displayName;
      }
    })
    .catch(function() {});
}

// Logout
function doLogout() {
  showConfirmModal('Yakin ingin keluar dari dashboard?', function() {
    var token = localStorage.getItem('wabaileys_token');
    if (token) {
      fetch('/api/logout', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + token }
      }).catch(function() {});
    }
    localStorage.removeItem('wabaileys_token');
    localStorage.removeItem('wabaileys_user');
    window.location.href = '/login';
  }, 'Keluar', 'logout', 'Keluar');
}

// Change display name
function showSettings() {
  document.getElementById('settingsModal').classList.add('open');
  var user = getUser();
  if (user) document.getElementById('settingsName').value = user.displayName || '';
  setTimeout(function() { document.getElementById('settingsName').focus(); }, 100);
}
function hideSettings() {
  document.getElementById('settingsModal').classList.remove('open');
}
async function saveSettings() {
  var name = document.getElementById('settingsName').value.trim();
  if (!name) return toast('error', 'Nama tampilan wajib diisi');
  try {
    var r = await apiFetch('/api/me', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: name })
    });
    var data = await r.json();
    if (r.ok) {
      localStorage.setItem('wabaileys_user', JSON.stringify(data.user));
      document.getElementById('userDisplayName').textContent = data.user.displayName;
      toast('success', 'Nama tampilan diperbarui');
      hideSettings();
    } else {
      toast('error', data.error || 'Gagal menyimpan');
    }
  } catch(e) {
    toast('error', e.message);
  }
}

// === CONFIRM MODAL ===
var confirmCallback = null;
var CONFIRM_ICONS = {
  danger: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>'
};
function showConfirmModal(msg, cb, title, iconType, confirmText) {
  document.getElementById('confirmModalMsg').textContent = msg;
  document.getElementById('confirmModalTitle').textContent = title || 'Konfirmasi';
  document.getElementById('confirmModalBtn').textContent = confirmText || 'Hapus';
  var iconSvg = document.getElementById('confirmModalSvg');
  iconSvg.innerHTML = CONFIRM_ICONS[iconType] || CONFIRM_ICONS.danger;
  var iconEl = document.getElementById('confirmModalIcon');
  if (iconType === 'logout') {
    iconEl.style.background = 'var(--warn-dim)';
    iconEl.style.color = 'var(--warn)';
  } else {
    iconEl.style.background = 'var(--danger-dim)';
    iconEl.style.color = 'var(--danger)';
  }
  document.getElementById('confirmModalExtra').style.display = 'none';
  confirmCallback = cb;
  document.getElementById('confirmModal').classList.add('open');
}
function showConfirmDeleteSession(phone, cb) {
  var extra = document.getElementById('confirmModalExtra');
  extra.innerHTML = '<span style="font-family:\'JetBrains Mono\',monospace;font-size:0.95rem;font-weight:600;color:var(--text-primary)">' + escapeHtml(phone) + '</span>';
  extra.style.display = '';
  document.getElementById('confirmModalMsg').textContent = 'Session ini akan dihapus permanent. Semua data pairing tidak bisa dikembalikan.';
  document.getElementById('confirmModalTitle').textContent = 'Hapus Session';
  document.getElementById('confirmModalBtn').textContent = 'Hapus';
  document.getElementById('confirmModalSvg').innerHTML = CONFIRM_ICONS.trash;
  var iconEl = document.getElementById('confirmModalIcon');
  iconEl.style.background = 'var(--danger-dim)';
  iconEl.style.color = 'var(--danger)';
  confirmCallback = cb;
  document.getElementById('confirmModal').classList.add('open');
}
function hideConfirmModal() {
  document.getElementById('confirmModal').classList.remove('open');
  confirmCallback = null;
}
function confirmAction() {
  var cb = confirmCallback;
  hideConfirmModal();
  if (cb) cb();
}

// === SSE LOG STREAM ===
var logBox = document.getElementById('logBox');
var evtSource = apiEventSource('/api/logs');
evtSource.onmessage = function(e) {
  var entry = JSON.parse(e.data);
  var div = document.createElement('div');
  div.className = 'log-entry';
  var time = new Date(entry.time).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  div.innerHTML = '<span class="log-time">' + time + '</span>' +
    '<span class="log-level ' + entry.level + '">' + entry.level.toUpperCase() + '</span>' +
    '<span class="log-msg">' + escapeHtml(entry.msg) + '</span>';
  logBox.appendChild(div);
  logBox.scrollTop = logBox.scrollHeight;
};

// === BERANDA ===
var allSessions = null;

function copyCode(btn) {
  var text = btn.parentNode.querySelector('pre').textContent;
  var done = function() { btn.textContent = 'Tersalin'; setTimeout(function() { btn.textContent = 'Salin'; }, 1500); };
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(done);
  // Dashboard sering dibuka lewat http://IP, di mana Clipboard API tidak tersedia
  var area = document.createElement('textarea');
  area.value = text;
  document.body.appendChild(area);
  area.select();
  document.execCommand('copy');
  area.remove();
  done();
}

function connectedPhones() {
  return (allSessions || []).filter(function(s) { return s.connected; }).map(function(s) { return s.phone; });
}

function renderHome() {
  if (!allSessions) return;
  var online = connectedPhones();
  var down = allSessions.filter(function(s) { return s.registered && !s.connected; }).length;
  document.getElementById('gatewayStatus').classList.toggle('ok', online.length > 0);
  document.getElementById('gatewayTitle').textContent = online.length ? 'Gateway siap mengirim' : 'Gateway belum bisa mengirim';
  document.getElementById('gatewayText').textContent = online.length
    ? online.length + ' nomor terhubung' + (down ? ', ' + down + ' sedang terputus' : '')
    : (down ? down + ' nomor terputus, sedang mencoba tersambung lagi' : 'Hubungkan minimal satu nomor WhatsApp');
  document.getElementById('connText').textContent = online.length + ' nomor terhubung';
  var steps = { stepNumber: online.length > 0, stepSend: !!localStorage.getItem('wabaileys_sent'), stepWebhook: !!(webhookList && webhookList.length) };
  Object.keys(steps).forEach(function(id) { document.getElementById(id).classList.toggle('done', steps[id]); });
  document.getElementById('homeBaseUrl').textContent = location.origin;
  document.getElementById('homeSnippet').textContent =
    'curl -X POST ' + location.origin + '/api/send \\\n' +
    '  -H "X-API-Key: $API_KEY" \\\n' +
    '  -H "Content-Type: application/json" \\\n' +
    "  -d '" + JSON.stringify({ phone: online[0] || '6281111111111', to: '6281234567890', message: 'Halo' }) + "'";
}

// === REFRESH SESSIONS ===
var lastSessionsJson = '';
function refreshSessions() {
  apiFetch('/api/sessions')
    .then(function(r) {
      // Token hilang setelah server restart: minta login ulang, jangan diam-diam gagal
      if (r.status === 401) { localStorage.removeItem('wabaileys_token'); location.href = '/login'; }
      return r.json();
    })
    .then(function(data) {
      if (!data.sessions) return;
      var json = JSON.stringify(data.sessions);
      if (json === lastSessionsJson) return; // jangan ganggu dropdown yang sedang dibuka
      lastSessionsJson = json;
      allSessions = data.sessions;
      var tbody = document.getElementById('sessionsBody');
      if (allSessions.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4"><div class="empty-state"><p>Belum ada nomor. Klik Hubungkan nomor untuk mulai.</p></div></td></tr>';
      } else {
        tbody.innerHTML = allSessions.map(function(s) {
          var cls = s.connected ? 'connected' : (s.registered ? 'disconnected' : 'waiting');
          var text = s.connected ? 'Terhubung' : (s.registered ? 'Terputus, menyambung ulang' : 'Menunggu pairing');
          var pair = s.pairing && s.pairing.code
            ? '<span class="pair-code-cell">' + escapeHtml(s.pairing.code) + '<span class="pair-code-exp">sampai ' + new Date(s.pairing.expiresAt).toLocaleTimeString('id-ID') + '</span></span>'
            : '-';
          return '<tr><td><span class="phone-cell">' + escapeHtml(s.phone) + '</span></td>' +
            '<td><span class="status-badge ' + cls + '"><span class="status-dot"></span>' + text + '</span></td>' +
            '<td>' + pair + '</td>' +
            '<td style="text-align:right"><button class="btn btn-danger btn-sm" data-phone="' + escapeHtml(s.phone) + '" onclick="removeSession(this.dataset.phone)">Hapus</button></td></tr>';
        }).join('');
      }

      var sel = document.getElementById('sendPhone');
      var prev = sel.value;
      var online = connectedPhones();
      sel.innerHTML = online.length
        ? online.map(function(p) { return '<option value="' + escapeHtml(p) + '">' + escapeHtml(p) + '</option>'; }).join('')
        : '<option value="">Belum ada nomor terhubung</option>';
      if (online.indexOf(prev) !== -1) sel.value = prev;
      if (sel.value !== prev) loadGroups();
      renderHome();
      if (window.ApiExplorer) window.ApiExplorer.setPhones(online);
    })
    .catch(function() {
      document.getElementById('connText').textContent = 'Server tidak merespons';
    });
}
setInterval(refreshSessions, 3000);
refreshSessions();

// === PAIRING SSE STREAM ===
var currentPairingPhone = null;
var pairingTimerInterval = null;

var pairingEvtSource = apiEventSource('/api/pairing-stream');
pairingEvtSource.onmessage = function(e) {
  try {
    var data = JSON.parse(e.data);
    var phone = data.phone;
    var code = data.code;
    var time = data.time;
    var expiresAt = data.expiresAt;
    var status = data.status;
    var qr = data.qr;
    var connected = data.connected;

    refreshSessions();

    // QR dari SSE — tampilkan di QR tab
    if (qr && phone === currentPairingPhone && document.getElementById('pairQrSection').classList.contains('visible')) {
      showQR(qr);
    }

    // Pairing code dari SSE
    if (code && phone === currentPairingPhone) {
      var currentDisplay = document.getElementById('pairCodeDisplay').textContent;
      if (currentDisplay && currentDisplay !== code) {
        document.getElementById('pairCodeWarning').classList.add('visible');
      }
      showPairingCode(phone, code, time, expiresAt);
    }

    // Connected
    if (status === 'paired' && phone === currentPairingPhone) {
      if (pairingTimerInterval) clearInterval(pairingTimerInterval);
      var timerEl = document.getElementById('pairCodeTimer');
      if (timerEl) {
        var timerTextEl = document.getElementById('pairCodeTimerText');
        timerEl.className = 'pair-code-timer timer-done';
        if (timerTextEl) timerTextEl.textContent = 'Paired!';
      }
      toast('success', 'Berhasil pair: ' + phone);
      setTimeout(function() { hidePairModal(); }, 1500);
      currentPairingPhone = null;
    }

    // Error
    if (data.error) {
      toast('error', data.error);
      if (phone === currentPairingPhone) {
        if (pairingTimerInterval) clearInterval(pairingTimerInterval);
      }
    }
  } catch(err) {
    console.error('SSE parse error', err);
  }
};

// === PAIR MODAL ===
function showPairModal() {
  document.getElementById('pairModal').classList.add('open');
  document.getElementById('pairPhone').value = '';
  document.getElementById('pairCodeDisplay').textContent = '';
  document.getElementById('pairCodeSection').classList.remove('visible');
  document.getElementById('pairQrSection').classList.add('visible');
  document.getElementById('pairCodeWarning').classList.remove('visible');
  document.getElementById('qrImage').style.display = 'none';
  document.getElementById('qrPlaceholder').style.display = '';
  document.getElementById('qrLoading').style.display = 'none';
  document.getElementById('tabQr').classList.add('active');
  document.getElementById('tabCode').classList.remove('active');
  if (pairingTimerInterval) clearInterval(pairingTimerInterval);
  currentPairingPhone = null;
  setTimeout(function() { document.getElementById('pairPhone').focus(); }, 100);
}
function hidePairModal() {
  document.getElementById('pairModal').classList.remove('open');
  if (pairingTimerInterval) clearInterval(pairingTimerInterval);
  currentPairingPhone = null;
}

// === CONTACTS MODAL ===
var allContactsList = [];

function showContactsModal() {
  if (!chatSelectedPhone) {
    return toast('error', 'Pilih session terlebih dahulu');
  }
  document.getElementById('contactsModal').classList.add('open');
  document.getElementById('contactsSearchInput').value = '';
  document.getElementById('contactsSearchInput').focus();
  loadContacts();
}

function hideContactsModal() {
  document.getElementById('contactsModal').classList.remove('open');
  allContactsList = [];
  document.getElementById('contactsSearchInput').value = '';
}

function loadContacts() {
  var list = document.getElementById('contactsModalList');
  list.innerHTML = '<div style="color:var(--text-muted);font-size:0.85rem;padding:20px;text-align:center">Memuat kontak...</div>';

  apiFetch('/api/contacts/' + chatSelectedPhone)
    .then(function(r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function(data) {
      if (!data.contacts) throw new Error('Invalid response');
      allContactsList = data.contacts;
      document.getElementById('contactsModalCount').textContent = data.total || 0;
      renderContacts(allContactsList);
    })
    .catch(function(err) {
      console.error('Load contacts error:', err);
      list.innerHTML = '<div style="color:var(--danger);font-size:0.85rem;padding:20px;text-align:center">Gagal memuat kontak: ' + escapeHtml(err.message) + '</div>';
    });
}

function renderContacts(contacts) {
  var list = document.getElementById('contactsModalList');
  if (!contacts || contacts.length === 0) {
    list.innerHTML = '<div style="color:var(--text-muted);font-size:0.85rem;padding:20px;text-align:center">Tidak ada kontak</div>';
    return;
  }

  list.innerHTML = contacts.map(function(c) {
    var initial = (c.name || c.phone).charAt(0).toUpperCase();
    var phone = c.phone;
    var displayName = c.name || phone;
    return '<div class="contact-item" data-phone="' + escapeHtml(phone) + '" data-name="' + escapeHtml(displayName) + '" onclick="selectContact(this.dataset.phone, this.dataset.name)" title="' + escapeHtml(phone) + '">' +
      '<div class="contact-avatar">' + escapeHtml(initial) + '</div>' +
      '<div class="contact-info">' +
        '<div class="contact-name">' + escapeHtml(displayName) + '</div>' +
        '<div class="contact-phone">+' + escapeHtml(phone) + '</div>' +
      '</div>' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:18px;height:18px;color:var(--text-muted)"><polyline points="9 18 15 12 9 6"/></svg>' +
    '</div>';
  }).join('');
}

function filterContacts() {
  var query = document.getElementById('contactsSearchInput').value.toLowerCase().trim();
  if (!query) {
    renderContacts(allContactsList);
    return;
  }

  var filtered = allContactsList.filter(function(c) {
    return (c.name || '').toLowerCase().includes(query) ||
           (c.phone || '').toLowerCase().includes(query) ||
           (c.pushName || '').toLowerCase().includes(query);
  });
  renderContacts(filtered);
}

function selectContact(phone, name) {
  hideContactsModal();
  // Option 1: Auto-populate new chat modal
  showNewChatModal();
  document.getElementById('newChatPhone').value = phone;
  // Option 2: Or directly start chat
  // startNewChat();
}

function selectMethod(method) {
  document.getElementById('tabQr').classList.toggle('active', method === 'qr');
  document.getElementById('tabCode').classList.toggle('active', method === 'code');
  document.getElementById('pairQrSection').classList.toggle('visible', method === 'qr');
  document.getElementById('pairCodeSection').classList.toggle('visible', method === 'code');
}

// === QR PAIRING ===
function showQR(qrDataUrl) {
  var img = document.getElementById('qrImage');
  var placeholder = document.getElementById('qrPlaceholder');
  var loading = document.getElementById('qrLoading');
  img.src = qrDataUrl;
  img.style.display = 'block';
  placeholder.style.display = 'none';
  loading.style.display = 'none';
}

function startQRPairing() {
  var phone = document.getElementById('pairPhone').value.trim();
  if (!phone) return toast('error', 'Masukkan nomor WhatsApp');
  if (!/^\+?[\d\s-]+$/.test(phone)) return toast('error', 'Nomor hanya boleh berisi angka');

  currentPairingPhone = phone;
  document.getElementById('qrImage').style.display = 'none';
  document.getElementById('qrPlaceholder').style.display = 'none';
  document.getElementById('qrLoading').style.display = '';
  document.getElementById('pairQrSection').classList.add('visible');

  apiFetch('/api/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: phone, method: 'qr' })
  })
  .then(function(r) { return r.json(); })
  .then(function(data) {
    if (data.phone) currentPairingPhone = data.phone;
    if (data.qr) {
      showQR(data.qr);
      toast('success', 'QR code siap — scan dari WhatsApp');
    } else if (data.registered) {
      toast('info', data.error || 'Nomor ini sudah terdaftar');
      if (data.connected) hidePairModal();
      refreshSessions();
    } else if (data.error) {
      toast('error', data.error);
      document.getElementById('qrLoading').style.display = 'none';
      document.getElementById('qrPlaceholder').style.display = '';
    }
  })
  .catch(function(e) {
    toast('error', e.message);
    document.getElementById('qrLoading').style.display = 'none';
    document.getElementById('qrPlaceholder').style.display = '';
  });
}

// === CODE PAIRING ===
function showPairingCode(phone, code, time, expiresAt) {
  document.getElementById('pairCodeDisplay').textContent = code;
  document.getElementById('pairCodeTime').textContent = 'Dibuat: ' + new Date(time).toLocaleTimeString('id-ID');
  document.getElementById('pairCodeExpiry').textContent = 'Berlaku hingga: ' + new Date(expiresAt).toLocaleTimeString('id-ID');

  // Timer countdown
  if (pairingTimerInterval) clearInterval(pairingTimerInterval);
  var timerEl = document.getElementById('pairCodeTimer');
  var timerTextEl = document.getElementById('pairCodeTimerText');

  function updateTimer() {
    var now = Date.now();
    var remaining = new Date(expiresAt).getTime() - now;
    if (remaining <= 0) {
      clearInterval(pairingTimerInterval);
      timerEl.className = 'pair-code-timer timer-danger';
      timerTextEl.textContent = 'Expired';
      return;
    }
    var totalSec = Math.floor(remaining / 1000);
    var min = Math.floor(totalSec / 60);
    var sec = totalSec % 60;
    timerTextEl.textContent = min + ':' + (sec < 10 ? '0' : '') + sec;
    if (totalSec > 60) {
      timerEl.className = 'pair-code-timer timer-ok';
    } else if (totalSec > 20) {
      timerEl.className = 'pair-code-timer timer-warn';
    } else {
      timerEl.className = 'pair-code-timer timer-danger';
    }
  }
  updateTimer();
  pairingTimerInterval = setInterval(updateTimer, 1000);
}

function startCodePairing() {
  var phone = document.getElementById('pairPhone').value.trim();
  if (!phone) return toast('error', 'Masukkan nomor WhatsApp');
  if (!/^\+?[\d\s-]+$/.test(phone)) return toast('error', 'Nomor hanya boleh berisi angka');

  currentPairingPhone = phone;
  document.getElementById('pairCodeDisplay').textContent = '...';
  document.getElementById('pairCodeTime').textContent = 'Dibuat: --:--:--';
  document.getElementById('pairCodeExpiry').textContent = 'Berlaku hingga: --:--:--';
  document.getElementById('pairCodeWarning').classList.remove('visible');

  var timerEl = document.getElementById('pairCodeTimer');
  var timerTextEl = document.getElementById('pairCodeTimerText');
  timerEl.className = 'pair-code-timer timer-ok';
  timerTextEl.textContent = '...';

  apiFetch('/api/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: phone, method: 'code' })
  })
  .then(function(r) { return r.json(); })
  .then(function(data) {
    if (data.phone) currentPairingPhone = phone = data.phone;
    if (data.code) {
      showPairingCode(phone, data.code, data.time, data.expiresAt);
      toast('success', 'Pairing code: ' + data.code);
    } else if (data.registered) {
      toast('info', data.error || 'Nomor ini sudah terdaftar');
      if (data.connected) hidePairModal();
      refreshSessions();
    } else if (data.error) {
      toast('error', data.error);
      document.getElementById('pairCodeDisplay').textContent = '';
      timerTextEl.textContent = '...';
    }
  })
  .catch(function(e) {
    toast('error', e.message);
    document.getElementById('pairCodeDisplay').textContent = '';
    timerTextEl.textContent = '...';
  });
}

// === KIRIM PESAN ===
var sendTarget = 'personal';
var sendType = 'text';
var MAX_FILE_BYTES = 11 * 1024 * 1024; // base64 +33% harus muat di batas body 16 MB

function setSegment(id, value) {
  document.querySelectorAll('#' + id + ' button').forEach(function(b) {
    b.classList.toggle('active', b.dataset.value === value);
  });
}
function setSendTarget(value) {
  sendTarget = value;
  setSegment('sendTarget', value);
  document.getElementById('sendToGroup').hidden = value !== 'personal';
  document.getElementById('sendGroupGroup').hidden = value !== 'group';
  loadGroups();
}
function setSendType(value) {
  sendType = value;
  setSegment('sendType', value);
  document.getElementById('sendMediaGroup').hidden = value === 'text';
  document.getElementById('sendFile').accept = value === 'image' ? 'image/*' : '';
  document.getElementById('sendFile').value = '';
  document.getElementById('sendMsgLabel').textContent = value === 'text' ? 'Isi pesan' : 'Keterangan (opsional)';
}

function loadGroups() {
  var phone = document.getElementById('sendPhone').value;
  var sel = document.getElementById('sendGroup');
  if (sendTarget !== 'group') return;
  if (!phone) { sel.innerHTML = '<option value="">Belum ada nomor terhubung</option>'; return; }
  sel.innerHTML = '<option value="">Memuat grup</option>';
  apiFetch('/api/groups/' + encodeURIComponent(phone))
    .then(function(r) { return r.json(); })
    .then(function(data) {
      if (data.error) throw new Error(data.error);
      sel.innerHTML = data.groups.length
        ? data.groups.map(function(g) {
            return '<option value="' + escapeHtml(g.groupJid) + '">' + escapeHtml(g.name) + ' (' + g.participants + ' anggota)</option>';
          }).join('')
        : '<option value="">Nomor ini belum masuk grup mana pun</option>';
    })
    .catch(function(e) { sel.innerHTML = '<option value="">Gagal memuat grup: ' + escapeHtml(e.message) + '</option>'; });
}

function readAsDataUrl(file) {
  return new Promise(function(resolve, reject) {
    var reader = new FileReader();
    reader.onload = function() { resolve(reader.result); };
    reader.onerror = function() { reject(new Error('File tidak bisa dibaca')); };
    reader.readAsDataURL(file);
  });
}

async function sendMessage() {
  var isGroup = sendTarget === 'group';
  var phone = document.getElementById('sendPhone').value;
  var target = document.getElementById(isGroup ? 'sendGroup' : 'sendTo').value.trim();
  var msg = document.getElementById('sendMsg').value.trim();
  var mediaUrl = document.getElementById('sendMediaUrl').value.trim();
  var file = document.getElementById('sendFile').files[0];
  var btn = document.getElementById('sendBtn');

  if (!phone) return toast('error', 'Hubungkan nomor WhatsApp lebih dulu');
  if (!target) return toast('error', isGroup ? 'Pilih grup tujuan' : 'Isi nomor tujuan');
  if (sendType === 'text' && !msg) return toast('error', 'Isi pesan masih kosong');
  if (sendType !== 'text' && !file && !mediaUrl) return toast('error', 'Pilih file atau isi URL file');
  if (sendType !== 'text' && file && file.size > MAX_FILE_BYTES) return toast('error', 'File lebih dari 11 MB. Kirim lewat URL.');

  var body = { phone: phone, type: sendType, message: msg };
  body[isGroup ? 'groupJid' : 'to'] = target;
  btn.disabled = true;
  btn.textContent = 'Mengirim';
  try {
    if (sendType !== 'text') {
      body[sendType] = file ? await readAsDataUrl(file) : mediaUrl;
      if (file) { body.fileName = file.name; body.mimetype = file.type || undefined; }
    }
    var r = await apiFetch(isGroup ? '/api/send-group' : '/api/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    var data = await r.json();
    if (!r.ok) throw new Error(data.error || 'Gagal mengirim pesan');
    toast(data.status === 'pending' ? 'info' : 'success', data.status === 'pending' ? 'Pesan dikirim, menunggu konfirmasi WhatsApp' : 'Pesan terkirim');
    document.getElementById('sendMsg').value = '';
    document.getElementById('sendMediaUrl').value = '';
    document.getElementById('sendFile').value = '';
    localStorage.setItem('wabaileys_sent', '1');
    renderHome();
  } catch(e) {
    toast('error', e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Kirim pesan';
  }
}

// === REMOVE SESSION ===
function removeSession(phone) {
  showConfirmDeleteSession(phone, function() {
    apiFetch('/api/sessions/' + phone, { method: 'DELETE' })
      .then(function(r) { return r.json(); })
      .then(function(data) {
        if (data.error) {
          toast('error', data.error);
        } else {
          toast('success', 'Session ' + phone + ' dihapus');
          refreshSessions();
        }
      })
      .catch(function(e) { toast('error', e.message); });
  });
}

// === TAB SWITCHING ===
var currentTab = 'beranda';
function switchTab(tab) {
  currentTab = tab;
  if (location.hash.slice(1) !== tab) history.replaceState(null, '', '#' + tab);
  document.querySelectorAll('.nav-tab').forEach(function(t) {
    var active = t.getAttribute('data-tab') === tab;
    t.classList.toggle('active', active);
    if (active) document.title = t.querySelector('span').textContent + ' · waBaileys';
  });
  document.querySelectorAll('.tab-content').forEach(function(t) {
    t.classList.toggle('active', t.id === 'tab' + tab.charAt(0).toUpperCase() + tab.slice(1));
  });

  // Cleanup SSE ketika meninggalkan chat tab
  if (tab !== 'chat' && chatEvtSource) {
    closeChatEventSource();
  }

  if (tab === 'webhook') {
    loadWebhooks().then(loadDeliveries);
  }
  if (tab === 'chat') {
    loadChatSessions();
  }
  if (tab === 'kirim') loadGroups();
}

// === DARK MODE ===
function toggleTheme() {
  var html = document.documentElement;
  var isDark = html.getAttribute('data-theme') === 'dark';
  if (isDark) {
    html.removeAttribute('data-theme');
    localStorage.setItem('wabaileys_theme', 'light');
  } else {
    html.setAttribute('data-theme', 'dark');
    localStorage.setItem('wabaileys_theme', 'dark');
  }
  updateThemeIcon();
}
function updateThemeIcon() {
  var isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  var icon = document.getElementById('themeIcon');
  if (isDark) {
    icon.innerHTML = '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>';
  } else {
    icon.innerHTML = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
  }
}
// Load saved theme
(function() {
  var saved = localStorage.getItem('wabaileys_theme');
  if (saved === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
    updateThemeIcon();
  }
})();

// === WEBHOOK ===
var webhookList = null;
var webhookEvents = [];
var editingWebhook = null;

// Jawaban non-JSON berarti server masih menjalankan versi sebelum API webhook ini ada
async function webhookApi(path, method, body) {
  var r = await apiFetch('/api/webhooks' + path, {
    method: method || 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  });
  var data = await r.json().catch(function() { throw new Error('Server belum memuat versi terbaru. Restart server lalu muat ulang halaman ini.'); });
  if (!r.ok) throw new Error(data.error || 'HTTP ' + r.status);
  return data;
}
function webhookAction(promise) {
  return promise.catch(function(e) { toast('error', e.message); });
}

async function loadWebhooks() {
  var body = document.getElementById('webhookBody');
  try {
    webhookList = (await webhookApi('')).webhooks;
  } catch (e) {
    body.innerHTML = '<tr><td colspan="4"><div class="empty-state"><p>' + escapeHtml(e.message) + '</p></div></td></tr>';
    return;
  }
  document.getElementById('webhookBadge').style.display = webhookList.length ? 'none' : '';
  renderHome();
  body.innerHTML = webhookList.length ? webhookList.map(function(w) {
    var id = 'data-id="' + escapeHtml(w.id) + '"';
    var button = function(fn, label, cls) { return '<button class="btn ' + (cls || 'btn-ghost') + ' btn-sm" ' + id + ' onclick="' + fn + '(this.dataset.id)">' + label + '</button>'; };
    return '<tr><td><div class="wh-url">' + escapeHtml(w.url) + '</div>' + (w.description ? '<div class="wh-note">' + escapeHtml(w.description) + '</div>' : '') +
      (w.signed ? '' : '<div class="wh-note" style="color:var(--warn)">Tanpa tanda tangan: isi WEBHOOK_SECRET</div>') + '</td>' +
      '<td>' + (w.events[0] === '*' ? 'Semua' : w.events.map(escapeHtml).join('<br>')) + '</td>' +
      '<td><span class="status-badge ' + (w.active ? 'connected' : 'disconnected') + '"><span class="status-dot"></span>' + (w.active ? 'Aktif' : 'Nonaktif') + '</span>' +
      (w.disabledReason ? '<div class="wh-note">' + escapeHtml(w.disabledReason) + '</div>' : '') + '</td>' +
      '<td><div class="wh-actions">' + (w.active ? button('testWebhook', 'Kirim uji') : '') +
      (w.editable ? button('toggleWebhook', w.active ? 'Nonaktifkan' : 'Aktifkan') + button('showWebhookModal', 'Ubah') + button('rotateWebhookSecret', 'Ganti secret') + button('deleteWebhook', 'Hapus', 'btn-danger') : '') +
      '</div></td></tr>';
  }).join('') : '<tr><td colspan="4"><div class="empty-state"><p>Belum ada webhook. Tambahkan URL aplikasi yang akan menerima pesan masuk.</p></div></td></tr>';
}

async function loadDeliveries() {
  var body = document.getElementById('deliveryBody');
  var status = document.getElementById('deliveryStatus').value;
  try {
    var list = (await webhookApi('/deliveries?limit=50' + (status ? '&status=' + status : ''))).deliveries;
    var labels = { success: ['connected', 'Berhasil'], pending: ['waiting', 'Menunggu'], failed: ['disconnected', 'Gagal'] };
    body.innerHTML = list.length ? list.map(function(d) {
      var label = labels[d.status];
      var target = (webhookList || []).find(function(w) { return w.id === d.webhookId; });
      var note = d.error ? d.error + (d.nextAttemptAt ? ', diulang ' + new Date(d.nextAttemptAt).toLocaleTimeString('id-ID') : '') : (d.statusCode ? 'HTTP ' + d.statusCode + ' dalam ' + d.durationMs + ' ms' : '');
      return '<tr><td style="white-space:nowrap">' + new Date(d.createdAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + '</td>' +
        '<td><code>' + escapeHtml(d.type) + '</code><div class="wh-note">' + escapeHtml(target ? target.url : 'Webhook sudah dihapus') + '</div></td>' +
        '<td><span class="status-badge ' + label[0] + '"><span class="status-dot"></span>' + label[1] + '</span><div class="wh-note">' + escapeHtml(note) + '</div></td>' +
        '<td>' + d.attempts + '</td>' +
        '<td><div class="wh-actions"><button class="btn btn-ghost btn-sm" data-id="' + escapeHtml(d.id) + '" onclick="showDelivery(this.dataset.id)">Lihat isi</button>' +
        (target && target.active ? '<button class="btn btn-ghost btn-sm" data-id="' + escapeHtml(d.id) + '" onclick="retryDelivery(this.dataset.id)">Kirim ulang</button>' : '') + '</div></td></tr>';
    }).join('') : '<tr><td colspan="5"><div class="empty-state"><p>Belum ada pengiriman</p></div></td></tr>';
  } catch (e) {
    body.innerHTML = '<tr><td colspan="5"><div class="empty-state"><p>' + escapeHtml(e.message) + '</p></div></td></tr>';
  }
}

function showDetail(title, text, code) {
  document.getElementById('detailTitle').textContent = title;
  document.getElementById('detailText').textContent = text;
  document.getElementById('detailCode').textContent = code;
  document.getElementById('detailModal').classList.add('open');
}
function hideDetailModal() {
  document.getElementById('detailModal').classList.remove('open');
  document.getElementById('detailCode').textContent = '';
}
function showSecret(secret) {
  showDetail('Simpan secret ini sekarang', 'Dipakai aplikasi untuk memverifikasi tanda tangan. Secret tidak akan ditampilkan lagi; bila hilang, buat yang baru lewat Ganti secret.', secret);
}

function showWebhookModal(id) {
  return webhookAction((async function() {
    if (!webhookEvents.length) webhookEvents = (await webhookApi('/events')).events;
    editingWebhook = (webhookList || []).find(function(w) { return w.id === id; }) || null;
    var chosen = editingWebhook ? editingWebhook.events : ['*'];
    document.getElementById('webhookModalTitle').textContent = editingWebhook ? 'Ubah webhook' : 'Tambah webhook';
    document.getElementById('whUrl').value = editingWebhook ? editingWebhook.url : '';
    document.getElementById('whDesc').value = editingWebhook ? editingWebhook.description : '';
    document.getElementById('whEvents').innerHTML = webhookEvents.map(function(e) {
      var checked = chosen[0] === '*' || chosen.indexOf(e.type) !== -1;
      return '<label class="wh-event"><input type="checkbox" value="' + escapeHtml(e.type) + '"' + (checked ? ' checked' : '') + '><span><code>' + escapeHtml(e.type) + '</code><small>' + escapeHtml(e.description) + '</small></span></label>';
    }).join('');
    document.getElementById('webhookModal').classList.add('open');
    document.getElementById('whUrl').focus();
  })());
}
function hideWebhookModal() { document.getElementById('webhookModal').classList.remove('open'); }

async function saveWebhook() {
  var boxes = Array.from(document.querySelectorAll('#whEvents input'));
  var events = boxes.filter(function(b) { return b.checked; }).map(function(b) { return b.value; });
  if (!events.length) return toast('error', 'Pilih minimal satu event');
  if (events.length === boxes.length) events = ['*'];
  var btn = document.getElementById('whSave');
  btn.disabled = true;
  try {
    var data = await webhookApi(editingWebhook ? '/' + editingWebhook.id : '', editingWebhook ? 'PATCH' : 'POST', {
      url: document.getElementById('whUrl').value.trim(), description: document.getElementById('whDesc').value.trim(), events: events
    });
    hideWebhookModal();
    if (data.secret) showSecret(data.secret); else toast('success', 'Webhook disimpan');
    loadWebhooks();
  } catch (e) {
    toast('error', e.message);
  } finally {
    btn.disabled = false;
  }
}

function reportDelivery(data) {
  var d = data.delivery;
  if (data.success) toast('success', 'Diterima (HTTP ' + d.statusCode + ' dalam ' + d.durationMs + ' ms)');
  else toast('error', 'Gagal: ' + d.error);
  return loadWebhooks().then(loadDeliveries);
}
function testWebhook(id) { return webhookAction(webhookApi('/' + id + '/test', 'POST').then(reportDelivery)); }
function retryDelivery(id) { return webhookAction(webhookApi('/deliveries/' + id + '/retry', 'POST').then(reportDelivery)); }
function toggleWebhook(id) {
  var w = webhookList.find(function(x) { return x.id === id; });
  return webhookAction(webhookApi('/' + id, 'PATCH', { active: !w.active }).then(loadWebhooks).then(loadDeliveries));
}
function rotateWebhookSecret(id) {
  showConfirmModal('Secret lama langsung tidak berlaku. Aplikasi akan menolak kiriman sampai secret barunya dipasang.', function() {
    webhookAction(webhookApi('/' + id + '/rotate-secret', 'POST').then(function(data) { showSecret(data.secret); }));
  }, 'Ganti secret', 'warn', 'Ganti secret');
}
function deleteWebhook(id) {
  showConfirmModal('Webhook dihapus dan pengiriman yang masih menunggu dibatalkan.', function() {
    webhookAction(webhookApi('/' + id, 'DELETE').then(function() { toast('success', 'Webhook dihapus'); return loadWebhooks().then(loadDeliveries); }));
  }, 'Hapus webhook', 'trash', 'Hapus');
}
function showDelivery(id) {
  return webhookAction(webhookApi('/deliveries/' + id).then(function(data) {
    var d = data.delivery;
    showDetail(d.type, 'Jawaban penerima: ' + (d.statusCode ? 'HTTP ' + d.statusCode + (d.response ? ', "' + d.response + '"' : '') : d.error || 'belum ada'), JSON.stringify(d.payload, null, 2));
  }));
}

// Samakan dengan docs/10-integrasi.md
var VERIFY_SNIPPETS = {
  php: `<?php
$body = file_get_contents('php://input');
$id = $_SERVER['HTTP_WEBHOOK_ID'] ?? '';
$waktu = $_SERVER['HTTP_WEBHOOK_TIMESTAMP'] ?? '';
$kunci = base64_decode(substr(getenv('WEBHOOK_SECRET'), strlen('whsec_')));
$tanda = 'v1,' . base64_encode(hash_hmac('sha256', "$id.$waktu.$body", $kunci, true));

if (abs(time() - (int) $waktu) > 300 || !hash_equals($tanda, $_SERVER['HTTP_WEBHOOK_SIGNATURE'] ?? '')) {
    http_response_code(401);
    exit;
}
$event = json_decode($body, true); // id, type, timestamp, data`,
  node: `const crypto = require('crypto');

// rawBody: body mentah (Buffer atau string), jangan hasil JSON.parse
function verifikasi(headers, rawBody) {
  const id = headers['webhook-id'];
  const waktu = headers['webhook-timestamp'];
  const kunci = Buffer.from(process.env.WEBHOOK_SECRET.slice('whsec_'.length), 'base64');
  const tanda = Buffer.from('v1,' + crypto.createHmac('sha256', kunci).update(\`\${id}.\${waktu}.\${rawBody}\`).digest('base64'));
  const diterima = Buffer.from(headers['webhook-signature'] || '');
  const baru = Math.abs(Date.now() / 1000 - Number(waktu)) <= 300;
  return baru && diterima.length === tanda.length && crypto.timingSafeEqual(diterima, tanda);
}`,
  python: `import base64, hashlib, hmac, os, time

# raw_body: bytes body mentah, jangan hasil json.loads
def verifikasi(headers, raw_body: bytes) -> bool:
    id_, waktu = headers.get("webhook-id", ""), headers.get("webhook-timestamp", "0")
    kunci = base64.b64decode(os.environ["WEBHOOK_SECRET"].removeprefix("whsec_"))
    tanda = hmac.new(kunci, f"{id_}.{waktu}.".encode() + raw_body, hashlib.sha256).digest()
    cocok = hmac.compare_digest("v1," + base64.b64encode(tanda).decode(), headers.get("webhook-signature", ""))
    return cocok and abs(time.time() - int(waktu)) <= 300`
};
function setVerifyLang(lang) {
  setSegment('verifyLangs', lang);
  document.getElementById('verifySnippet').textContent = VERIFY_SNIPPETS[lang];
}
setVerifyLang('php');

// === WEB CHAT ===
var chatSelectedPhone = null;
var chatSelectedJid = null;
var chatEvtSource = null;
var chatAllConversations = [];
var chatUnreadCount = {};
var chatLoadingConversations = false;
var chatPendingMessages = {}; // untuk tracking message yang incoming

function closeChatEventSource() {
  if (chatEvtSource) {
    try { chatEvtSource.close(); } catch(e) {}
    chatEvtSource = null;
  }
}

function loadChatSessions() {
  apiFetch('/api/sessions')
    .then(function(r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function(data) {
      if (!data || !Array.isArray(data.sessions)) {
        throw new Error('Invalid session data');
      }
      var sessions = data.sessions || [];
      var sel = document.getElementById('chatSession');
      var connected = sessions.filter(function(s) { return s.connected; });
      var prev = sel.value;

      if (connected.length === 0) {
        sel.innerHTML = '<option value="">-- tidak ada session terhubung --</option>';
        // Auto-reset saat tidak ada session
        chatSelectedPhone = null;
        chatSelectedJid = null;
        document.getElementById('chatMainHeader').innerHTML = '<span style="color:var(--text-muted)">Tidak ada session terhubung</span>';
        document.getElementById('chatInputArea').style.display = 'none';
        document.getElementById('chatConvList').innerHTML = '<div class="chat-empty-state" style="padding:24px"><p style="font-size:0.78rem">Tidak ada session terhubung. Pair akun WhatsApp terlebih dahulu.</p></div>';
      } else {
        sel.innerHTML = connected.map(function(s) {
          return '<option value="' + escapeHtml(s.phone) + '">' + escapeHtml(s.phone) + '</option>';
        }).join('');

        // Retain previous selection jika masih ada
        if (prev && sel.querySelector('option[value="' + prev + '"]')) {
          sel.value = prev;
        } else if (connected.length > 0) {
          // Default pilih yang pertama (atau tetap prev jika empty)
          sel.value = connected[0].phone;
          prev = sel.value;
        }

        // Trigger loadConversations untuk session yang dipilih
        if (prev) {
          loadConversations();
        } else {
          console.warn('No session selected after load');
        }
      }
    })
    .catch(function(err) {
      console.error('Gagal memuat nomor:', err);
      document.getElementById('chatSession').innerHTML = '<option value="">-- error loading sessions --</option>';
      document.getElementById('chatConvList').innerHTML = '<div class="chat-empty-state" style="padding:24px">' +
        '<p style="font-size:0.78rem;color:var(--danger)">Gagal: ' + escapeHtml(err.message) + '</p>' +
        '<button class="btn btn-sm btn-primary" onclick="loadChatSessions()" style="margin-top:12px">Coba Lagi</button>' +
      '</div>';
    });
}

function loadConversations() {
  var phone = document.getElementById('chatSession').value;

  // Cegah multiple concurrent loads
  if (chatLoadingConversations) return;

  chatSelectedPhone = phone;
  chatSelectedJid = null;
  document.getElementById('chatMainHeader').innerHTML = '<span style="color:var(--text-muted)">Pilih percakapan dari sidebar</span>';
  document.getElementById('chatInputArea').style.display = 'none';
  document.getElementById('chatMessages').innerHTML = '<div class="chat-empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><p>Pilih percakapan</p></div>';

  if (!phone) {
    document.getElementById('chatConvList').innerHTML = '<div class="chat-empty-state" style="padding:24px"><p style="font-size:0.78rem">Pilih session bot untuk melihat percakapan</p></div>';
    closeChatEventSource();
    chatUnreadCount = {};
    return;
  }

  // Close old SSE connection first
  closeChatEventSource();
  chatPendingMessages = {};

  // Start SSE for real-time AFTER fetching data
  chatEvtSource = apiEventSource('/api/chat/stream');
  chatEvtSource.onerror = function() {
    closeChatEventSource();
  };
  chatEvtSource.onmessage = function(e) {
    try {
      var data = JSON.parse(e.data);
      // Only process messages from current selected phone
      if (data.phone === chatSelectedPhone) {
        // Update status pengiriman (ack) — bukan pesan baru
        if (data.kind === 'status') {
          if (data.jid === chatSelectedJid) {
            chatUpdateStatus(data.id, data.ack);
          }
          return;
        }

        // Track incoming message untuk avoid duplikasi
        var msgKey = data.jid + '|' + data.id;
        if (chatPendingMessages[msgKey]) return; // Skip duplicate
        chatPendingMessages[msgKey] = true;

        if (data.jid === chatSelectedJid) {
          // Message ke current conversation
          chatAppendMessage(data);
        } else {
          // Message ke conversation lain — update unread
          if (!chatUnreadCount[data.jid]) chatUnreadCount[data.jid] = 0;
          chatUnreadCount[data.jid]++;
          renderConversations();
        }
      }
    } catch(err) {
      console.error('Chat SSE error:', err);
    }
  };

  // Fetch conversations
  chatLoadingConversations = true;
  apiFetch('/api/chat/conversations/' + encodeURIComponent(phone))
    .then(function(r) {
      if (!r.ok) {
        throw new Error('HTTP ' + r.status + ' - ' + (r.statusText || 'Unknown error'));
      }
      return r.json();
    })
    .then(function(data) {
      if (!data.conversations) {
        throw new Error('Invalid response format');
      }
      chatAllConversations = data.conversations || [];
      renderConversations();
    })
    .catch(function(err) {
      console.error('Gagal memuat percakapan:', err);
      var errMsg = err.message || 'Unknown error';
      var retryBtn = '<button class="btn btn-sm btn-primary" onclick="loadConversations()" style="margin-top:12px">Coba Lagi</button>';
      document.getElementById('chatConvList').innerHTML = '<div class="chat-empty-state" style="padding:24px">' +
        '<p style="font-size:0.78rem;color:var(--danger)">Gagal memuat percakapan</p>' +
        '<p style="font-size:0.7rem;color:var(--text-muted);margin-top:8px">' + escapeHtml(errMsg) + '</p>' +
        retryBtn +
      '</div>';
    })
    .finally(function() {
      chatLoadingConversations = false;
    });
}

// Refresh daftar percakapan TANPA mereset percakapan yang sedang dibuka.
// loadConversations() sengaja mereset chatSelectedJid + isi #chatMessages (dipakai
// saat ganti session), jadi tidak boleh dipanggil setelah kirim pesan.
function refreshConversationList() {
  if (!chatSelectedPhone) return;
  apiFetch('/api/chat/conversations/' + encodeURIComponent(chatSelectedPhone))
    .then(function(r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function(data) {
      chatAllConversations = data.conversations || [];
      renderConversations();
    })
    .catch(function() { /* diamkan: hanya refresh sidebar */ });
}

function renderConversations() {
  var list = document.getElementById('chatConvList');
  if (chatAllConversations.length === 0) {
    list.innerHTML = '<div class="chat-empty-state" style="padding:24px"><p style="font-size:0.78rem">Belum ada percakapan. Mulai chat baru untuk memulai.</p></div>';
    return;
  }
  // Filter by search
  var searchQuery = (document.getElementById('chatSearch').value || '').toLowerCase();
  var filtered = chatAllConversations;
  if (searchQuery) {
    filtered = chatAllConversations.filter(function(c) {
      var jidLower = c.jid ? c.jid.toLowerCase() : '';
      var nameLower = c.pushName ? c.pushName.toLowerCase() : '';
      return jidLower.indexOf(searchQuery) !== -1 || nameLower.indexOf(searchQuery) !== -1;
    });
  }

  if (filtered.length === 0) {
    list.innerHTML = '<div class="chat-empty-state" style="padding:24px"><p style="font-size:0.78rem">Tidak ada percakapan yang cocok</p></div>';
    return;
  }

  list.innerHTML = filtered.map(function(c) {
    var jid = c.jid;
    var phone = jid.split('@')[0];
    var isGroup = jid.includes('@g.us');

    // Nama tampilan, atau nomor bila tidak ada
    var displayName = c.pushName && c.pushName.trim() ? c.pushName : phone;
    var contactLabel = displayName;

    // Penanda status: nomor yang tampil di sini selalu terhubung (disaring di dropdown)
    var sessionStatus = '';
    if (!isGroup && chatSelectedPhone) {
      // Session selected from dropdown means it's connected
      sessionStatus = ' <span style="color:var(--accent);font-size:0.65rem;font-weight:500">●</span>';
    }

    // Format preview message
    var preview = c.lastMsg ? (c.lastMsg.fromMe ? 'Anda: ' : '') + (c.lastMsg.text || '(media)') : '';
    var time = c.lastMsg && c.lastMsg.timestamp ? new Date(c.lastMsg.timestamp * 1000).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '';

    // Avatar: show 2 last digits of phone or # for group
    var avatar = isGroup ? '#' : (phone.slice(-2) || '?');

    // Unread badge
    var unread = chatUnreadCount[jid] || 0;
    var unreadHtml = unread > 0 ? '<span class="status-badge" style="background:var(--accent);color:#fff;padding:1px 6px;font-size:0.6rem;border-radius:999px;margin-left:auto;flex-shrink:0">' + (unread > 99 ? '99+' : unread) + '</span>' : '';

    // Phone number subtitle (like WhatsApp shows number below name)
    var phoneSubtitle = (c.pushName && c.pushName.trim()) ? '<div style="font-size:0.7rem;color:var(--text-muted);margin-top:2px">' + escapeHtml(phone) + '</div>' : '';

    return '<div class="chat-conv-item' + (jid === chatSelectedJid ? ' active' : '') + '" data-jid="' + escapeHtml(jid) + '" onclick="selectConversation(this.dataset.jid)" title="' + escapeHtml(jid) + '">' +
      '<div class="chat-conv-avatar">' + escapeHtml(avatar) + '</div>' +
      '<div class="chat-conv-info">' +
      '<div class="chat-conv-jid" style="display:flex;align-items:center;gap:4px">' +
        escapeHtml(contactLabel) +
        sessionStatus +
        unreadHtml +
      '</div>' +
      phoneSubtitle +
      '<div class="chat-conv-preview">' + escapeHtml(preview.slice(0, 60)) + '</div>' +
      '</div>' +
      '<div class="chat-conv-time" style="display:flex;flex-direction:column;align-items:flex-end;gap:4px">' +
      '<span>' + time + '</span>' +
      '<button class="btn btn-ghost" data-jid="' + escapeHtml(jid) + '" onclick="event.stopPropagation();deleteConversation(this.dataset.jid)" style="padding:2px 6px;font-size:0.6rem;color:var(--text-muted)" title="Hapus percakapan">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:12px;height:12px"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>' +
      '</button>' +
      '</div>' +
      '</div>';
  }).join('');
}

function filterConversations() {
  renderConversations();
}

function deleteConversation(jid) {
  var phone = chatSelectedPhone || document.getElementById('chatSession').value;
  if (!phone) return;
  showConfirmModal('Hapus semua pesan dalam percakapan ini?', function() {
    apiFetch('/api/chat/conversations/' + encodeURIComponent(phone) + '/' + encodeURIComponent(jid), { method: 'DELETE' })
      .then(function(r) { return r.json(); })
      .then(function(data) {
        if (data.success) {
          toast('success', 'Percakapan dihapus (' + data.removed + ' pesan)');
          delete chatUnreadCount[jid];
          if (chatSelectedJid === jid) {
            chatSelectedJid = null;
            document.getElementById('chatMainHeader').innerHTML = '<span style="color:var(--text-muted)">Pilih percakapan dari sidebar</span>';
            document.getElementById('chatInputArea').style.display = 'none';
            document.getElementById('chatMessages').innerHTML = '<div class="chat-empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><p>Pilih percakapan</p></div>';
          }
          loadConversations();
        } else {
          toast('error', data.error || 'Gagal menghapus percakapan');
        }
      })
      .catch(function(e) { toast('error', 'Error: ' + e.message); });
  }, 'Hapus Percakapan', 'trash', 'Hapus');
}

// === NEW CHAT MODAL ===
function showNewChatModal() {
  var phone = document.getElementById('chatSession').value;
  if (!phone) {
    toast('error', 'Pilih session bot terlebih dahulu');
    return;
  }
  // Set selected phone untuk consistency
  chatSelectedPhone = phone;

  document.getElementById('newChatModal').classList.add('open');
  document.getElementById('newChatPhone').value = '';
  document.getElementById('newChatResult').style.display = 'none';
  setTimeout(function() { document.getElementById('newChatPhone').focus(); }, 100);
}
function hideNewChatModal() {
  document.getElementById('newChatModal').classList.remove('open');
}
function startNewChat() {
  var phone = document.getElementById('chatSession').value;
  var input = document.getElementById('newChatPhone');
  var to = input.value.trim();

  if (!phone) return toast('error', 'Session tidak dipilih');
  if (!to) return toast('error', 'Masukkan nomor tujuan');
  if (!/^\+?[\d\s-]{8,20}$/.test(to)) return toast('error', 'Isi nomor yang benar, contoh 6281234567890');

  // Update global state
  chatSelectedPhone = phone;

  var btn = document.getElementById('newChatBtn');
  btn.disabled = true;
  var origHtml = btn.innerHTML;
  btn.innerHTML = '<div class="spinner" style="width:14px;height:14px;border:2px solid rgba(255,255,255,0.3);border-top-color:#ffffff;border-radius:50%;animation:spin 0.7s linear infinite;margin:0"></div> Validasi...';

  var result = document.getElementById('newChatResult');
  result.style.display = 'none';

  apiFetch('/api/chat/new', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: phone, to: to })
  })
  .then(function(r) {
    return r.json();
  })
  .then(function(data) {
    result.style.display = 'block';
    if (data.success && data.jid) {
      result.style.background = 'var(--accent-dim)';
      result.style.border = '1px solid rgba(0,168,132,0.15)';
      result.style.color = 'var(--accent)';
      result.innerHTML = '✓ Nomor terdaftar. Membuka chat...';
      // Auto-close modal dan buka conversation
      setTimeout(function() {
        hideNewChatModal();
        input.value = '';
        chatSelectedJid = data.jid;
        selectConversation(data.jid);
        toast('success', 'Chat dengan ' + to + ' berhasil dimulai');
      }, 300);
    } else {
      result.style.background = 'var(--danger-dim)';
      result.style.border = '1px solid rgba(234,0,56,0.15)';
      result.style.color = '#b3002b';
      if (data.exists === false) {
        result.innerHTML = '✗ Nomor ' + escapeHtml(to) + ' tidak terdaftar di WhatsApp';
      } else {
        result.innerHTML = '✗ ' + escapeHtml(data.error || 'Gagal memvalidasi nomor');
      }
    }
  })
  .catch(function(e) {
    result.style.display = 'block';
    result.style.background = 'var(--danger-dim)';
    result.style.border = '1px solid rgba(234,0,56,0.15)';
    result.style.color = '#b3002b';
    result.innerHTML = '✗ ' + escapeHtml(e.message);
  })
  .finally(function() {
    btn.disabled = false;
    btn.innerHTML = origHtml;
  });
}

function selectConversation(jid) {
  if (!chatSelectedPhone || !jid) return;

  // Clear unread untuk conversation ini
  delete chatUnreadCount[jid];
  chatSelectedJid = jid;

  var isGroup = jid.includes('@g.us');
  var phone = jid.split('@')[0];

  // Find conversation details untuk get pushName
  var convData = null;
  for (var i = 0; i < chatAllConversations.length; i++) {
    if (chatAllConversations[i].jid === jid) {
      convData = chatAllConversations[i];
      break;
    }
  }

  var displayName = '';
  var subtitle = '';

  if (isGroup) {
    displayName = jid; // Group JID
    subtitle = 'Grup';
  } else {
    // Show name if available, otherwise phone
    if (convData && convData.pushName && convData.pushName.trim()) {
      displayName = convData.pushName;
      subtitle = phone;
    } else {
      displayName = phone;
      subtitle = 'Kontak';
    }
  }

  var typeLabel = isGroup ? 'Group' : 'Personal';
  document.getElementById('chatMainHeader').innerHTML =
    '<div style="flex:1">' +
      '<div style="font-weight:600;font-size:0.9rem;color:var(--text-primary)">' + escapeHtml(displayName) + '</div>' +
      '<div style="font-size:0.75rem;color:var(--text-muted);margin-top:2px">' + escapeHtml(subtitle) + '</div>' +
    '</div>' +
    '<span class="conv-type">' + typeLabel + '</span>';

  document.getElementById('chatInputArea').style.display = 'flex';
  document.getElementById('chatInput').focus();

  // Clear message container dan show loading
  var container = document.getElementById('chatMessages');
  container.innerHTML = '<div class="chat-empty-state"><div class="spinner" style="width:30px;height:30px;border:3px solid var(--border);border-top-color:var(--accent);border-radius:50%;animation:spin 0.8s linear infinite;margin-bottom:12px"></div><p>Memuat pesan...</p></div>';

  // Load messages dengan error handling
  apiFetch('/api/chat/messages/' + encodeURIComponent(chatSelectedPhone) + '?jid=' + encodeURIComponent(jid) + '&limit=100')
    .then(function(r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function(data) {
      // Jika user sudah berpindah, skip update
      if (chatSelectedJid !== jid) return;

      var msgs = data.messages || [];
      if (msgs.length === 0) {
        container.innerHTML = '<div class="chat-empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><p>Tulis pesan pertama</p></div>';
        return;
      }
      container.innerHTML = '';
      msgs.forEach(function(m) { chatAppendMessage(m); });
      // Scroll ke bawah dengan delay untuk ensure render
      setTimeout(function() {
        container.scrollTop = container.scrollHeight;
      }, 50);
    })
    .catch(function(err) {
      if (chatSelectedJid === jid) {
        container.innerHTML = '<div class="chat-empty-state"><p style="color:var(--danger);font-size:0.82rem">Gagal memuat pesan: ' + escapeHtml(err.message) + '</p></div>';
      }
    });

  // Update sidebar active state
  renderConversations();
  document.getElementById('chatSearch').value = '';
}

// === WHATSAPP-LIKE CHAT ===
// Logika render pesan (gelembung, status ack, pemisah tanggal) ada di
// /assets/chat-improvements.js dan dipakai lewat window.ChatImprovements.
function chatAppendMessage(msg, isOptimistic) {
  if (window.ChatImprovements && window.ChatImprovements.appendMessage) {
    window.ChatImprovements.appendMessage(msg, isOptimistic);
  }
}

function chatUpdateStatus(msgId, ack) {
  if (window.ChatImprovements && window.ChatImprovements.updateMessageStatus) {
    window.ChatImprovements.updateMessageStatus(msgId, ack);
  }
}

async function sendChatMessage() {
  var phone = chatSelectedPhone || document.getElementById('chatSession').value;
  var jid = chatSelectedJid;
  var input = document.getElementById('chatInput');
  var btn = document.querySelector('.chat-input-area button');

  if (!phone) return toast('error', 'Session tidak dipilih');
  if (!jid) return toast('error', 'Percakapan tidak dipilih');

  var text = input.value.trim();
  if (!text) {
    input.focus();
    return;
  }

  if (text.length > 65536) return toast('error', 'Pesan terlalu panjang (max 65536 karakter)');

  // Optimistic UI update (append immediately with sending status)
  var optimisticId = 'opt-' + Date.now();
  chatAppendMessage({
    fromMe: true,
    text: text,
    msgType: 'text',
    id: optimisticId,
    timestamp: Math.floor(Date.now() / 1000),
    ack: 1,  // 1 = pending/sending (Baileys)
    phone: phone,
    jid: jid,
  }, true);

  input.disabled = true;
  if (btn) btn.disabled = true;
  input.value = '';

  try {
    var r = await apiFetch('/api/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: phone, to: jid, type: 'text', message: text })
    });
    var data = await r.json();
    if (data.success) {
      // Update optimistic message dengan real ID & status sent (ack=2)
      var optimisticEl = document.getElementById('msg-' + optimisticId);
      if (optimisticEl) {
        optimisticEl.id = 'msg-' + (data.id || optimisticId);
        chatUpdateStatus(data.id || optimisticId, 2);
      }
      // Refresh sidebar saja — jangan reset percakapan yang sedang dibuka
      setTimeout(() => {
        if (chatSelectedPhone === phone) {
          refreshConversationList();
        }
      }, 100);
    } else {
      var errorMsg = data.error || 'Gagal mengirim pesan';
      chatUpdateStatus(optimisticId, 0);
      if (data.code === 463) {
        errorMsg = 'Akun dibatasi atau kontak memblokir. Coba pairing ulang.';
      }
      toast('error', errorMsg);
    }
  } catch(e) {
    chatUpdateStatus(optimisticId, 0);
    toast('error', 'Error: ' + e.message);
  } finally {
    input.disabled = false;
    if (btn) btn.disabled = false;
    input.focus();
  }
}

// === INIT ===
updateUserInfo();

loadWebhooks();
window.addEventListener('DOMContentLoaded', function() {
  var tab = location.hash.slice(1);
  if (tab && document.querySelector('.nav-tab[data-tab="' + CSS.escape(tab) + '"]')) switchTab(tab);
});

// === CLEANUP ON UNLOAD ===
window.addEventListener('beforeunload', function() {
  closeChatEventSource();
});

// === KEYBOARD SHORTCUTS ===
document.addEventListener('keydown', function(e) {
  // Escape: close any open modal
  if (e.key === 'Escape') {
    if (document.getElementById('pairModal').classList.contains('open')) hidePairModal();
    if (document.getElementById('newChatModal').classList.contains('open')) hideNewChatModal();
    if (document.getElementById('confirmModal').classList.contains('open')) hideConfirmModal();
    if (document.getElementById('settingsModal').classList.contains('open')) hideSettings();
    if (document.getElementById('webhookModal').classList.contains('open')) hideWebhookModal();
    if (document.getElementById('detailModal').classList.contains('open')) hideDetailModal();
  }
  // Enter in chat input: send (unless Shift held for multiline)
  if (e.key === 'Enter' && !e.shiftKey && document.getElementById('chatInput') === document.activeElement) {
    e.preventDefault();
    sendChatMessage();
  }
  // Ctrl+Enter or Cmd+Enter: always send chat message
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    if (document.getElementById('chatInput') === document.activeElement) {
      e.preventDefault();
      sendChatMessage();
    }
  }
});
