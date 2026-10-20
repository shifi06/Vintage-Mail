// Navigation tab buttons (Beranda, Ruang User, Panel Admin)
document.querySelectorAll('.role-btn[data-page]').forEach(btn => {
  btn.addEventListener('click', () => {
    const targetPage = btn.dataset.page;
    document.querySelectorAll('.role-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    const targetEl = document.getElementById('page-' + targetPage);
    if (targetEl) targetEl.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
});

// Helper to open Ruang User from cards on Beranda
function openUserView(view) {
  document.querySelectorAll('.role-btn').forEach(b => b.classList.toggle('active', b.dataset.page === 'user'));
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === 'page-user'));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Envelope click reveal demo on Beranda
const envDemo = document.getElementById('envelopeDemo');
if (envDemo) {
  envDemo.addEventListener('click', function () {
    this.classList.toggle('open');
    setTimeout(checkScrollOverflow, 850);
  });
}

function checkScrollOverflow() {
  const zone = document.getElementById('scrollTextZone');
  const fade = document.getElementById('scrollFade');
  const hint = document.getElementById('scrollHint');
  if (!zone) return;
  const hasOverflow = zone.scrollHeight > zone.clientHeight + 4;
  if (!hasOverflow) return;
  function update() {
    const atTop = zone.scrollTop <= 2;
    const nearBottom = zone.scrollTop + zone.clientHeight >= zone.scrollHeight - 6;
    const show = !atTop && !nearBottom;
    if (fade) fade.classList.toggle('show', show);
    if (hint) hint.classList.toggle('show', show);
  }
  update();
  zone.addEventListener('scroll', update);
}
