// ============================================================
// Vintage Mail — Auth (login / daftar / reset / profil)
// ------------------------------------------------------------
// Penerima surat TIDAK butuh akun. Akun hanya untuk penulis.
// ============================================================

const Auth = {

  currentUser: null,
  currentProfile: null,

  _ready() {
    if (typeof supabaseClient === 'undefined' || !supabaseClient) {
      throw new Error(
        'Belum konek ke Supabase. Cek koneksi internet lalu muat ulang halaman.'
      );
    }
  },

  async signUp(email, password, displayName) {
    Auth._ready();
    const cleanEmail = Validate.email(email);
    if (!cleanEmail) throw new Error('Format email tidak valid.');
    const pw = Validate.password(password);
    if (!pw.ok) throw new Error(pw.message);

    const { data, error } = await supabaseClient.auth.signUp({
      email: cleanEmail,
      password: pw.value,
      options: {
        data: { display_name: Validate.text(displayName, 60) || 'Penulis Baru' },
        emailRedirectTo: VM_CONFIG.appBaseUrl + 'index.html',
      },
    });
    if (error) throw error;
    return data;
  },

  async signIn(email, password) {
    Auth._ready();
    const cleanEmail = Validate.email(email);
    if (!cleanEmail) throw new Error('Format email tidak valid.');
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: cleanEmail,
      password: String(password || ''),
    });
    if (error) throw error;
    return data;
  },

  async signOut() {
    Auth.currentUser = null;
    Auth.currentProfile = null;
    if (typeof supabaseClient === 'undefined' || !supabaseClient) return;
    const { error } = await supabaseClient.auth.signOut();
    if (error) throw error;
  },

  async sendPasswordReset(email) {
    Auth._ready();
    const cleanEmail = Validate.email(email);
    if (!cleanEmail) throw new Error('Isi email dulu untuk kirim link reset.');
    const { error } = await supabaseClient.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: VM_CONFIG.appBaseUrl + 'index.html?mode=reset',
    });
    if (error) throw error;
  },

  async updatePassword(newPassword) {
    Auth._ready();
    const pw = Validate.password(newPassword);
    if (!pw.ok) throw new Error(pw.message);
    const { error } = await supabaseClient.auth.updateUser({ password: pw.value });
    if (error) throw error;
  },

  async updateProfile({ displayName }) {
    Auth._ready();
    const user = await Auth.getCurrentUser();
    if (!user) throw new Error('Kamu harus login dulu.');
    const name = Validate.text(displayName, 60);
    if (!name) throw new Error('Nama tidak boleh kosong.');
    const { error } = await supabaseClient
      .from('profiles')
      .update({ display_name: name })
      .eq('id', user.id);
    if (error) throw error;
    const { error: metaErr } = await supabaseClient.auth.updateUser({
      data: { display_name: name },
    });
    if (metaErr) { /* metadata opsional */ }
    Auth.currentProfile = Object.assign({}, Auth.currentProfile, { display_name: name });
    return Auth.currentProfile;
  },

  async deleteAccount() {
    Auth._ready();
    const user = await Auth.getCurrentUser();
    if (!user) throw new Error('Kamu harus login dulu.');
    const { data, error } = await supabaseClient.functions.invoke('account-delete', {
      body: { confirm: 'DELETE' },
    });
    if (error) {
      throw new Error(
        'Penghapusan akun butuh Edge Function "account-delete" yang sudah di-deploy. ' +
        'Lihat docs/deploy.md. Detail: ' + (error.message || error)
      );
    }
    return data;
  },

  async getCurrentUser() {
    if (typeof supabaseClient === 'undefined' || !supabaseClient) return null;
    try {
      const { data } = await supabaseClient.auth.getUser();
      Auth.currentUser = data && data.user ? data.user : null;
      return Auth.currentUser;
    } catch (e) {
      return null;
    }
  },

  async getProfile() {
    if (typeof supabaseClient === 'undefined' || !supabaseClient) return null;
    try {
      const user = await Auth.getCurrentUser();
      if (!user) {
        Auth.currentProfile = null;
        return null;
      }
      const { data, error } = await supabaseClient
        .from('profiles')
        .select('id, display_name, role, banned')
        .eq('id', user.id)
        .maybeSingle();

      if (error || !data) {
        Auth.currentProfile = {
          id: user.id,
          display_name: user.user_metadata && user.user_metadata.display_name
            ? user.user_metadata.display_name
            : 'Penulis',
          role: 'user',
          banned: false,
        };
      } else {
        Auth.currentProfile = data;
      }
      return Auth.currentProfile;
    } catch (e) {
      Auth.currentProfile = null;
      return null;
    }
  },

  isAdmin() {
    return !!(Auth.currentProfile && Auth.currentProfile.role === 'admin');
  },

  isBanned() {
    return !!(Auth.currentProfile && Auth.currentProfile.banned);
  },

  onAuthChange(callback) {
    if (typeof supabaseClient === 'undefined' || !supabaseClient) {
      callback(null, null);
      return;
    }
    supabaseClient.auth.onAuthStateChange(async (event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        try { window.dispatchEvent(new CustomEvent('vm:password-recovery')); } catch (e) {}
      }
      if (session && session.user) {
        const profile = await Auth.getProfile();
        callback(session.user, profile);
      } else {
        Auth.currentUser = null;
        Auth.currentProfile = null;
        callback(null, null);
      }
    });
  },
};

window.Auth = Auth;
