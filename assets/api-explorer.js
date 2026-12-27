/**
 * Halaman API: katalog endpoint, contoh kode, dan uji langsung.
 * Menambah endpoint = menambah satu entri di ENDPOINTS. Samakan dengan docs/.
 */
(function() {
  var PHONE = { name: 'phone', label: 'Nomor pengirim', type: 'phone', required: true, hint: 'Nomor bot yang sudah terhubung.' };
  var PHONE_PATH = Object.assign({}, PHONE, { in: 'path', label: 'Nomor bot', hint: '' });
  var MEDIA = [
    { name: 'type', label: 'Jenis', type: 'select', options: ['text', 'image', 'document'], value: 'text' },
    { name: 'image', label: 'Gambar', when: { type: 'image' }, required: true, sample: 'https://example.com/foto.jpg', hint: 'URL http(s), data URL, atau base64.' },
    { name: 'document', label: 'Dokumen', when: { type: 'document' }, required: true, sample: 'https://example.com/invoice.pdf', hint: 'URL http(s), data URL, atau base64.' },
    { name: 'fileName', label: 'Nama file', when: { type: 'document' }, sample: 'invoice.pdf' },
    { name: 'mimetype', label: 'Tipe MIME', when: { type: 'document' }, sample: 'application/pdf' },
    { name: 'message', label: 'Isi pesan', type: 'textarea', sample: 'Halo dari waBaileys', required: true, hint: 'Menjadi keterangan untuk gambar dan dokumen (opsional).' }
  ];
  var WH_ID = { name: 'id', in: 'path', label: 'ID webhook', required: true, sample: 'wh_...', key: 'webhookId' };
  var DLV_ID = { name: 'id', in: 'path', label: 'ID pengiriman', required: true, sample: 'dlv_...', key: 'deliveryId' };
  var WH_FIELDS = [
    { name: 'url', label: 'URL tujuan', sample: 'https://aplikasi.example.com/webhook/wa' },
    { name: 'events', label: 'Event', type: 'list', sample: 'message.incoming,message.status', hint: 'Pisahkan dengan koma. Kosong atau * berarti semua event.' },
    { name: 'description', label: 'Keterangan', sample: 'Aplikasi kasir' }
  ];
  var SEND_ERRORS = [
    [400, 'Parameter kurang atau formatnya salah. Perbaiki, jangan diulang.'],
    [403, 'code 463: akun dibatasi WhatsApp. Hentikan pengiriman.'],
    [404, 'Nomor pengirim belum pernah dihubungkan.'],
    [429, 'Melewati batas per menit. Tunggu sesuai header Retry-After.'],
    [502, 'Pesan ditolak WhatsApp. Lihat field code.'],
    [503, 'Nomor sedang terputus. Aman diulang beberapa detik lagi.']
  ];
  var SEND_NOTE = ' Jawaban status "sent" berarti diterima server WhatsApp, "pending" berarti belum ada konfirmasi dalam 5 detik. Jangan kirim ulang pesan "pending" karena bisa terkirim dua kali.';

  var ENDPOINTS = [
    { id: 'send', group: 'Pesan', title: 'Kirim pesan', method: 'POST', path: '/api/send', real: 'Pesan ini benar-benar dikirim.',
      desc: 'Mengirim teks, gambar, atau dokumen ke satu nomor.' + SEND_NOTE,
      params: [PHONE, { name: 'to', label: 'Nomor tujuan', required: true, sample: '6281234567890', hint: 'Boleh 628xx, 08xx, atau +62 8xx.' }].concat(MEDIA), errors: SEND_ERRORS },
    { id: 'send-group', group: 'Pesan', title: 'Kirim ke grup', method: 'POST', path: '/api/send-group', real: 'Pesan ini benar-benar dikirim ke grup.',
      desc: 'Sama seperti kirim pesan, tetapi tujuannya grup. Ambil groupJid dari endpoint Daftar grup.' + SEND_NOTE,
      params: [PHONE, { name: 'groupJid', label: 'ID grup', required: true, sample: '120363000000000000@g.us' }].concat(MEDIA), errors: SEND_ERRORS },
    { id: 'check', group: 'Pesan', title: 'Cek nomor', method: 'POST', path: '/api/check-number',
      desc: 'Memeriksa apakah sebuah nomor terdaftar di WhatsApp. Maksimal 10 kali per menit.',
      params: [{ name: 'phone', label: 'Nomor yang dicek', required: true, sample: '6281234567890' }],
      errors: [[400, 'Format nomor salah.'], [503, 'Belum ada nomor bot yang terhubung.']] },
    { id: 'groups', group: 'Kontak dan grup', title: 'Daftar grup', method: 'GET', path: '/api/groups/:phone',
      desc: 'Semua grup yang diikuti nomor bot, lengkap dengan groupJid. Maksimal 10 kali per menit.',
      params: [PHONE_PATH], errors: [[404, 'Nomor bot tidak ditemukan.'], [503, 'Nomor bot sedang terputus.']] },
    { id: 'contacts', group: 'Kontak dan grup', title: 'Daftar kontak', method: 'GET', path: '/api/contacts/:phone',
      desc: 'Kontak yang dikenal nomor bot. Bertambah seiring pesan masuk.',
      params: [PHONE_PATH], errors: [[404, 'Nomor bot tidak ditemukan.'], [503, 'Nomor bot sedang terputus.']] },
    { id: 'conversations', group: 'Kontak dan grup', title: 'Daftar percakapan', method: 'GET', path: '/api/chat/conversations/:phone',
      desc: 'Percakapan terbaru di memori server. Hilang saat restart; untuk arsip gunakan webhook.', params: [PHONE_PATH], errors: [] },
    { id: 'messages', group: 'Kontak dan grup', title: 'Riwayat pesan', method: 'GET', path: '/api/chat/messages/:phone',
      desc: 'Pesan dalam satu percakapan. Field ack: 0 gagal, 1 menunggu, 2 terkirim, 3 sampai, 4 dibaca.',
      params: [PHONE_PATH, { name: 'jid', in: 'query', label: 'JID percakapan', required: true, sample: '6281234567890@s.whatsapp.net' }, { name: 'limit', in: 'query', label: 'Jumlah', type: 'number', value: '50', hint: 'Maksimal 200.' }],
      errors: [[400, 'phone atau jid kosong.']] },
    { id: 'sessions', group: 'Nomor bot', title: 'Status nomor', method: 'GET', path: '/api/sessions',
      desc: 'Semua nomor bot. Kirim hanya bisa bila connected bernilai true.', params: [], errors: [] },
    { id: 'pair', group: 'Nomor bot', title: 'Hubungkan nomor', method: 'POST', path: '/api/pair', real: 'Proses pairing akan dimulai untuk nomor ini.',
      desc: 'Memulai pairing. Metode qr mengembalikan gambar QR (data URL), metode code mengembalikan 8 karakter yang berlaku 5 menit.',
      params: [{ name: 'phone', label: 'Nomor baru', required: true, sample: '6281234567890' }, { name: 'method', label: 'Metode', type: 'select', options: ['qr', 'code'], value: 'qr' }],
      errors: [[409, 'Nomor sudah terhubung atau terdaftar.'], [429, 'Pairing nomor ini sedang berjalan, atau lebih dari 5 kali per menit.']] },
    { id: 'delete', group: 'Nomor bot', title: 'Hapus nomor', method: 'DELETE', path: '/api/sessions/:phone', real: 'Nomor ini akan diputus dan kredensialnya dihapus permanen.',
      desc: 'Memutus nomor dan menghapus kredensialnya. Nomor harus di-pairing ulang untuk dipakai lagi.', params: [PHONE_PATH], errors: [[404, 'Nomor tidak ditemukan.']] },
    { id: 'wh-list', group: 'Webhook', title: 'Daftar webhook', method: 'GET', path: '/api/webhooks', desc: 'Semua tujuan webhook. Secret tidak ditampilkan.', params: [], errors: [] },
    { id: 'wh-create', group: 'Webhook', title: 'Tambah webhook', method: 'POST', path: '/api/webhooks', real: 'Webhook akan dibuat dan langsung menerima event.',
      desc: 'Mendaftarkan URL penerima. Jawabannya memuat secret untuk memverifikasi tanda tangan, dan secret itu hanya ditampilkan sekali.',
      params: [Object.assign({}, WH_FIELDS[0], { required: true })].concat(WH_FIELDS.slice(1)), errors: [[400, 'URL bukan http(s), atau event tidak dikenal.']] },
    { id: 'wh-update', group: 'Webhook', title: 'Ubah webhook', method: 'PATCH', path: '/api/webhooks/:id', real: 'Webhook ini akan diubah.',
      desc: 'Hanya field yang dikirim yang berubah. Kirim active: false untuk menahan pengiriman tanpa menghapus webhook.', params: [WH_ID].concat(WH_FIELDS), errors: [[404, 'Webhook tidak ada.'], [409, 'Webhook berasal dari .env.']] },
    { id: 'wh-test', group: 'Webhook', title: 'Kirim uji', method: 'POST', path: '/api/webhooks/:id/test', desc: 'Mengirim event webhook.test satu kali. Lihat field success dan delivery untuk hasilnya.', params: [WH_ID], errors: [[404, 'Webhook tidak ada.'], [409, 'Webhook sedang nonaktif.']] },
    { id: 'wh-rotate', group: 'Webhook', title: 'Ganti secret', method: 'POST', path: '/api/webhooks/:id/rotate-secret', real: 'Secret lama langsung tidak berlaku.', desc: 'Membuat secret baru. Secret hanya ditampilkan sekali.', params: [WH_ID], errors: [[404, 'Webhook tidak ada.'], [409, 'Webhook berasal dari .env.']] },
    { id: 'wh-delete', group: 'Webhook', title: 'Hapus webhook', method: 'DELETE', path: '/api/webhooks/:id', real: 'Webhook dan antriannya akan dihapus.', desc: 'Menghapus webhook dan membatalkan pengiriman yang masih menunggu.', params: [WH_ID], errors: [[404, 'Webhook tidak ada.'], [409, 'Webhook berasal dari .env.']] },
    { id: 'wh-log', group: 'Webhook', title: 'Riwayat pengiriman', method: 'GET', path: '/api/webhooks/deliveries', desc: 'Pengiriman terbaru di atas, termasuk yang menunggu percobaan ulang.',
      params: [{ name: 'status', in: 'query', label: 'Status', type: 'select', options: ['', 'success', 'pending', 'failed'] }, { name: 'limit', in: 'query', label: 'Jumlah', type: 'number', value: '50', hint: 'Maksimal 200.' }], errors: [] },
    { id: 'wh-detail', group: 'Webhook', title: 'Detail pengiriman', method: 'GET', path: '/api/webhooks/deliveries/:id', desc: 'Isi event yang dikirim dan potongan jawaban penerima.', params: [DLV_ID], errors: [[404, 'Pengiriman tidak ada atau sudah terbuang.']] },
    { id: 'wh-retry', group: 'Webhook', title: 'Kirim ulang', method: 'POST', path: '/api/webhooks/deliveries/:id/retry', desc: 'Mengirim ulang isi asli sekarang juga dengan webhook-id yang sama.', params: [DLV_ID], errors: [[404, 'Pengiriman tidak ada.'], [409, 'Webhook nonaktif, sudah dihapus, atau pengiriman sedang berjalan.']] },
    { id: 'health', group: 'Sistem', title: 'Cek kesehatan', method: 'GET', path: '/health', public: true, desc: 'Tanpa autentikasi, untuk monitoring. Bernilai connected bila minimal satu nomor terhubung.', params: [], errors: [] }
  ];
  var LANGS = { curl: 'curl', php: 'PHP', node: 'Node.js', python: 'Python' };

  var current = ENDPOINTS[0];
  var lang = localStorage.getItem('wabaileys_lang') in LANGS ? localStorage.getItem('wabaileys_lang') : 'curl';
  var phones = [];
  var values = {}; // nilai isian dipertahankan saat berpindah endpoint

  function el(id) { return document.getElementById(id); }
  // "phone" bisa berarti nomor bot atau nomor yang dicek/di-pairing; jangan sampai tercampur
  function valueKey(p) {
    if (p.key) return p.key;
    if (p.type === 'phone') return '@bot';
    return p.name === 'phone' ? current.id + '.phone' : p.name;
  }
  function fieldValue(p) {
    var stored = values[valueKey(p)];
    if (p.type === 'phone' && phones.length) return phones.indexOf(stored) !== -1 ? stored : phones[0];
    if (stored !== undefined) return stored;
    return p.value || '';
  }
  function visible(p) {
    return !p.when || Object.keys(p.when).every(function(k) {
      return fieldValue(current.params.find(function(x) { return x.name === k; })) === p.when[k];
    });
  }
  function required(p) {
    if (p.name === 'message' && fieldValue({ name: 'type', value: 'text' }) !== 'text') return false;
    return !!p.required;
  }

  // Rakit request. Untuk contoh kode, isian kosong diganti contoh; untuk uji langsung tidak.
  function buildRequest(forSample) {
    var path = current.path, query = [], body = {};
    current.params.filter(visible).forEach(function(p) {
      var v = fieldValue(p);
      if (v === '' && forSample && (required(p) || p.sample)) v = p.sample || '6281111111111';
      if (v === '' || (p.name === 'type' && v === 'text')) return;
      if (p.type === 'number') v = Number(v);
      if (p.type === 'list') v = v.split(',').map(function(x) { return x.trim(); }).filter(Boolean);
      if (p.in === 'path') path = path.replace(':' + p.name, encodeURIComponent(v));
      else if (p.in === 'query') query.push(p.name + '=' + encodeURIComponent(v));
      else body[p.name] = v;
    });
    var hasBody = current.method !== 'GET' && Object.keys(body).length > 0;
    return { url: path + (query.length ? '?' + query.join('&') : ''), body: hasBody ? body : null };
  }

  function phpValue(v) {
    if (Array.isArray(v)) return '[' + v.map(phpValue).join(', ') + ']';
    return typeof v === 'number' ? String(v) : "'" + String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  }

  function snippet() {
    var req = buildRequest(true), url = location.origin + req.url, m = current.method, pub = current.public, b = req.body;
    var json = b && JSON.stringify(b, null, 2);
    if (lang === 'curl') {
      return ['curl -X ' + m + " '" + url + "'"]
        .concat(pub ? [] : ['  -H "X-API-Key: $API_KEY"'])
        .concat(b ? ['  -H "Content-Type: application/json"', "  -d '" + json.replace(/'/g, "'\\''") + "'"] : [])
        .join(' \\\n');
    }
    if (lang === 'node') {
      return "const res = await fetch('" + url + "', {\n  method: '" + m + "',\n" +
        (pub ? '' : "  headers: {\n    'X-API-Key': process.env.API_KEY,\n" + (b ? "    'Content-Type': 'application/json',\n" : '') + '  },\n') +
        (b ? '  body: JSON.stringify(' + json.replace(/\n/g, '\n  ') + '),\n' : '') +
        "});\nconst data = await res.json();\nif (!res.ok) throw new Error(data.error);\nconsole.log(data);";
    }
    if (lang === 'php') {
      return "<?php\n$ch = curl_init('" + url + "');\ncurl_setopt_array($ch, [\n    CURLOPT_CUSTOMREQUEST => '" + m + "',\n    CURLOPT_RETURNTRANSFER => true,\n    CURLOPT_TIMEOUT => 30,\n" +
        (pub ? '' : "    CURLOPT_HTTPHEADER => [\n        'X-API-Key: ' . getenv('API_KEY'),\n" + (b ? "        'Content-Type: application/json',\n" : '') + '    ],\n') +
        (b ? '    CURLOPT_POSTFIELDS => json_encode([\n' + Object.keys(b).map(function(k) { return "        '" + k + "' => " + phpValue(b[k]) + ',\n'; }).join('') + '    ]),\n' : '') +
        ']);\n$data = json_decode(curl_exec($ch), true);\n$status = curl_getinfo($ch, CURLINFO_HTTP_CODE);\nif ($status >= 400) {\n    throw new RuntimeException($data[\'error\']);\n}\nprint_r($data);';
    }
    return 'import os, requests\n\nres = requests.request(\n    "' + m + '",\n    "' + url + '",\n' +
      (pub ? '' : '    headers={"X-API-Key": os.environ["API_KEY"]},\n') +
      (b ? '    json=' + json.replace(/\n/g, '\n    ') + ',\n' : '') +
      '    timeout=30,\n)\ndata = res.json()\nif not res.ok:\n    raise RuntimeError(data["error"])\nprint(data)';
  }

  function renderList() {
    var group = '';
    el('apiList').innerHTML = ENDPOINTS.map(function(e) {
      var head = e.group !== group ? '<h3>' + e.group + '</h3>' : '';
      group = e.group;
      return head + '<button class="api-item' + (e === current ? ' active' : '') + '" data-id="' + e.id + '"><span class="method ' + e.method + '">' + e.method + '</span>' + e.title + '</button>';
    }).join('');
  }

  function fieldHtml(p) {
    var id = 'api-' + p.name, v = fieldValue(p), attrs = ' id="' + id + '" data-name="' + p.name + '"', input;
    var options = p.type === 'select' ? p.options : p.type === 'phone' && phones.length ? phones : null;
    if (options) {
      input = '<select class="form-select"' + attrs + '>' + options.map(function(o) {
        return '<option' + (o === v ? ' selected' : '') + '>' + escapeHtml(o) + '</option>';
      }).join('') + '</select>';
    } else if (p.type === 'textarea') {
      input = '<textarea class="form-textarea"' + attrs + ' placeholder="' + escapeHtml(p.sample || '') + '">' + escapeHtml(v) + '</textarea>';
    } else {
      input = '<input class="form-input"' + attrs + ' type="' + (p.type === 'number' ? 'number' : 'text') + '" autocomplete="off" value="' + escapeHtml(v) + '" placeholder="' + escapeHtml(p.sample || '') + '">';
    }
    return '<div class="form-group"><label class="form-label" for="' + id + '">' + p.label + ' <code>' + p.name + '</code>' + (required(p) ? ' <span class="req">wajib</span>' : '') + '</label>' +
      input + (p.hint ? '<div class="hint">' + p.hint + '</div>' : '') + '</div>';
  }

  function renderDetail() {
    el('apiDetail').innerHTML =
      '<div class="api-title"><span class="method ' + current.method + '">' + current.method + '</span>' + current.path + '</div>' +
      '<p class="api-desc">' + current.desc + '</p>' +
      current.params.filter(visible).map(fieldHtml).join('') +
      '<button class="btn btn-primary" id="apiRun">Jalankan</button>' +
      '<div id="apiResponse" aria-live="polite"></div>' +
      '<h4>Contoh kode</h4>' +
      '<div class="seg" id="apiLangs" style="margin-bottom:10px">' + Object.keys(LANGS).map(function(k) {
        return '<button data-lang="' + k + '"' + (k === lang ? ' class="active"' : '') + '>' + LANGS[k] + '</button>';
      }).join('') + '</div>' +
      '<div class="code"><button class="copy" onclick="copyCode(this)">Salin</button><pre id="apiSnippet"></pre></div>' +
      (current.errors.length ? '<h4>Bila gagal</h4><table class="err-table">' + current.errors.map(function(e) {
        return '<tr><td>' + e[0] + '</td><td>' + e[1] + '</td></tr>';
      }).join('') + '</table>' : '');
    el('apiSnippet').textContent = snippet();
  }

  async function execute() {
    var btn = el('apiRun'), out = el('apiResponse'), endpoint = current, req = buildRequest(false), start = performance.now();
    btn.disabled = true;
    btn.textContent = 'Menjalankan';
    try {
      var res = await apiFetch(req.url, {
        method: endpoint.method,
        headers: req.body ? { 'Content-Type': 'application/json' } : {},
        body: req.body ? JSON.stringify(req.body) : undefined
      });
      var text = await res.text(), data = null;
      try { data = JSON.parse(text); } catch (e) {}
      if (current !== endpoint) return;
      out.innerHTML = '<h4>Jawaban</h4><div class="resp-status' + (res.ok ? ' ok' : '') + '">HTTP ' + res.status + ' dalam ' + Math.round(performance.now() - start) + ' ms</div>' +
        '<img id="apiQr" alt="QR pairing" hidden style="width:220px;margin-bottom:10px;border-radius:8px"><div class="code"><button class="copy" onclick="copyCode(this)">Salin</button><pre></pre></div>';
      out.querySelector('pre').textContent = data ? JSON.stringify(data, null, 2) : text.slice(0, 2000);
      if (data && /^data:image\/png/.test(data.qr || '')) { el('apiQr').src = data.qr; el('apiQr').hidden = false; }
      refreshSessions();
    } catch (e) {
      if (current === endpoint) out.innerHTML = '<h4>Jawaban</h4><div class="resp-status">Server tidak bisa dihubungi: ' + escapeHtml(e.message) + '</div>';
    } finally {
      btn.disabled = false;
      btn.textContent = 'Jalankan';
    }
  }

  function run() {
    var missing = current.params.filter(visible).find(function(p) { return required(p) && fieldValue(p) === ''; });
    if (missing) {
      el('api-' + missing.name).focus();
      return toast('error', missing.label + ' wajib diisi');
    }
    if (!current.real) return execute();
    showConfirmModal(current.real + ' Lanjutkan?', execute, current.title, 'warn', 'Lanjutkan');
  }

  el('apiList').addEventListener('click', function(e) {
    var item = e.target.closest('.api-item');
    if (!item) return;
    current = ENDPOINTS.find(function(x) { return x.id === item.dataset.id; });
    renderList();
    renderDetail();
  });
  el('apiDetail').addEventListener('click', function(e) {
    if (e.target.id === 'apiRun') return run();
    if (e.target.dataset.lang) {
      lang = e.target.dataset.lang;
      localStorage.setItem('wabaileys_lang', lang);
      e.currentTarget.querySelectorAll('[data-lang]').forEach(function(b) { b.classList.toggle('active', b.dataset.lang === lang); });
      el('apiSnippet').textContent = snippet();
    }
  });
  el('apiDetail').addEventListener('input', function(e) {
    var name = e.target.dataset.name;
    if (!name) return;
    values[valueKey(current.params.find(function(p) { return p.name === name; }))] = e.target.value.trim();
    if (name === 'type') renderDetail(); // field media ikut berubah
    else el('apiSnippet').textContent = snippet();
  });

  renderList();
  renderDetail();
  window.ApiExplorer = {
    setPhones: function(list) {
      phones = list;
      if (el('apiDetail').contains(document.activeElement) || el('apiResponse').childNodes.length) return;
      renderDetail();
    }
  };
})();
