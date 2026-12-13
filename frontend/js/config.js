// ============================================================
// Vintage Mail — Konfigurasi runtime
// ------------------------------------------------------------
// Satu-satunya tempat untuk URL & key Supabase.
// Semua file lain mengambil nilai dari sini (jangan hardcode ulang).
//
// Bisa dioverride tanpa ubah source, lewat <meta> di <head>:
//   <meta name="vm-supabase-url"  content="https://xxx.supabase.co">
//   <meta name="vm-supabase-key"  content="sb_publishable_...">
//   <meta name="vm-functions-url" content="https://xxx.supabase.co/functions/v1">
//
// PENTING: file ini hanya boleh berisi URL publik + anon (publishable) key.
// JANGAN pernah menaruh service role key, RESEND_API_KEY, atau CRON_SECRET
// di sini — semuanya hanya hidup sebagai secret Edge Functions.
// Nilai default di bawah menunjuk project produksi vintage-mail; tetap bisa
// dioverride lewat <meta> (mis. untuk staging) tanpa mengubah source.
// ============================================================

const VM_CONFIG = (function () {
  const meta = (name) => {
    const el = document.querySelector('meta[name="' + name + '"]');
    return el ? (el.getAttribute('content') || '').trim() : '';
  };

  const SUPABASE_URL =
    meta('vm-supabase-url') ||
    window.VM_SUPABASE_URL ||
    'https://ttfdkvcsktxpbevosoqn.supabase.co';

  const SUPABASE_ANON_KEY =
    meta('vm-supabase-key') ||
    window.VM_SUPABASE_ANON_KEY ||
    'sb_publishable_QBTTNI_IwPzFOBurxSCsBg_BBS4RG2T';

  // Base URL aplikasi (folder tempat index.html berada).
  const baseFromLocation = (() => {
    try {
      const u = new URL(window.location.href);
      // buang nama file (index.html / read.html / dll)
      let p = u.pathname.replace(/[^/]*$/, '');
      return u.origin + (p.endsWith('/') ? p : p + '/');
    } catch (e) {
      return '';
    }
  })();

  return {
    supabaseUrl: SUPABASE_URL.replace(/\/+$/, ''),
    supabaseAnonKey: SUPABASE_ANON_KEY,
    appBaseUrl: (meta('vm-app-url') || baseFromLocation).replace(/\/+$/, '') + '/',
    functionsUrl: (meta('vm-functions-url') || SUPABASE_URL.replace(/\/+$/, '') + '/functions/v1').replace(/\/+$/, ''),
    readPage: 'read.html',
    maxLetterLength: 2000,
    maxAttachmentBytes: 5 * 1024 * 1024,
    supportEmail: 'shifi.amaliazein06@gmail.com',
  };
})();

window.VM_CONFIG = VM_CONFIG;
