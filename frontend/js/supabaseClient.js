// ============================================================
// Vintage Mail — Koneksi ke Supabase
// ------------------------------------------------------------
// URL & key diambil dari js/config.js (VM_CONFIG). Jangan hardcode
// di file lain. Butuh config.js dimuat lebih dulu.
// ============================================================

(function () {
  const cfg = window.VM_CONFIG;

  const SUPABASE_URL =
    (cfg && cfg.supabaseUrl) || 'https://ttfdkvcsktxpbevosoqn.supabase.co';
  const SUPABASE_ANON_KEY =
    (cfg && cfg.supabaseAnonKey) || 'sb_publishable_QBTTNI_IwPzFOBurxSCsBg_BBS4RG2T';

  // Catatan: variabel dinamai "supabaseClient" (bukan "supabase") supaya
  // tidak bentrok dengan objek library global.
  window.supabaseClient = null;

  if (typeof window.supabase === 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        if (typeof window.supabase === 'undefined' && window.UI) {
          window.UI.error('Gagal memuat library Supabase. Cek koneksi internet lalu refresh.');
        }
      });
    }
    return;
  }

  const { createClient } = window.supabase;
  window.supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
})();
