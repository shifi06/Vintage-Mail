document.querySelectorAll('.role-btn[data-page]').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    const targetPage = btn.dataset.page;
    // Guard: admin page hanya bisa dibuka oleh admin
    if(targetPage === 'admin' && !Auth.isAdmin()){
      alert('Akses ditolak. Halaman ini hanya untuk Admin.');
      return;
    }
    document.querySelectorAll('.role-btn').forEach(b=>b.classList.remove('active'));
    document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('page-'+targetPage).classList.add('active');
    if(targetPage === 'admin') loadAdminStats();
  });
});
document.getElementById('envelopeDemo').addEventListener('click', function(){
  this.classList.toggle('open');
  setTimeout(checkScrollOverflow, 850);
});
function checkScrollOverflow(){
  const zone = document.getElementById('scrollTextZone');
  const fade = document.getElementById('scrollFade');
  const hint = document.getElementById('scrollHint');
  if (!zone) return;
  const hasOverflow = zone.scrollHeight > zone.clientHeight + 4;
  if (!hasOverflow) return; // short letter, fits entirely — never show any hint
  function update(){
    const atTop = zone.scrollTop <= 2;
    const nearBottom = zone.scrollTop + zone.clientHeight >= zone.scrollHeight - 6;
    const show = !atTop && !nearBottom; // only while mid-scroll, not at the very start or the end
    fade.classList.toggle('show', show);
    hint.classList.toggle('show', show);
  }
  update(); // starts hidden, since scrollTop is 0 right when the letter opens
  zone.addEventListener('scroll', update);
}
document.querySelectorAll('.stamp-picker').forEach(picker=>{
  picker.querySelectorAll('.stamp-pick').forEach(el=>{
    el.addEventListener('click', ()=>{
      picker.querySelectorAll('.stamp-pick').forEach(s=>s.classList.remove('selected'));
      el.classList.add('selected');
    });
  });
});

/* ===================== USER SUB-NAV ===================== */
document.querySelectorAll('.usub-btn').forEach(btn=>{
  btn.addEventListener('click', ()=> showUserView(btn.dataset.view));
});
function showUserView(view){
  document.querySelectorAll('.usub-btn').forEach(b=>b.classList.toggle('active', b.dataset.view===view));
  document.querySelectorAll('.uview').forEach(v=>v.classList.toggle('active', v.id==='view-'+view));
  const titles = {
    surat:['Vintage Surat','Tulis surat sepanjang yang kamu mau, segel, lalu kirim.'],
    todo:['Rencana Besok','Catat aktivitas besok, centang kalau udah kelar.'],
    journal:['My Journey Today','Simpan cerita harianmu, tersusun rapi per bulan.']
  };
  document.getElementById('userPageTitle').textContent = titles[view][0];
  document.getElementById('userPageSub').textContent = titles[view][1];

  const subnav = document.querySelector('.user-subnav');
  if(subnav){
    subnav.style.display = (view === 'surat') ? 'none' : 'flex';
  }
}
async function openUserView(view){
  try {
    const user = await Auth.getCurrentUser();
    if(!user){ openAuthModal(); return; }
    document.querySelectorAll('.role-btn').forEach(b=>b.classList.toggle('active', b.dataset.page==='user'));
    document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active', p.id==='page-user'));
    showUserView(view);
    window.scrollTo({top:0, behavior:'smooth'});
  } catch(e) {
    openAuthModal();
  }
}

/* ===================== localStorage helpers ===================== */
function loadArr(key){ try{ return JSON.parse(localStorage.getItem(key) || '[]'); }catch(e){ return []; } }
function saveArr(key, arr){ try{ localStorage.setItem(key, JSON.stringify(arr)); }catch(e){} }
function escapeHtml(s){ const d=document.createElement('div'); d.textContent=s||''; return d.innerHTML; }
function inRange(dateStr, range, fromVal, toVal){
  const d = new Date(dateStr); const now = new Date();
  if(range==='today'){ return d.toDateString()===now.toDateString(); }
  if(range==='week'){ const wk=new Date(now); wk.setDate(now.getDate()-7); return d>=wk && d<=now; }
  if(range==='month'){ return d.getMonth()===now.getMonth() && d.getFullYear()===now.getFullYear(); }
  if(range==='year'){ return d.getFullYear()===now.getFullYear(); }
  if(range==='custom'){
    if(fromVal && d < new Date(fromVal)) return false;
    if(toVal && d > new Date(toVal+'T23:59:59')) return false;
    return true;
  }
  return true;
}
function setupChips(containerId, onChange){
  const chips = document.querySelectorAll('#'+containerId+' .chip');
  chips.forEach(c=>{
    c.addEventListener('click', ()=>{
      chips.forEach(x=>x.classList.remove('active'));
      c.classList.add('active');
      onChange(c.dataset.range);
    });
  });
}

/* ===================== PAPER STYLE PICKER ===================== */
const PAPER_ACCENTS = { classic:null, rose:'assets/images/img_034.webp', pink:null, ink:'assets/images/img_026.webp', scroll:null };
document.querySelectorAll('#paperPicker .paper-swatch').forEach(sw=>{
  sw.addEventListener('click', ()=>{
    document.querySelectorAll('#paperPicker .paper-swatch').forEach(s=>s.classList.remove('active'));
    sw.classList.add('active');
    const style = sw.dataset.style;
    const area = document.getElementById('composeArea');
    area.className = 'compose-scroll style-' + style;
    const scrollImg = area.querySelector('.scroll-bg-img');
    scrollImg.style.display = (style === 'scroll') ? 'block' : 'none';
    const accentImg = document.getElementById('cornerAccent');
    const accentSrc = PAPER_ACCENTS[style];
    if(accentSrc){ accentImg.src = accentSrc; accentImg.style.display='block'; }
    else{ accentImg.style.display='none'; }
  });
});

/* ===================== COMPOSE WIZARD ===================== */
function wizardGoto(step){
  document.querySelectorAll('.wpane').forEach(p=>p.classList.remove('active'));
  document.getElementById('wpane-'+step).classList.add('active');
  document.querySelectorAll('.wstep').forEach(s=>s.classList.toggle('active', parseInt(s.dataset.step)===step));
  if(step===4){
    const prangkoEl = document.querySelector('#composePrangkoPicker .stamp-pick.selected');
    const pImg = document.getElementById('sealPrangkoImg');
    pImg.src = prangkoEl ? prangkoEl.dataset.img : '';
    pImg.classList.toggle('shown', !!prangkoEl);
  }
}
function wizardNext(fromStep){
  if(fromStep===1){
    const body = document.getElementById('letterBody').value.trim();
    if(!body){ alert('Tulis dulu isi suratnya ya, sebelum lanjut.'); return; }
  }
  wizardGoto(fromStep+1);
}
function wizardBack(fromStep){ wizardGoto(fromStep-1); }
function sealLetter(){
  const waxEl = document.querySelector('#composeWaxPicker .stamp-pick.selected');
  const img = document.getElementById('sealStampImg');
  img.src = waxEl ? waxEl.dataset.img : '';
  img.classList.remove('sealed');
  void img.offsetWidth;
  setTimeout(()=>{ img.classList.add('sealed'); }, 30);
  document.getElementById('toStep5Btn').disabled = false;
}
async function chooseSend(method){
  const to = document.getElementById('letterTo').value.trim() || 'Seseorang';
  const body = document.getElementById('letterBody').value.trim();
  if(!body){ alert('Tulis dulu suratnya ya.'); wizardGoto(1); return; }

  const user = await Auth.getCurrentUser();
  if(!user){
    alert('Kamu harus login terlebih dahulu untuk mengirim surat.');
    openAuthModal();
    return;
  }

  const prangkoEl = document.querySelector('#composePrangkoPicker .stamp-pick.selected');
  const waxEl = document.querySelector('#composeWaxPicker .stamp-pick.selected');
  const paperStyle = document.querySelector('#paperPicker .paper-swatch.active').dataset.style;
  try{
    const letter = await DB.createLetter({
      recipientName: to, body, paperStyle,
      prangkoImg: prangkoEl ? prangkoEl.dataset.img : '',
      waxImg: waxEl ? waxEl.dataset.img : '',
      sendMethod: method,
    });
    renderSendResult(letter);
  }catch(err){
    alert('Gagal nyimpen surat: ' + err.message + '\n\n(Pastikan kamu udah login, dan SUPABASE_URL/ANON_KEY di js/supabaseClient.js udah diisi.)');
  }
}
function renderSendResult(letter){
  const box = document.getElementById('sendResult');
  const link = DB.buildLetterLink(letter.public_token);
  if(letter.send_method === 'link'){
    const waText = encodeURIComponent('Surat buat kamu dari Vintage Mail:\n' + link);
    box.innerHTML = `
      <div class="send-link-box"><textarea readonly id="linkOut">${link}</textarea></div>
      <div class="share-row">
        <button class="share-btn" type="button" onclick="copyLinkOut()">⧉ Salin link</button>
        <a class="share-btn" href="https://wa.me/?text=${waText}" target="_blank" rel="noopener">📮 WhatsApp</a>
        <a class="share-btn" href="mailto:?subject=${encodeURIComponent('Surat untuk '+letter.recipient_name)}&body=${encodeURIComponent(link)}">✉️ Gmail</a>
      </div>
      <button class="wbtn" style="margin-top:14px;" onclick="finishWizard()">✓ Selesai</button>`;
  } else {
    box.innerHTML = `<div id="qrBox"></div><p class="qr-note">Scan pakai kamera HP — otomatis kebuka suratnya.</p>
      <button class="wbtn" style="margin-top:14px;" onclick="finishWizard()">✓ Selesai</button>`;
    setTimeout(()=>{
      new QRCode(document.getElementById('qrBox'), {text: link, width:170, height:170, colorDark:'#3B2A1A', colorLight:'#F5ECD4'});
    }, 30);
  }
}
function copyLinkOut(){
  const el = document.getElementById('linkOut');
  el.select(); el.setSelectionRange(0, 99999);
  try{ document.execCommand('copy'); }catch(e){}
}
function finishWizard(){
  document.querySelectorAll('.wpane').forEach(p=>p.classList.remove('active'));
  document.getElementById('wpane-done').classList.add('active');
  renderLetterList();
}
function resetWizard(){
  document.getElementById('letterTo').value='';
  document.getElementById('letterBody').value='';
  document.querySelectorAll('#composePrangkoPicker .stamp-pick, #composeWaxPicker .stamp-pick').forEach(s=>s.classList.remove('selected'));
  const img = document.getElementById('sealStampImg'); img.classList.remove('sealed'); img.src='';
  const pImg = document.getElementById('sealPrangkoImg'); pImg.classList.remove('shown'); pImg.src='';
  document.getElementById('toStep5Btn').disabled = true;
  document.getElementById('sendResult').innerHTML='';
  document.querySelectorAll('#paperPicker .paper-swatch').forEach(s=>s.classList.remove('active'));
  document.querySelector('#paperPicker .swatch-scroll').classList.add('active');
  document.getElementById('composeArea').className = 'compose-scroll style-scroll';
  document.getElementById('cornerAccent').style.display='none';
  wizardGoto(1);
}

/* ===================== LETTER HISTORY + READ RECEIPT ===================== */
let letterRange = 'all';
let lettersCache = [];
function statusBadge(l){
  if(l.reply || l.reaction) return '<span class="li-status replied">💬 Dibalas</span>';
  if(l.status==='read') return '<span class="li-status read">👁️ Dibaca</span>';
  return '<span class="li-status sent">✉️ Belum dibaca</span>';
}
async function renderLetterList(){
  const search = document.getElementById('letterSearch').value.toLowerCase();
  const from = document.getElementById('letterFrom').value;
  const to = document.getElementById('letterTo2').value;
  const box = document.getElementById('letterList');
  let list;
  try{
    list = await DB.listLetters({ search, from: from || null, to: to || null });
  }catch(err){
    box.innerHTML = '<p class="empty-note show">Login dulu buat lihat riwayat surat.</p>';
    return;
  }
  lettersCache = list;
  if(list.length===0){ box.innerHTML = '<p class="empty-note show">Belum ada surat di riwayat.</p>'; return; }
  box.innerHTML = list.map(l=>{
    const dateStr = new Date(l.created_at).toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric'});
    const methodLabel = l.send_method==='qr' ? '▦ QR' : '🔗 Link';
    return `<div class="letter-item" onclick="openLetterView('${l.id}')">
      ${l.prangko_img?`<img src="${l.prangko_img}">`:''}
      <div class="li-main">
        <div class="li-to">Kepada: ${escapeHtml(l.recipient_name)}</div>
        <div class="li-body">${escapeHtml(l.body)}</div>
        <div class="li-date">${dateStr} · ${methodLabel}</div>
      </div>
      ${statusBadge(l)}
    </div>`;
  }).join('');
}

/* ---- status surat (read-only) — pembacaan/balasan yang ASLI kejadian di read.html
       oleh penerima, bukan di sini. Modal ini cuma nampilin status + link lagi. ---- */
let currentViewId = null;
function openLetterView(id){
  const letter = lettersCache.find(x=>x.id===id);
  if(!letter) return;
  currentViewId = id;
  document.getElementById('viewLetterDate').textContent = new Date(letter.created_at).toLocaleDateString('id-ID',{day:'numeric',month:'long',year:'numeric'});
  document.getElementById('viewLetterTo').textContent = 'Untuk ' + letter.recipient_name;
  document.getElementById('viewLetterBody').innerHTML = escapeHtml(letter.body).replace(/\n/g,'<br>');
  document.getElementById('viewPrangkoImg').src = letter.prangko_img || '';
  document.getElementById('viewPrangkoImg').style.display = letter.prangko_img ? 'block' : 'none';
  // (cap lilin nggak ditampilkan lagi di pratinjau status ini, biar fokus ke isi surat)
  updateStatusLine(letter);
  const replySection = document.getElementById('replySection');
  replySection.innerHTML = `
    <div class="status-line" id="statusLine"></div>
    <div class="send-link-box"><textarea readonly>${DB.buildLetterLink(letter.public_token)}</textarea></div>
    <p class="qr-note">Ini link yang sama yang dikirim ke penerima — kirim ulang kalau perlu.</p>`;
  replySection.style.display = 'block';
  updateStatusLine(letter);
  document.getElementById('viewModalBackdrop').classList.add('show');
}
function closeViewModal(){
  document.getElementById('viewModalBackdrop').classList.remove('show');
}
function updateStatusLine(letter){
  const el = document.getElementById('statusLine');
  if(!el) return;
  let html = '';
  if(letter.reaction){
    html += `<div style="margin-bottom:6px; font-weight:bold; color:var(--wine);">💬 Reaksi Penerima: ${escapeHtml(letter.reaction)}</div>`;
  }
  if(letter.reply){
    html += `<div style="margin-top:6px; padding:8px 12px; background:var(--paper-light); border:1.5px solid var(--ink); border-radius:4px; font-family:'Cormorant Garamond',serif; font-size:1.05rem; font-style:italic; color:var(--ink);">💬 Balasan: "${escapeHtml(letter.reply)}"</div>`;
  }
  if(!letter.reply && !letter.reaction){
    if(letter.status==='read'){
      const t = new Date(letter.read_at).toLocaleString('id-ID',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
      html = '👁️ Dibaca pada ' + t;
    } else {
      html = '✉️ Terkirim, belum dibaca';
    }
  }
  el.innerHTML = html;
}
document.getElementById('letterSearch').addEventListener('input', renderLetterList);
document.getElementById('letterFrom').addEventListener('change', ()=>{letterRange='custom'; renderLetterList();});
document.getElementById('letterTo2').addEventListener('change', ()=>{letterRange='custom'; renderLetterList();});
setupChips('letterChips', r=>{ letterRange=r; renderLetterList(); });
setupChips('letterChips', r=>{ letterRange=r; renderLetterList(); });

/* ===================== TODO ===================== */
async function addTodo(){
  const text = document.getElementById('todoText').value.trim();
  if(!text){ alert('Isi dulu aktivitasnya.'); return; }
  const category = document.getElementById('todoCategory').value;
  const dueDate = document.getElementById('todoDate').value || new Date().toISOString().slice(0,10);
  try{
    await DB.addTodo({ text, category, dueDate });
    document.getElementById('todoText').value='';
    renderTodos();
  }catch(err){ alert('Gagal nyimpen: ' + err.message); }
}
async function toggleTodo(id){
  const t = todosCache.find(x=>x.id===id);
  if(!t) return;
  try{ await DB.toggleTodo(id, !t.done); renderTodos(); }
  catch(err){ alert('Gagal update: ' + err.message); }
}
async function deleteTodo(id){
  if(!confirm('Yakin mau hapus aktivitas ini?')) return;
  try{ await DB.deleteTodo(id); renderTodos(); }
  catch(err){ alert('Gagal hapus: ' + err.message); }
}
let todoRange='all';
let todosCache = [];
async function renderTodos(){
  const search = document.getElementById('todoSearch').value.toLowerCase();
  const from = document.getElementById('todoFrom').value;
  const to = document.getElementById('todoTo').value;
  const tbody = document.getElementById('todoTableBody');
  let list;
  try{
    list = await DB.listTodos({ search, from: from || null, to: to || null });
  }catch(err){
    document.getElementById('todoEmpty').classList.add('show');
    document.getElementById('todoEmpty').textContent = 'Login dulu buat lihat rencana kamu.';
    tbody.innerHTML = '';
    return;
  }
  todosCache = list;
  document.getElementById('todoEmpty').classList.toggle('show', list.length===0);
  tbody.innerHTML = list.map(t=>{
    const dateStr = new Date(t.due_date).toLocaleDateString('id-ID',{day:'numeric',month:'short'});
    return `<tr>
      <td>${dateStr}</td>
      <td style="${t.done?'text-decoration:line-through;opacity:.6;':''}">${escapeHtml(t.text)}</td>
      <td><span class="badge">${t.category}</span></td>
      <td><button class="status-btn ${t.done?'done':''}" onclick="toggleTodo('${t.id}')">${t.done?'✓':'✕'}</button></td>
      <td><button class="del-btn" onclick="deleteTodo('${t.id}')" title="Hapus aktivitas">🗑</button></td>
    </tr>`;
  }).join('');
}
document.getElementById('todoSearch').addEventListener('input', renderTodos);
document.getElementById('todoFrom').addEventListener('change', ()=>{todoRange='custom'; renderTodos();});
document.getElementById('todoTo').addEventListener('change', ()=>{todoRange='custom'; renderTodos();});
setupChips('todoChips', r=>{ todoRange=r; renderTodos(); });
(function(){ const d=document.getElementById('todoDate'); if(d){ const t=new Date(); t.setDate(t.getDate()+1); d.value=t.toISOString().slice(0,10); } })();

/* ===================== JOURNAL ===================== */
async function addJournal(){
  const body = document.getElementById('journalBody').value.trim();
  if(!body){ alert('Tulis dulu ceritanya.'); return; }
  const entryDate = document.getElementById('journalDate').value || new Date().toISOString().slice(0,10);
  try{
    await DB.addJournalEntry({ entryDate, body });
    document.getElementById('journalBody').value='';
    renderJournal();
  }catch(err){ alert('Gagal nyimpen: ' + err.message); }
}
let journalRange='all';
let journalOpenMonth=null;
let journalAllCache = [];
const BOOK_COLORS = ['#6E2A22','#55603A','#93672A','#4a3f6b','#2e5c5c'];
function monthKey(dateStr){ const d=new Date(dateStr); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); }
function monthLabel(key){ const [y,m]=key.split('-'); const d=new Date(parseInt(y), parseInt(m)-1, 1); return d.toLocaleDateString('id-ID',{month:'long', year:'numeric'}); }
function entryHtml(j){
  const dateStr = new Date(j.entry_date).toLocaleDateString('id-ID',{weekday:'long', day:'numeric', month:'long', year:'numeric'});
  return `<div class="journal-entry" onclick="this.querySelector('.je-body').classList.toggle('clamped')">
    <div class="je-date">${dateStr}</div>
    <div class="je-body clamped">${escapeHtml(j.body)}</div>
  </div>`;
}
async function renderJournal(){
  const search = document.getElementById('journalSearch').value.toLowerCase();
  const from = document.getElementById('journalFrom').value;
  const to = document.getElementById('journalTo').value;
  const filtering = !!search || journalRange!=='all';
  const shelf = document.getElementById('journalShelf');
  const entriesBox = document.getElementById('journalEntries');
  let all;
  try{
    all = await DB.listJournalEntries({});
  }catch(err){
    document.getElementById('journalEmpty').classList.add('show');
    document.getElementById('journalEmpty').textContent = 'Login dulu buat lihat jurnal kamu.';
    shelf.innerHTML=''; entriesBox.innerHTML='';
    return;
  }
  journalAllCache = all;
  document.getElementById('journalEmpty').classList.toggle('show', all.length===0);
  if(filtering){
    let filtered;
    try{ filtered = await DB.listJournalEntries({ search, from: from || null, to: to || null }); }
    catch(err){ filtered = []; }
    shelf.innerHTML='';
    entriesBox.innerHTML = filtered.length ? filtered.map(entryHtml).join('') : '<p class="empty-note show">Nggak ada cerita yang cocok.</p>';
    return;
  }
  if(journalOpenMonth){
    const monthEntries = all.filter(j=>monthKey(j.entry_date)===journalOpenMonth);
    shelf.innerHTML='';
    entriesBox.innerHTML = '<button class="back-to-shelf" onclick="journalOpenMonth=null; renderJournal();">← kembali ke rak buku</button>'
      + monthEntries.map(entryHtml).join('');
    return;
  }
  entriesBox.innerHTML='';
  const groups = {};
  all.forEach(j=>{ const k=monthKey(j.entry_date); (groups[k]=groups[k]||[]).push(j); });
  const keys = Object.keys(groups).sort().reverse();
  shelf.innerHTML = keys.map((k,i)=>`
    <div class="book-spine" style="background:${BOOK_COLORS[i%BOOK_COLORS.length]}" onclick="journalOpenMonth='${k}'; renderJournal();">
      <div class="bs-title">${monthLabel(k)}</div>
      <div class="bs-count">${groups[k].length} cerita</div>
    </div>`).join('');
}
document.getElementById('journalSearch').addEventListener('input', renderJournal);
document.getElementById('journalFrom').addEventListener('change', ()=>{journalRange='custom'; renderJournal();});
document.getElementById('journalTo').addEventListener('change', ()=>{journalRange='custom'; renderJournal();});
setupChips('journalChips', r=>{ journalRange=r; renderJournal(); });
(function(){ const d=document.getElementById('journalDate'); if(d){ d.value = new Date().toISOString().slice(0,10); } })();

/* ===================== AUTH GATE ===================== */
function openAuthModal(){
  document.getElementById('authGate').classList.add('show');
  document.getElementById('authError').textContent = '';
}
function closeAuthModal(){
  document.getElementById('authGate').classList.remove('show');
}
function togglePasswordVisibility(){
  const passInput = document.getElementById('authPassword');
  const btn = document.getElementById('togglePwBtn');
  if(!passInput || !btn) return;
  if(passInput.type === 'password'){
    passInput.type = 'text';
    btn.textContent = '🙈';
  } else {
    passInput.type = 'password';
    btn.textContent = '👁️';
  }
}

function applyNavState(user, profile){
  const loggedIn = !!user;
  const isAdmin = profile && profile.role === 'admin';

  // Auth-required elements (ruang penulis, logout)
  document.getElementById('navRuangUser').style.display = loggedIn ? '' : 'none';
  document.getElementById('navSignOutBtn').style.display = loggedIn ? '' : 'none';
  // Admin-only menu
  document.getElementById('navPanelAdmin').style.display = isAdmin ? '' : 'none';
  // Guest-only (masuk/daftar)
  document.getElementById('navLoginBtn').style.display = loggedIn ? 'none' : '';
  // User display
  document.getElementById('userEmailTag').textContent = loggedIn ? (profile ? profile.display_name : user.email) : '';

  if(loggedIn){
    closeAuthModal();
  }

  // Jika saat ini ada di panel admin tapi bukan admin lagi → kembali ke beranda
  const adminPage = document.getElementById('page-admin');
  if(adminPage && adminPage.classList.contains('active') && !isAdmin){
    document.querySelectorAll('.role-btn').forEach(b=>b.classList.toggle('active', b.dataset.page==='home'));
    document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active', p.id==='page-home'));
  }
}

Auth.onAuthChange((user, profile)=>{
  applyNavState(user, profile);
  if(user){ renderLetterList(); renderTodos(); renderJournal(); }
});

async function loadAdminStats(){
  if(!Auth.isAdmin()){
    alert('Akses ditolak. Halaman ini hanya untuk Admin.');
    return;
  }
  try{
    const stats = await DB.getAdminStats();
    document.getElementById('statTotalUsers').textContent   = stats.total_users   ?? '—';
    document.getElementById('statTotalLetters').textContent = stats.total_letters  ?? '—';
    document.getElementById('statReadLetters').textContent  = stats.read_letters   ?? '—';
    document.getElementById('statTotalJournals').textContent= stats.total_journals ?? '—';
    document.getElementById('statTotalTodos').textContent   = stats.total_todos    ?? '—';
  } catch(err){
    alert('Gagal memuat statistik: ' + err.message);
  }
}

async function doSignIn(){
  const email = document.getElementById('authEmail').value.trim().toLowerCase();
  const pass = document.getElementById('authPassword').value;
  try{ await Auth.signIn(email, pass); }
  catch(err){ document.getElementById('authError').textContent = err.message; }
}
async function doSignUp(){
  const email = document.getElementById('authEmail').value.trim().toLowerCase();
  const pass = document.getElementById('authPassword').value;
  const name = document.getElementById('authName').value.trim() || 'Penulis Baru';
  try{
    await Auth.signUp(email, pass, name);
    document.getElementById('authError').style.color = 'var(--sage)';
    document.getElementById('authError').textContent = 'Akun dibuat! Silakan login.';
  }
  catch(err){ document.getElementById('authError').textContent = err.message; }
}
async function doSignOut(){ await Auth.signOut(); }

/* ===================== initial render ===================== */
renderLetterList();
renderTodos();
renderJournal();