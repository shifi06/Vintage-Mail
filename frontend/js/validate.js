// ============================================================
// Vintage Mail — Validasi & escaping
// ------------------------------------------------------------
// Semua data dari database / input pengguna WAJIB lewat sini sebelum
// ditempel ke innerHTML atau atribut. Tidak ada pengecualian.
// ============================================================

const Validate = {
  // Teks -> aman untuk innerHTML (text node).
  esc(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  // Teks -> aman untuk nilai atribut (selalu pakai tanda kutip ganda).
  escAttr(value) {
    return Validate.esc(value).replace(/`/g, '&#96;');
  },

  // Hanya URL http(s) / relatif yang diizinkan.
  safeUrl(value) {
    if (!value) return '';
    const v = String(value).trim();
    if (/^(https?:)?\/\//i.test(v)) return v;
    if (/^\/[^/]/.test(v)) return v;
    if (/^\.\//.test(v)) return v;
    if (/^assets\//i.test(v)) return v;
    return '';
  },

  // Gambar: aset lokal, storage Supabase, atau data-URI raster tertentu.
  // SVG sengaja ditolak (bisa menyimpan script).
  safeImg(value) {
    if (!value) return '';
    const v = String(value).trim();
    if (/^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(v)) return v;
    if (/^assets\//i.test(v)) return v;
    if (/^https:\/\/[^\s"'<>]+$/i.test(v)) return v;
    return '';
  },

  // Normalkan teks pendek (nama, subjek, kategori).
  text(value, max = 200) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/\s+/g, ' ').trim().slice(0, max);
  },

  // Isi surat / jurnal: pertahankan baris baru, batasi panjang.
  multiline(value, max = 10000) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/\r\n?/g, '\n').slice(0, max).trim();
  },

  email(value) {
    const v = String(value || '').trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? v : '';
  },

  password(value) {
    const v = String(value || '');
    if (v.length < 8) return { ok: false, message: 'Password minimal 8 karakter.' };
    if (!/[a-zA-Z]/.test(v) || !/[0-9]/.test(v)) {
      return { ok: false, message: 'Password harus mengandung huruf dan angka.' };
    }
    return { ok: true, value: v };
  },

  isoDate(value) {
    const v = String(value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
    const d = new Date(v + 'T00:00:00');
    return isNaN(d.getTime()) ? null : v;
  },

  isoDateTime(value) {
    if (!value) return null;
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d.toISOString();
  },

  int(value, { min = -Infinity, max = Infinity, fallback = null } = {}) {
    const n = parseInt(value, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(Math.max(n, min), max);
  },

  clampText(value, max) {
    return Validate.multiline(value, max);
  },

  debounce(fn, wait = 300) {
    let t;
    return function (...args) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), wait);
    };
  },

  // tanggal ISO -> "12 Des 2026"
  formatDate(value) {
    const d = new Date(value);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  },

  formatDateTime(value) {
    const d = new Date(value);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleString('id-ID', {
      day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  },

  // "4 menit lalu"
  timeAgo(value) {
    const d = new Date(value);
    if (isNaN(d.getTime())) return '—';
    const diff = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diff < 60) return 'baru saja';
    if (diff < 3600) return Math.floor(diff / 60) + ' menit lalu';
    if (diff < 86400) return Math.floor(diff / 3600) + ' jam lalu';
    if (diff < 2592000) return Math.floor(diff / 86400) + ' hari lalu';
    return Validate.formatDate(value);
  },
};

window.Validate = Validate;
