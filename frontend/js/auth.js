// ============================================================
// Vintage Mail — Fungsi Login / Daftar Akun (buat si penulis surat)
// ============================================================
// Penerima surat TIDAK butuh akun sama sekali -- mereka buka surat
// cukup lewat link/QR (lihat read.html). Login cuma dibutuhin buat
// orang yang MAU NULIS surat / punya jurnal & todo sendiri.
// ============================================================

const Auth = {

  _checkReady: function() {
    if (typeof supabaseClient === "undefined") {
      throw new Error("Belum konek ke Supabase. Cek: 1) SUPABASE_URL & ANON_KEY udah diisi bener di supabaseClient.js, 2) koneksi internet aktif.");
    }
  },

  signUp: async function(email, password, displayName) {
    Auth._checkReady();
    const { data, error } = await supabaseClient.auth.signUp({
      email, password,
      options: { data: { display_name: displayName } },
    });
    if (error) throw error;
    return data;
  },

  signIn: async function(email, password) {
    Auth._checkReady();
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  },

  currentProfile: null,

  signOut: async function() {
    Auth.currentProfile = null;
    const { error } = await supabaseClient.auth.signOut();
    if (error) throw error;
  },

  getCurrentUser: async function() {
    if (typeof supabaseClient === "undefined") return null;
    try {
      const res = await supabaseClient.auth.getUser();
      return (res && res.data && res.data.user) ? res.data.user : null;
    } catch (e) {
      return null;
    }
  },

  getProfile: async function() {
    if (typeof supabaseClient === "undefined") return null;
    try {
      const user = await Auth.getCurrentUser();
      if (!user) {
        Auth.currentProfile = null;
        return null;
      }
      const { data, error } = await supabaseClient
        .from("profiles")
        .select("id, display_name, role")
        .eq("id", user.id)
        .maybeSingle();
      if (error || !data) {
        Auth.currentProfile = { id: user.id, display_name: user.user_metadata?.display_name || 'Penulis', role: 'user' };
      } else {
        Auth.currentProfile = data;
      }
      return Auth.currentProfile;
    } catch(e) {
      Auth.currentProfile = null;
      return null;
    }
  },

  isAdmin: function() {
    return Auth.currentProfile && Auth.currentProfile.role === 'admin';
  },

  onAuthChange: function(callback) {
    if (typeof supabaseClient === "undefined") { callback(null, null); return; }
    supabaseClient.auth.onAuthStateChange(async (_event, session) => {
      if (session && session.user) {
        const profile = await Auth.getProfile();
        callback(session.user, profile);
      } else {
        Auth.currentProfile = null;
        callback(null, null);
      }
    });
  },

};
