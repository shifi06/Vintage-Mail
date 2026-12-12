// ============================================================
// Vintage Mail — UI utama
// ------------------------------------------------------------
// Ditulis ulang untuk: filter tanggal yang benar-benar bekerja,
// pagination "muat lagi", escaping XSS, status surat lengkap,
// notifikasi, panel admin (user + moderasi), dan toast.
// ============================================================

const App = {
  letters: [],
  todos: [],
  journal: [],
  letterOffset: 0,
  letterPageSize: 20,
  letterHasMore: false,
  letterRange: 'all',
  todoRange: 'all',
  journalRange: 'all',
  journalOpenMonth: null,
  currentViewId: null,
  notifications: [],
};

/* ===================== HELPERS ===================== */
function isoLocal(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function rangeToDates(range, fromVal, toVal) {
  const today = new Date();
  if (range === 'today') return { from: isoLocal(today), to: isoLocal(today) };
  if (range === 'week') {
    const d = new Date(today);
    d.setDate(d.getDate() - 7);
    return { from: isoLocal(d), to: isoLocal(today) };
  }
  if (range === 'month') {
    return { from: isoLocal(new Date(today.getFullYear(), today.getMonth(), 1)), to: isoLocal(today) };
  }
  if (range === 'year') {
    return { from: isoLocal(new Date(today.getFullYear(), 0, 1)), to: isoLocal(today) };
  }
  if (range === 'custom') {
    return { from: Validate.isoDate(fromVal), to: Validate.isoDate(toVal) };
  }
  return { from: null, to: null };
}

function setupChips(containerId, onChange) {
  const chips = document.querySelectorAll('#' + containerId + ' .chip');
  chips.forEach((c) => {
    c.addEventListener('click', () => {
      chips.forEach((x) => x.classList.remove('active'));
      c.classList.add('active');
      onChange(c.dataset.range);
    });
  });
}

function letterStatus(l) {
  const now = Date.now();
  if (l.revoked_at) return { cls: 'revoked', label: '⛔ Dicabut' };
  if (l.token_expires_at && new Date(l.token_expires_at).getTime() <= now) {
    return { cls: 'expired', label: '⌛ Kedaluwarsa' };
  }
  if (l.max_reads != null && (l.read_count || 0) >= l.max_reads) {
    return { cls: 'expired', label: '⌛ Batas baca' };
  }
  if (l.reply || l.reaction) return { cls: 'replied', label: '💬 Dibalas' };
  if (l.status === 'read') return { cls: 'read', label: '👁️ Dibaca' };
  if (l.scheduled_at && new Date(l.scheduled_at).getTime() > now) {
    return { cls: 'scheduled', label: '🕰️ Terjadwal' };
  }
  return { cls: 'sent', label: '✉️ Belum dibaca' };
}

/* ===================== NAVIGASI ===================== */
document.querySelectorAll('.role-btn[data-page]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const targetPage = btn.dataset.page;
    if (targetPage === 'admin' && !Auth.isAdmin()) {
      UI.warn('Akses ditolak. Halaman ini hanya untuk Admin.');
      return;
    }
    if (targetPage === 'user' && !Auth.currentUser) {
      openAuthModal();
      return;
    }
    showPage(targetPage);
  });
});

function showPage(targetPage) {
  document.querySelectorAll('.role-btn').forEach((b) => b.classList.toggle('active', b.dataset.page === targetPage));
  document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + targetPage));
  if (targetPage === 'admin') loadAdminStats();
  if (targetPage === 'user') {
    renderLetterList({ reset: true });
    renderTodos();
    renderJournal();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ===================== HOME DEMO ENVELOPE ===================== */
(function homeDemo() {
  const demo = document.getElementById('envelopeDemo');
  if (!demo) return;
  demo.addEventListener('click', function () {
    this.classList.toggle('open');
    setTimeout(checkScrollOverflow, 850);
  });
})();

function checkScrollOverflow() {
  const zone = document.getElementById('scrollTextZone');
  const fade = document.getElementById('scrollFade');
  const hint = document.getElementById('scrollHint');
  if (!zone || !fade || !hint) return;
  if (zone.scrollHeight <= zone.clientHeight + 4) return;
  const update = () => {
    const atTop = zone.scrollTop <= 2;
    const nearBottom = zone.scrollTop + zone.clientHeight >= zone.scrollHeight - 6;
    const show = !atTop && !nearBottom;
    fade.classList.toggle('show', show);
    hint.classList.toggle('show', show);
  };
  update();
  zone.addEventListener('scroll', update);
}

/* ===================== PILIH KERTAS + STEMPEL ===================== */
const PAPER_ACCENTS = {
  classic: null,
  rose: 'assets/images/img_034.webp',
  pink: null,
  ink: 'assets/images/img_026.webp',
  scroll: null,
};

document.querySelectorAll('#paperPicker .paper-swatch').forEach((sw) => {
  sw.addEventListener('click', () => {
    document.querySelectorAll('#paperPicker .paper-swatch').forEach((s) => s.classList.remove('active'));
    sw.classList.add('active');
    const style = sw.dataset.style;
    const area = document.getElementById('composeArea');
    area.className = 'compose-scroll style-' + style;
    const scrollImg = area.querySelector('.scroll-bg-img');
    if (scrollImg) scrollImg.style.display = style === 'scroll' ? 'block' : 'none';
    const accentImg = document.getElementById('cornerAccent');
    const accentSrc = PAPER_ACCENTS[style];
    if (accentImg) {
      if (accentSrc) { accentImg.src = accentSrc; accentImg.style.display = 'block'; }
      else { accentImg.style.display = 'none'; }
    }
  });
});

document.querySelectorAll('.stamp-picker').forEach((picker) => {
  picker.querySelectorAll('.stamp-pick').forEach((el) => {
    el.addEventListener('click', () => {
      picker.querySelectorAll('.stamp-pick').forEach((s) => s.classList.remove('selected'));
      el.classList.add('selected');
    });
  });
});

/* ===================== WIZARD ===================== */
function wizardGoto(step) {
  document.querySelectorAll('.wpane').forEach((p) => p.classList.remove('active'));
  const pane = document.getElementById('wpane-' + step);
  if (pane) pane.classList.add('active');
  document.querySelectorAll('.wstep').forEach((s) => s.classList.toggle('active', parseInt(s.dataset.step, 10) === step));
  if (step === 4) {
    const prangkoEl = document.querySelector('#composePrangkoPicker .stamp-pick.selected');
    const pImg = document.getElementById('sealPrangkoImg');
    if (pImg) {
      pImg.src = prangkoEl ? Validate.safeImg(prangkoEl.dataset.img) : '';
      pImg.classList.toggle('shown', !!prangkoEl);
    }
  }
}

function wizardNext(fromStep) {
  if (fromStep === 1) {
    const body = document.getElementById('letterBody').value.trim();
    if (!body) { UI.warn('Tulis dulu isi suratnya ya, sebelum lanjut.'); return; }
  }
  wizardGoto(fromStep + 1);
}

function wizardBack(fromStep) { wizardGoto(fromStep - 1); }

function sealLetter() {
  const waxEl = document.querySelector('#composeWaxPicker .stamp-pick.selected');
  const img = document.getElementById('sealStampImg');
  if (!img) return;
  img.src = waxEl ? Validate.safeImg(waxEl.dataset.img) : '';
  img.classList.remove('sealed');
  void img.offsetWidth;
  setTimeout(() => img.classList.add('sealed'), 30);
  const btn = document.getElementById('toStep5Btn');
  if (btn) btn.disabled = false;
}

async function chooseSend(method) {
  const to = Validate.text(document.getElementById('letterTo').value, 120) || 'Seseorang';
  const body = Validate.multiline(document.getElementById('letterBody').value, VM_CONFIG.maxLetterLength);
  if (!body) { UI.warn('Tulis dulu suratnya ya.'); wizardGoto(1); return; }

  const user = await Auth.getCurrentUser();
  if (!user) {
    UI.warn('Kamu harus login terlebih dahulu untuk mengirim surat.');
    openAuthModal();
    return;
  }
  if (Auth.isBanned()) {
    UI.error('Akunmu sedang dibatasi, tidak bisa mengirim surat.');
    return;
  }

  const prangkoEl = document.querySelector('#composePrangkoPicker .stamp-pick.selected');
  const waxEl = document.querySelector('#composeWaxPicker .stamp-pick.selected');
  const paperEl = document.querySelector('#paperPicker .paper-swatch.active');
  const paperStyle = paperEl ? paperEl.dataset.style : 'scroll';

  try {
    const letter = await DB.createLetter({
      recipientName: to,
      body,
      paperStyle,
      prangkoImg: prangkoEl ? prangkoEl.dataset.img : '',
      waxImg: waxEl ? waxEl.dataset.img : '',
      sendMethod: method,
    });
    renderSendResult(letter);
    renderLetterList({ reset: true });
  } catch (err) {
    UI.error('Gagal menyimpan surat: ' + (err.message || err));
  }
}

function copyText(text, btnEl) {
  const done = () => {
    if (!btnEl) return;
    const prev = btnEl.dataset.origText || btnEl.textContent;
    btnEl.dataset.origText = prev;
    btnEl.textContent = '✓ Tersalin!';
    clearTimeout(btnEl._copyTimer);
    btnEl._copyTimer = setTimeout(() => { btnEl.textContent = prev; }, 1500);
  };
  const fallback = () => {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, 99999);
    try { document.execCommand('copy'); done(); } catch (e) { UI.error('Gagal menyalin.'); }
    document.body.removeChild(ta);
  };
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(done).catch(fallback);
  } else {
    fallback();
  }
}

function getQrHostWarning() {
  const { protocol, hostname } = window.location;
  if (protocol === 'file:') {
    return '⚠️ Kamu membuka lewat file://. QR tidak bisa discan HP — jalankan lewat server lokal (http://...) dulu.';
  }
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return '💡 Catatan uji coba: link QR memakai "' + hostname + '". Untuk scan dari HP, buka aplikasi lewat IP Wi-Fi laptop (mis. http://192.168.x.x:8000).';
  }
  return '';
}

function downloadQrImage(qrEl, recipientName) {
  const source = qrEl.querySelector('canvas') || qrEl.querySelector('img');
  if (!source) { UI.warn('Kode QR belum siap, coba sebentar lagi.'); return; }
  const safeName = (recipientName || 'surat').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'surat';
  const filename = 'vintage-mail-qr-' + safeName + '.png';
  const triggerDownload = (dataUrl) => {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };
  const drawWithQuietZone = (imgSource, w, h) => {
    const pad = 16;
    const out = document.createElement('canvas');
    out.width = w + pad * 2;
    out.height = h + pad * 2;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#F5ECD4';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(imgSource, pad, pad, w, h);
    triggerDownload(out.toDataURL('image/png'));
  };
  if (source.tagName === 'CANVAS') {
    drawWithQuietZone(source, source.width, source.height);
  } else if (source.complete && source.naturalWidth) {
    drawWithQuietZone(source, source.naturalWidth, source.naturalHeight);
  } else {
    triggerDownload(source.src);
  }
}

function renderQrPanel(containerEl, letter, { showFinishButton = false } = {}) {
  const link = DB.buildLetterLink(letter.public_token);
  const warn = getQrHostWarning();
  containerEl.innerHTML =
    '<div class="qr-box"><div class="qr-frame"><div class="qr-target"></div></div></div>' +
    '<p class="qr-note">Scan pakai kamera HP — otomatis kebuka suratnya.</p>' +
    (warn ? '<div class="qr-warn">' + Validate.esc(warn) + '</div>' : '') +
    '<div class="share-row" style="margin-bottom:12px;">' +
      '<button class="share-btn" type="button" data-action="download-qr">⬇ Download QR</button>' +
      '<button class="share-btn" type="button" data-action="copy-qr-link">⧉ Salin Link</button>' +
      '<a class="share-btn" href="' + Validate.escAttr(link) + '" target="_blank" rel="noopener">🔗 Buka Surat</a>' +
    '</div>' +
    '<div class="send-link-box"><textarea readonly>' + Validate.esc(link) + '</textarea></div>' +
    (showFinishButton ? '<button class="wbtn" style="margin-top:6px;" onclick="finishWizard()">✓ Selesai</button>' : '');

  const qrTarget = containerEl.querySelector('.qr-target');
  containerEl.querySelector('[data-action="download-qr"]').addEventListener('click', () => downloadQrImage(qrTarget, letter.recipient_name));
  containerEl.querySelector('[data-action="copy-qr-link"]').addEventListener('click', (e) => copyText(link, e.currentTarget));

  setTimeout(() => {
    if (typeof QRCode === 'undefined') {
      qrTarget.innerHTML = '<span style="font-size:0.8rem; color:var(--wine);">Library QR gagal dimuat. Cek koneksi internet, atau salin link di bawah.</span>';
      return;
    }
    qrTarget.innerHTML = '';
    new QRCode(qrTarget, { text: link, width: 170, height: 170, colorDark: '#3B2A1A', colorLight: '#F5ECD4' });
  }, 30);
}

function renderSendResult(letter) {
  const box = document.getElementById('sendResult');
  const link = DB.buildLetterLink(letter.public_token);
  if (letter.send_method === 'link') {
    const waText = encodeURIComponent('Surat buat kamu dari Vintage Mail:\n' + link);
    box.innerHTML =
      '<div class="send-link-box"><textarea readonly id="linkOut">' + Validate.esc(link) + '</textarea></div>' +
      '<div class="share-row">' +
        '<button class="share-btn" type="button" onclick="copyLinkOut(this)">⧉ Salin link</button>' +
        '<a class="share-btn" href="https://wa.me/?text=' + Validate.escAttr(waText) + '" target="_blank" rel="noopener">📮 WhatsApp</a>' +
        '<a class="share-btn" href="mailto:?subject=' + Validate.escAttr(encodeURIComponent('Surat untuk ' + letter.recipient_name)) + '&body=' + Validate.escAttr(encodeURIComponent(link)) + '">✉️ Email</a>' +
        '<a class="share-btn" href="' + Validate.escAttr(link) + '" target="_blank" rel="noopener">🔗 Buka Surat</a>' +
      '</div>' +
      '<button class="wbtn" style="margin-top:14px;" onclick="finishWizard()">✓ Selesai</button>';
  } else {
    renderQrPanel(box, letter, { showFinishButton: true });
  }
}

function copyLinkOut(btnEl) {
  const el = document.getElementById('linkOut');
  if (!el) return;
  copyText(el.value, btnEl);
}

function finishWizard() {
  document.querySelectorAll('.wpane').forEach((p) => p.classList.remove('active'));
  const done = document.getElementById('wpane-done');
  if (done) done.classList.add('active');
  renderLetterList({ reset: true });
}

function resetWizard() {
  document.getElementById('letterTo').value = '';
  document.getElementById('letterBody').value = '';
  document.querySelectorAll('#composePrangkoPicker .stamp-pick, #composeWaxPicker .stamp-pick').forEach((s) => s.classList.remove('selected'));
  const img = document.getElementById('sealStampImg');
  if (img) { img.classList.remove('sealed'); img.src = ''; }
  const pImg = document.getElementById('sealPrangkoImg');
  if (pImg) { pImg.classList.remove('shown'); pImg.src = ''; }
  const toBtn = document.getElementById('toStep5Btn');
  if (toBtn) toBtn.disabled = true;
  document.getElementById('sendResult').innerHTML = '';
  document.querySelectorAll('#paperPicker .paper-swatch').forEach((s) => s.classList.remove('active'));
  const scrollSwatch = document.querySelector('#paperPicker .swatch-scroll');
  if (scrollSwatch) scrollSwatch.classList.add('active');
  document.getElementById('composeArea').className = 'compose-scroll style-scroll';
  const accent = document.getElementById('cornerAccent');
  if (accent) accent.style.display = 'none';
  wizardGoto(1);
}

/* ===================== DAFTAR SURAT + PAGINATION ===================== */
async function renderLetterList({ reset = false } = {}) {
  const box = document.getElementById('letterList');
  if (!box) return;
  if (reset) { App.letterOffset = 0; App.letterHasMore = false; }

  const search = Validate.text(document.getElementById('letterSearch').value, 80);
  const dates = rangeToDates(
    App.letterRange,
    document.getElementById('letterFrom').value,
    document.getElementById('letterTo2').value
  );

  if (App.letterOffset === 0) UI.skeleton(box, 3);

  let list;
  try {
    list = await DB.listLetters({
      search,
      from: dates.from,
      to: dates.to,
      limit: App.letterPageSize,
      offset: App.letterOffset,
    });
  } catch (err) {
    box.innerHTML = '<p class="empty-note show">Login dulu buat lihat riwayat surat.</p>';
    updateLetterMore(0, false);
    return;
  }

  if (App.letterOffset === 0) App.letters = [];
  App.letters = App.letters.concat(list);
  App.letterOffset += list.length;
  App.letterHasMore = list.length === App.letterPageSize && App.letters.length < (DB.lastTotal || Infinity);

  if (App.letters.length === 0) {
    box.innerHTML = '<p class="empty-note show">Belum ada surat di riwayat.</p>';
    updateLetterMore(0, false);
    return;
  }

  const html = App.letters.map((l) => {
    const st = letterStatus(l);
    const dateStr = Validate.formatDate(l.created_at);
    const methodLabel = l.send_method === 'qr' ? '▦ QR' : '🔗 Link';
    const stamp = Validate.safeImg(l.prangko_img);
    const subject = l.subject ? '<div class="li-subject">' + Validate.esc(l.subject) + '</div>' : '';
    return '<div class="letter-item" data-id="' + Validate.escAttr(l.id) + '" onclick="openLetterView(this.dataset.id)">' +
      (stamp ? '<img src="' + Validate.escAttr(stamp) + '" alt="">' : '') +
      '<div class="li-main">' +
        '<div class="li-to">Kepada: ' + Validate.esc(l.recipient_name || 'Seseorang') + '</div>' +
        subject +
        '<div class="li-body">' + Validate.esc(Validate.text(l.body, 140)) + '</div>' +
        '<div class="li-date">' + Validate.esc(dateStr) + ' · ' + methodLabel + '</div>' +
      '</div>' +
      '<span class="li-status ' + st.cls + '">' + st.label + '</span>' +
    '</div>';
  }).join('');

  box.innerHTML = html;
  updateLetterMore(App.letters.length, App.letterHasMore);
}

function updateLetterMore(shown, hasMore) {
  let btn = document.getElementById('letterMore');
  const count = document.getElementById('letterCount');
  if (count) count.textContent = shown ? shown + ' surat ditampilkan' : '';
  if (!hasMore) { if (btn) btn.remove(); return; }
  if (!btn) {
    btn = document.createElement('button');
    btn.id = 'letterMore';
    btn.className = 'wbtn ghost';
    btn.style.margin = '14px auto 0';
    btn.textContent = 'Muat surat lainnya ↓';
    btn.addEventListener('click', () => renderLetterList());
    document.getElementById('letterList').insertAdjacentElement('afterend', btn);
  }
}

function loadMoreLetters() { renderLetterList(); }

/* ---- modal status surat ---- */
function openLetterView(id) {
  const letter = App.letters.find((x) => x.id === id);
  if (!letter) return;
  App.currentViewId = id;

  document.getElementById('viewLetterDate').textContent = Validate.formatDate(letter.created_at);
  document.getElementById('viewLetterTo').textContent = 'Untuk ' + (letter.recipient_name || 'Seseorang');
  document.getElementById('viewLetterBody').innerHTML = Validate.esc(letter.body).replace(/\n/g, '<br>');

  const pImg = document.getElementById('viewPrangkoImg');
  const stamp = Validate.safeImg(letter.prangko_img);
  pImg.src = stamp;
  pImg.style.display = stamp ? 'block' : 'none';

  const replySection = document.getElementById('replySection');
  const link = DB.buildLetterLink(letter.public_token);
  replySection.innerHTML =
    '<div class="status-line" id="statusLine"></div>' +
    '<div class="history-share-wrap"></div>' +
    '<div class="letter-admin-row" style="margin-top:14px; display:flex; gap:8px; flex-wrap:wrap;"></div>';

  const shareWrap = replySection.querySelector('.history-share-wrap');
  if (letter.send_method === 'qr') {
    renderQrPanel(shareWrap, letter);
  } else {
    shareWrap.innerHTML =
      '<div class="send-link-box"><textarea readonly>' + Validate.esc(link) + '</textarea></div>' +
      '<div class="share-row" style="margin-bottom:10px;">' +
        '<button class="share-btn" type="button" data-action="copy-hist-link">⧉ Salin Link</button>' +
        '<a class="share-btn" href="' + Validate.escAttr(link) + '" target="_blank" rel="noopener">🔗 Buka Surat</a>' +
        '<button class="share-btn" type="button" data-action="show-hist-qr">▦ Tampilkan QR</button>' +
      '</div>' +
      '<p class="qr-note">Ini link yang sama yang dikirim ke penerima — kirim ulang kalau perlu.</p>';
    shareWrap.querySelector('[data-action="copy-hist-link"]').addEventListener('click', (e) => copyText(link, e.currentTarget));
    shareWrap.querySelector('[data-action="show-hist-qr"]').addEventListener('click', () => renderQrPanel(shareWrap, letter));
  }

  const adminRow = replySection.querySelector('.letter-admin-row');
  if (!letter.revoked_at) {
    const revokeBtn = document.createElement('button');
    revokeBtn.className = 'share-btn';
    revokeBtn.type = 'button';
    revokeBtn.textContent = '⛔ Cabut link';
    revokeBtn.addEventListener('click', () => revokeCurrentLetter());
    adminRow.appendChild(revokeBtn);
  }
  const delBtn = document.createElement('button');
  delBtn.className = 'share-btn';
  delBtn.type = 'button';
  delBtn.textContent = '🗑 Hapus surat';
  delBtn.addEventListener('click', () => deleteCurrentLetter());
  adminRow.appendChild(delBtn);

  replySection.style.display = 'block';
  updateStatusLine(letter);
  document.getElementById('viewModalBackdrop').classList.add('show');
}

function closeViewModal() {
  document.getElementById('viewModalBackdrop').classList.remove('show');
}

function updateStatusLine(letter) {
  const el = document.getElementById('statusLine');
  if (!el) return;
  let html = '';
  if (letter.reaction) {
    html += '<div style="margin-bottom:6px; font-weight:bold; color:var(--wine);">💬 Reaksi Penerima: ' + Validate.esc(letter.reaction) + '</div>';
  }
  if (letter.reply) {
    html += '<div style="margin-top:6px; padding:8px 12px; background:var(--paper-light); border:1.5px solid var(--ink); border-radius:4px; font-family:\'Cormorant Garamond\',serif; font-size:1.05rem; font-style:italic; color:var(--ink);">💬 Balasan: "' + Validate.esc(letter.reply) + '"</div>';
  }
  if (!letter.reply && !letter.reaction) {
    if (letter.revoked_at) {
      html = '⛔ Link surat ini sudah dicabut.';
    } else if (letter.status === 'read') {
      html = '👁️ Dibaca pada ' + Validate.formatDateTime(letter.read_at);
      if (letter.read_count) html += ' · dibuka ' + letter.read_count + '×';
    } else {
      html = '✉️ Terkirim, belum dibaca';
    }
  }
  el.innerHTML = html;
}

async function revokeCurrentLetter() {
  const letter = App.letters.find((x) => x.id === App.currentViewId);
  if (!letter) return;
  const yes = await UI.confirm('Cabut link surat ini? Penerima tidak akan bisa membukanya lagi.', { okLabel: 'Cabut' });
  if (!yes) return;
  try {
    await DB.revokeLetter(letter.id);
    letter.revoked_at = new Date().toISOString();
    closeViewModal();
    await renderLetterList({ reset: true });
    UI.ok('Link surat dicabut.');
  } catch (err) {
    UI.error('Gagal mencabut: ' + (err.message || err));
  }
}

async function deleteCurrentLetter() {
  const letter = App.letters.find((x) => x.id === App.currentViewId);
  if (!letter) return;
  const yes = await UI.confirm('Hapus surat ini permanen? Tindakan ini tidak bisa dibatalkan.', { okLabel: 'Hapus' });
  if (!yes) return;
  try {
    await DB.deleteLetter(letter.id);
    closeViewModal();
    await renderLetterList({ reset: true });
    UI.ok('Surat dihapus.');
  } catch (err) {
    UI.error('Gagal menghapus: ' + (err.message || err));
  }
}

/* ===================== TODO ===================== */
async function addTodo() {
  const text = Validate.text(document.getElementById('todoText').value, 300);
  if (!text) { UI.warn('Isi dulu aktivitasnya.'); return; }
  const category = document.getElementById('todoCategory').value;
  const dueDate = Validate.isoDate(document.getElementById('todoDate').value) || new Date().toISOString().slice(0, 10);
  try {
    await DB.addTodo({ text, category, dueDate });
    document.getElementById('todoText').value = '';
    renderTodos();
    UI.ok('Rencana ditambahkan.');
  } catch (err) {
    UI.error('Gagal menyimpan: ' + (err.message || err));
  }
}

async function toggleTodo(id) {
  const t = App.todos.find((x) => x.id === id);
  if (!t) return;
  try {
    await DB.toggleTodo(id, !t.done);
    renderTodos();
  } catch (err) {
    UI.error('Gagal memperbarui: ' + (err.message || err));
  }
}

async function deleteTodo(id) {
  const yes = await UI.confirm('Hapus aktivitas ini?', { okLabel: 'Hapus' });
  if (!yes) return;
  try {
    await DB.deleteTodo(id);
    renderTodos();
    UI.ok('Aktivitas dihapus.');
  } catch (err) {
    UI.error('Gagal menghapus: ' + (err.message || err));
  }
}

async function renderTodos() {
  const tbody = document.getElementById('todoTableBody');
  const empty = document.getElementById('todoEmpty');
  if (!tbody) return;
  const search = Validate.text(document.getElementById('todoSearch').value, 80);
  const dates = rangeToDates(App.todoRange, document.getElementById('todoFrom').value, document.getElementById('todoTo').value);

  let list;
  try {
    list = await DB.listTodos({ search, from: dates.from, to: dates.to });
  } catch (err) {
    empty.classList.add('show');
    empty.textContent = 'Login dulu buat lihat rencana kamu.';
    tbody.innerHTML = '';
    return;
  }
  App.todos = list;
  empty.classList.toggle('show', list.length === 0);
  empty.textContent = 'Belum ada rencana. Tambahin dulu di atas ✎';

  tbody.innerHTML = list.map((t) => {
    const dateStr = Validate.formatDate(t.due_date);
    const rowStyle = t.done ? 'style="text-decoration:line-through;opacity:.6;"' : '';
    return '<tr>' +
      '<td>' + Validate.esc(dateStr) + '</td>' +
      '<td ' + rowStyle + '>' + Validate.esc(t.text) + '</td>' +
      '<td><span class="badge">' + Validate.esc(t.category || 'Lainnya') + '</span></td>' +
      '<td><button class="status-btn ' + (t.done ? 'done' : '') + '" onclick="toggleTodo(this.dataset.id)" data-id="' + Validate.escAttr(t.id) + '">' + (t.done ? '✓' : '✕') + '</button></td>' +
      '<td><button class="del-btn" onclick="deleteTodo(this.dataset.id)" data-id="' + Validate.escAttr(t.id) + '" title="Hapus aktivitas">🗑</button></td>' +
    '</tr>';
  }).join('');
}

/* ===================== JURNAL ===================== */
async function addJournal() {
  const body = Validate.multiline(document.getElementById('journalBody').value, 10000);
  if (!body) { UI.warn('Tulis dulu ceritanya.'); return; }
  const entryDate = Validate.isoDate(document.getElementById('journalDate').value) || new Date().toISOString().slice(0, 10);
  try {
    await DB.addJournalEntry({ entryDate, body });
    document.getElementById('journalBody').value = '';
    renderJournal();
    UI.ok('Cerita tersimpan.');
  } catch (err) {
    UI.error('Gagal menyimpan: ' + (err.message || err));
  }
}

const BOOK_COLORS = ['#6E2A22', '#55603A', '#93672A', '#4a3f6b', '#2e5c5c'];
function monthKey(dateStr) {
  const d = new Date(dateStr);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
function monthLabel(key) {
  const parts = key.split('-');
  const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, 1);
  return d.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
}
function entryHtml(j) {
  const dateStr = Validate.formatDate(j.entry_date);
  return '<div class="journal-entry" data-id="' + Validate.escAttr(j.id) + '">' +
    '<div class="je-date">' + Validate.esc(dateStr) + '</div>' +
    '<div class="je-body clamped" onclick="this.classList.toggle(\'clamped\')">' + Validate.esc(j.body) + '</div>' +
    '<button class="je-del" title="Hapus catatan" onclick="deleteJournalEntry(this.closest(\'.journal-entry\').dataset.id)">🗑</button>' +
  '</div>';
}

async function deleteJournalEntry(id) {
  const yes = await UI.confirm('Hapus catatan jurnal ini?', { okLabel: 'Hapus' });
  if (!yes) return;
  try {
    await DB.deleteJournalEntry(id);
    renderJournal();
    UI.ok('Catatan dihapus.');
  } catch (err) {
    UI.error('Gagal menghapus: ' + (err.message || err));
  }
}

async function renderJournal() {
  const shelf = document.getElementById('journalShelf');
  const entriesBox = document.getElementById('journalEntries');
  const empty = document.getElementById('journalEmpty');
  if (!shelf || !entriesBox) return;

  const search = Validate.text(document.getElementById('journalSearch').value, 80);
  const dates = rangeToDates(App.journalRange, document.getElementById('journalFrom').value, document.getElementById('journalTo').value);
  const filtering = !!search || App.journalRange !== 'all';

  let all;
  try {
    all = await DB.listJournalEntries({});
  } catch (err) {
    empty.classList.add('show');
    empty.textContent = 'Login dulu buat lihat jurnal kamu.';
    shelf.innerHTML = '';
    entriesBox.innerHTML = '';
    return;
  }
  App.journal = all;
  empty.classList.toggle('show', all.length === 0);

  if (filtering) {
    let filtered;
    try {
      filtered = await DB.listJournalEntries({
        search,
        from: dates.from,
        to: dates.to,
        limit: 200,
      });
    } catch (err) {
      filtered = [];
    }
    shelf.innerHTML = '';
    entriesBox.innerHTML = filtered.length
      ? filtered.map(entryHtml).join('')
      : '<p class="empty-note show">Nggak ada cerita yang cocok.</p>';
    return;
  }

  if (App.journalOpenMonth) {
    const monthEntries = all.filter((j) => monthKey(j.entry_date) === App.journalOpenMonth);
    shelf.innerHTML = '';
    entriesBox.innerHTML = '<button class="back-to-shelf" onclick="App.journalOpenMonth=null; renderJournal();">← kembali ke rak buku</button>'
      + monthEntries.map(entryHtml).join('');
    return;
  }

  entriesBox.innerHTML = '';
  const groups = {};
  all.forEach((j) => {
    const k = monthKey(j.entry_date);
    (groups[k] = groups[k] || []).push(j);
  });
  const keys = Object.keys(groups).sort().reverse();
  shelf.innerHTML = keys.map((k, i) =>
    '<div class="book-spine" style="background:' + BOOK_COLORS[i % BOOK_COLORS.length] + '" onclick="App.journalOpenMonth=\'' + Validate.escAttr(k) + '\'; renderJournal();">' +
      '<div class="bs-title">' + Validate.esc(monthLabel(k)) + '</div>' +
      '<div class="bs-count">' + groups[k].length + ' cerita</div>' +
    '</div>'
  ).join('');
}

/* ===================== AUTH UI ===================== */
function openAuthModal() {
  const gate = document.getElementById('authGate');
  if (!gate) return;
  gate.classList.add('show');
  const err = document.getElementById('authError');
  err.textContent = '';
  err.style.color = 'var(--wine)';
  const email = document.getElementById('authEmail');
  if (email && !email.value) email.focus();
}

function closeAuthModal() {
  const gate = document.getElementById('authGate');
  if (gate) gate.classList.remove('show');
}

function togglePasswordVisibility() {
  const passInput = document.getElementById('authPassword');
  const btn = document.getElementById('togglePwBtn');
  if (!passInput || !btn) return;
  if (passInput.type === 'password') {
    passInput.type = 'text';
    btn.textContent = '🙈';
  } else {
    passInput.type = 'password';
    btn.textContent = '👁️';
  }
}

function authMessage(msg, ok = false) {
  const el = document.getElementById('authError');
  if (!el) return;
  el.style.color = ok ? 'var(--sage)' : 'var(--wine)';
  el.textContent = msg;
}

async function doSignIn() {
  const email = document.getElementById('authEmail').value.trim();
  const pass = document.getElementById('authPassword').value;
  authMessage('Memproses…', true);
  try {
    await Auth.signIn(email, pass);
    authMessage('');
  } catch (err) {
    authMessage(humanizeAuthError(err));
  }
}

async function doSignUp() {
  const email = document.getElementById('authEmail').value.trim();
  const pass = document.getElementById('authPassword').value;
  const name = document.getElementById('authName').value.trim() || 'Penulis Baru';
  authMessage('Memproses…', true);
  try {
    const data = await Auth.signUp(email, pass, name);
    if (data && data.session) {
      authMessage('');
      UI.ok('Akun dibuat. Selamat menulis!');
    } else {
      authMessage('Akun dibuat! Cek email untuk verifikasi, lalu login.', true);
    }
  } catch (err) {
    authMessage(humanizeAuthError(err));
  }
}

async function doForgotPassword() {
  const email = document.getElementById('authEmail').value.trim();
  try {
    await Auth.sendPasswordReset(email);
    authMessage('Link reset dikirim ke email kamu.', true);
  } catch (err) {
    authMessage(err.message || String(err));
  }
}

async function doSignOut() {
  try {
    await Auth.signOut();
    UI.ok('Kamu sudah keluar.');
  } catch (err) {
    UI.error(err.message || String(err));
  }
}

function humanizeAuthError(err) {
  const msg = String((err && err.message) || err || '');
  if (/invalid login credentials/i.test(msg)) return 'Email atau password salah.';
  if (/email not confirmed/i.test(msg)) return 'Email belum diverifikasi. Cek inbox kamu.';
  if (/user already registered/i.test(msg)) return 'Email sudah terdaftar. Coba login.';
  if (/rate limit|too many/i.test(msg)) return 'Terlalu banyak percobaan. Coba lagi nanti.';
  if (/password should be/i.test(msg)) return 'Password terlalu lemah (minimal 6–8 karakter).';
  return msg || 'Terjadi kesalahan.';
}

function applyNavState(user, profile) {
  const loggedIn = !!user;
  const isAdmin = !!(profile && profile.role === 'admin');

  const show = (id, visible) => {
    const el = document.getElementById(id);
    if (el) el.style.display = visible ? '' : 'none';
  };

  show('navRuangUser', loggedIn);
  show('navSignOutBtn', loggedIn);
  show('navPanelAdmin', isAdmin);
  show('navLoginBtn', !loggedIn);

  const tag = document.getElementById('userEmailTag');
  if (tag) tag.textContent = loggedIn ? (profile ? profile.display_name : user.email) : '';

  if (loggedIn) closeAuthModal();

  if (profile && profile.banned) {
    UI.warn('Akunmu sedang dibatasi oleh admin. Kamu hanya bisa membaca.');
  }

  const adminPage = document.getElementById('page-admin');
  if (adminPage && adminPage.classList.contains('active') && !isAdmin) {
    showPage('home');
  }
}

Auth.onAuthChange((user, profile) => {
  applyNavState(user, profile);
  if (user) {
    renderLetterList({ reset: true });
    renderTodos();
    renderJournal();
    loadNotifications();
  } else {
    App.letters = [];
    App.todos = [];
    App.journal = [];
  }
});

window.addEventListener('vm:password-recovery', () => {
  const gate = document.getElementById('authGate');
  if (gate) gate.classList.add('show');
  authMessage('Masukkan password baru kamu, lalu klik "Simpan Password".');
  const btn = document.getElementById('authSavePasswordBtn');
  if (btn) btn.style.display = 'block';
});

async function doSaveNewPassword() {
  const pass = document.getElementById('authPassword').value;
  try {
    await Auth.updatePassword(pass);
    UI.ok('Password diperbarui. Silakan lanjut.');
    authMessage('');
    const btn = document.getElementById('authSavePasswordBtn');
    if (btn) btn.style.display = 'none';
    closeAuthModal();
  } catch (err) {
    authMessage(err.message || String(err));
  }
}

/* ===================== NOTIFIKASI ===================== */
async function loadNotifications() {
  try {
    App.notifications = await DB.listNotifications(20);
  } catch (e) {
    App.notifications = [];
  }
  renderNotifications();
}

function renderNotifications() {
  const badge = document.getElementById('notifBadge');
  const list = document.getElementById('notifList');
  const unread = App.notifications.filter((n) => !n.read_at).length;
  if (badge) {
    badge.textContent = unread > 9 ? '9+' : String(unread);
    badge.style.display = unread ? 'inline-block' : 'none';
  }
  if (!list) return;
  if (!App.notifications.length) {
    list.innerHTML = '<p class="empty-note show" style="padding:12px;">Belum ada notifikasi.</p>';
    return;
  }
  list.innerHTML = App.notifications.map((n) => {
    const payload = n.payload || {};
    let text = 'Ada aktivitas baru.';
    if (n.kind === 'letter_reply') text = (payload.recipient_name || 'Penerima') + ' membalas suratmu.';
    if (n.kind === 'letter_reaction') text = (payload.recipient_name || 'Penerima') + ' memberi reaksi ' + (payload.reaction || '');
    return '<div class="notif-item' + (n.read_at ? '' : ' unread') + '" data-id="' + Validate.escAttr(n.id) + '">' +
      '<div>' + Validate.esc(text) + '</div>' +
      '<div class="notif-time">' + Validate.esc(Validate.timeAgo(n.created_at)) + '</div>' +
    '</div>';
  }).join('');

  list.querySelectorAll('.notif-item').forEach((el) => {
    el.addEventListener('click', async () => {
      const id = el.dataset.id;
      el.classList.remove('unread');
      try { await DB.markNotificationRead(id); } catch (e) {}
      const n = App.notifications.find((x) => x.id === id);
      if (n) { n.read_at = new Date().toISOString(); renderNotifications(); }
    });
  });
}

function toggleNotifPanel() {
  const panel = document.getElementById('notifPanel');
  if (!panel) return;
  const open = panel.classList.toggle('show');
  if (open) loadNotifications();
}

/* ===================== ADMIN ===================== */
async function loadAdminStats() {
  if (!Auth.isAdmin()) { UI.warn('Akses ditolak.'); return; }
  try {
    const stats = await DB.getAdminStats();
    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val == null ? '—' : val;
    };
    set('statTotalUsers', stats.total_users);
    set('statTotalLetters', stats.total_letters);
    set('statReadLetters', stats.read_letters);
    set('statTotalJournals', stats.total_journals);
    set('statTotalTodos', stats.total_todos);
    set('statActiveLetters', stats.active_letters);
    set('statExpiredLetters', stats.expired_letters);
    set('statBannedUsers', stats.banned_users);
    loadAdminUsers();
  } catch (err) {
    UI.error('Gagal memuat statistik: ' + (err.message || err));
  }
}

async function loadAdminUsers() {
  const tbody = document.getElementById('adminUsersBody');
  if (!tbody) return;
  const search = Validate.text((document.getElementById('adminUserSearch') || {}).value || '', 80);
  tbody.innerHTML = '<tr><td colspan="5">Memuat…</td></tr>';
  try {
    const res = await DB.adminListUsers({ search, limit: 50 });
    const items = res.items || [];
    if (!items.length) {
      tbody.innerHTML = '<tr><td colspan="5">Tidak ada pengguna.</td></tr>';
      return;
    }
    tbody.innerHTML = items.map((u) => {
      const roleBadge = u.role === 'admin' ? '<span class="badge">admin</span>' : 'user';
      const bannedBadge = u.banned ? '<span class="badge banned">dibatasi</span>' : '—';
      return '<tr>' +
        '<td>' + Validate.esc(u.display_name || '—') + '</td>' +
        '<td>' + Validate.esc(u.email || '—') + '</td>' +
        '<td>' + roleBadge + '</td>' +
        '<td>' + bannedBadge + '</td>' +
        '<td class="admin-actions">' +
          '<button class="share-btn" onclick="adminToggleRole(this.dataset.id, this.dataset.role)" data-id="' + Validate.escAttr(u.id) + '" data-role="' + (u.role === 'admin' ? 'user' : 'admin') + '">' + (u.role === 'admin' ? 'Jadikan user' : 'Jadikan admin') + '</button>' +
          '<button class="share-btn" onclick="adminToggleBan(this.dataset.id, this.dataset.banned)" data-id="' + Validate.escAttr(u.id) + '" data-banned="' + (u.banned ? '0' : '1') + '">' + (u.banned ? 'Aktifkan' : 'Batasi') + '</button>' +
        '</td>' +
      '</tr>';
    }).join('');
  } catch (err) {
    tbody.innerHTML = '<tr><td colspan="5">' + Validate.esc(err.message || String(err)) + '</td></tr>';
  }
}

async function adminToggleRole(id, role) {
  const yes = await UI.confirm('Ubah role pengguna ini menjadi ' + role + '?', { okLabel: 'Ubah' });
  if (!yes) return;
  try {
    await DB.adminSetRole(id, role);
    UI.ok('Role diperbarui.');
    loadAdminUsers();
  } catch (err) {
    UI.error('Gagal: ' + (err.message || err));
  }
}

async function adminToggleBan(id, banned) {
  const doBan = banned === '1' || banned === true;
  const yes = await UI.confirm(doBan ? 'Batasi pengguna ini?' : 'Aktifkan kembali pengguna ini?', { okLabel: doBan ? 'Batasi' : 'Aktifkan' });
  if (!yes) return;
  try {
    await DB.adminSetBanned(id, doBan);
    UI.ok('Status diperbarui.');
    loadAdminUsers();
  } catch (err) {
    UI.error('Gagal: ' + (err.message || err));
  }
}

window.App = App;

/* ===================== BINDINGS + INIT ===================== */
document.querySelectorAll('.usub-btn').forEach((btn) => {
  btn.addEventListener('click', () => showUserView(btn.dataset.view));
});

function showUserView(view) {
  document.querySelectorAll('.usub-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  document.querySelectorAll('.uview').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
  const titles = {
    surat: ['Vintage Surat', 'Tulis surat sepanjang yang kamu mau, segel, lalu kirim.'],
    todo: ['Rencana Besok', 'Catat aktivitas besok, centang kalau udah kelar.'],
    journal: ['My Journey Today', 'Simpan cerita harianmu, tersusun rapi per bulan.'],
  };
  const t = titles[view] || titles.surat;
  document.getElementById('userPageTitle').textContent = t[0];
  document.getElementById('userPageSub').textContent = t[1];
  const subnav = document.querySelector('.user-subnav');
  if (subnav) subnav.style.display = view === 'surat' ? 'none' : 'flex';
  if (view === 'surat') renderLetterList({ reset: true });
  if (view === 'todo') renderTodos();
  if (view === 'journal') renderJournal();
}

async function openUserView(view) {
  try {
    const user = await Auth.getCurrentUser();
    if (!user) { openAuthModal(); return; }
    showPage('user');
    showUserView(view);
  } catch (e) {
    openAuthModal();
  }
}

function bindInputs() {
  const on = (id, evt, fn) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener(evt, fn);
  };
  const debouncedLetters = Validate.debounce(() => renderLetterList({ reset: true }), 320);
  const debouncedTodos = Validate.debounce(() => renderTodos(), 320);
  const debouncedJournal = Validate.debounce(() => renderJournal(), 320);

  on('letterSearch', 'input', debouncedLetters);
  on('todoSearch', 'input', debouncedTodos);
  on('journalSearch', 'input', debouncedJournal);

  on('letterFrom', 'change', () => { App.letterRange = 'custom'; renderLetterList({ reset: true }); });
  on('letterTo2', 'change', () => { App.letterRange = 'custom'; renderLetterList({ reset: true }); });
  on('todoFrom', 'change', () => { App.todoRange = 'custom'; renderTodos(); });
  on('todoTo', 'change', () => { App.todoRange = 'custom'; renderTodos(); });
  on('journalFrom', 'change', () => { App.journalRange = 'custom'; renderJournal(); });
  on('journalTo', 'change', () => { App.journalRange = 'custom'; renderJournal(); });

  on('adminUserSearch', 'input', Validate.debounce(() => loadAdminUsers(), 320));

  setupChips('letterChips', (r) => { App.letterRange = r; renderLetterList({ reset: true }); });
  setupChips('todoChips', (r) => { App.todoRange = r; renderTodos(); });
  setupChips('journalChips', (r) => { App.journalRange = r; renderJournal(); });

  const td = document.getElementById('todoDate');
  if (td && !td.value) { const t = new Date(); t.setDate(t.getDate() + 1); td.value = isoLocal(t); }
  const jd = document.getElementById('journalDate');
  if (jd && !jd.value) jd.value = isoLocal(new Date());

  const modal = document.getElementById('viewModalBackdrop');
  if (modal) modal.addEventListener('click', (e) => { if (e.target === modal) closeViewModal(); });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeViewModal();
      closeAuthModal();
      const panel = document.getElementById('notifPanel');
      if (panel) panel.classList.remove('show');
    }
  });
}

async function boot() {
  bindInputs();
  await DB.init();
  const user = await Auth.getCurrentUser();
  const profile = user ? await Auth.getProfile() : null;
  applyNavState(user, profile);
  if (user) {
    renderLetterList({ reset: true });
    renderTodos();
    renderJournal();
    loadNotifications();
  }
}

boot();
