// ============================================================
// Vintage Mail — UI helpers (toast, dialog, tombol sibuk)
// ============================================================

const UI = {
  _toastHost: null,

  _host() {
    if (UI._toastHost && document.body.contains(UI._toastHost)) return UI._toastHost;
    const el = document.createElement('div');
    el.className = 'vm-toasts';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
    UI._toastHost = el;
    return el;
  },

  toast(message, type = 'info', timeout = 3800) {
    const host = UI._host();
    const el = document.createElement('div');
    el.className = 'vm-toast vm-toast-' + type;
    el.textContent = Validate.text(message, 400);
    host.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    const remove = () => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 250);
    };
    setTimeout(remove, timeout);
    el.addEventListener('click', remove);
    return el;
  },

  ok(msg) { return UI.toast(msg, 'ok'); },
  error(msg) { return UI.toast(msg, 'error', 5200); },
  warn(msg) { return UI.toast(msg, 'warn', 4600); },

  // Dialog konfirmasi berbasis promise (pengganti confirm()).
  confirm(message, { title = 'Konfirmasi', okLabel = 'Ya', cancelLabel = 'Batal' } = {}) {
    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'view-modal show vm-confirm';
      backdrop.innerHTML = `
        <div class="view-modal-inner" style="max-width:360px; position:relative;">
          <h3 style="font-family:'Fraunces',serif; font-style:italic; margin-bottom:10px;">${Validate.esc(title)}</h3>
          <p style="font-size:0.95rem; color:var(--ink-soft); margin-bottom:18px;">${Validate.esc(message)}</p>
          <div style="display:flex; gap:10px;">
            <button class="wbtn ghost" data-act="cancel" style="flex:1;">${Validate.esc(cancelLabel)}</button>
            <button class="wbtn" data-act="ok" style="flex:1;">${Validate.esc(okLabel)}</button>
          </div>
        </div>`;
      document.body.appendChild(backdrop);
      const finish = (val) => {
        backdrop.classList.remove('show');
        setTimeout(() => backdrop.remove(), 200);
        resolve(val);
      };
      backdrop.querySelector('[data-act="ok"]').addEventListener('click', () => finish(true));
      backdrop.querySelector('[data-act="cancel"]').addEventListener('click', () => finish(false));
      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) finish(false); });
      document.addEventListener('keydown', function onKey(e) {
        if (e.key === 'Escape') { document.removeEventListener('keydown', onKey); finish(false); }
      });
    });
  },

  busy(btn, isBusy, busyLabel = 'Memproses…') {
    if (!btn) return;
    if (isBusy) {
      btn.dataset.prevText = btn.dataset.prevText || btn.textContent;
      btn.disabled = true;
      btn.textContent = busyLabel;
    } else {
      btn.disabled = false;
      if (btn.dataset.prevText) btn.textContent = btn.dataset.prevText;
      delete btn.dataset.prevText;
    }
  },

  skeleton(container, rows = 3) {
    if (!container) return;
    container.innerHTML = Array.from({ length: rows })
      .map(() => '<div class="vm-skeleton"></div>')
      .join('');
  },
};

window.UI = UI;
