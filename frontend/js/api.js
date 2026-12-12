// ============================================================
// Vintage Mail — Lapisan API (Supabase)
// ------------------------------------------------------------
// Semua akses data lewat sini. Dirancang "capability aware":
// kalau migrasi v2 / Edge Function belum dipasang, otomatis jatuh ke
// perilaku lama (v1) tanpa error di UI.
// ============================================================

function isMissingFn(error) {
  if (!error) return false;
  const code = String(error.code || '');
  if (code === 'PGRST202' || code === '42883' || code === 'PGRST203') return true;
  return /could not find the function|function .* does not exist|schema cache/i.test(error.message || '');
}

const DB = {
  caps: {
    schema: 1,
    replies: false,
    reactions: false,
    sender_name: false,
    token_lifecycle: false,
    scheduled: false,
    attachments: false,
    search: false,
    admin: false,
    rate_limit: false,
    storage_bucket: null,
  },
  lastTotal: 0,
  _ready: false,

  async init() {
    if (DB._ready) return DB.caps;
    if (typeof supabaseClient === 'undefined') return DB.caps;
    try {
      const { data, error } = await supabaseClient.rpc('app_capabilities');
      if (!error && data && typeof data === 'object') {
        DB.caps = Object.assign({}, DB.caps, data);
      }
    } catch (e) { /* offline / belum login — tetap pakai default v1 */ }
    DB._ready = true;
    return DB.caps;
  },

  has(feature) {
    return !!DB.caps[feature];
  },

  requireLogin: async function () {
    const user = await Auth.getCurrentUser();
    if (!user) throw new Error('Kamu harus login dulu.');
    return user;
  },

  // ---------------- SURAT ----------------

  createLetter: async function ({
    recipientName, recipientEmail, subject, body,
    paperStyle, prangkoImg, waxImg, sendMethod,
    tokenExpiresAt, maxReads, scheduledAt, attachment,
  }) {
    const user = await DB.requireLogin();
    const payload = {
      sender_id: user.id,
      recipient_name: Validate.text(recipientName, 120) || 'Seseorang',
      body: Validate.multiline(body, VM_CONFIG.maxLetterLength),
      paper_style: ['scroll', 'classic', 'rose', 'pink', 'ink'].includes(paperStyle) ? paperStyle : 'scroll',
      prangko_img: Validate.safeImg(prangkoImg) || null,
      wax_img: Validate.safeImg(waxImg) || null,
      send_method: sendMethod === 'qr' ? 'qr' : 'link',
    };
    if (!payload.body) throw new Error('Isi surat tidak boleh kosong.');

    if (DB.has('sender_name')) {
      const email = Validate.email(recipientEmail);
      if (email) payload.recipient_email = email;
      const subj = Validate.text(subject, 160);
      if (subj) payload.subject = subj;
      if (tokenExpiresAt) payload.token_expires_at = tokenExpiresAt;
      if (maxReads != null) payload.max_reads = Validate.int(maxReads, { min: 1, max: 1000, fallback: null });
      if (scheduledAt) payload.scheduled_at = scheduledAt;
      if (attachment && attachment.url) {
        payload.attachment_url = Validate.safeUrl(attachment.url);
        payload.attachment_name = Validate.text(attachment.name, 200);
        payload.attachment_type = Validate.text(attachment.type, 100);
        payload.attachment_size = Validate.int(attachment.size, { min: 0, fallback: null });
      }
    }

    const { data, error } = await supabaseClient
      .from('letters')
      .insert(payload)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  // Link memakai fragment (#t=...): token tidak pernah dikirim ke server,
  // tidak tercatat di log akses/CDN, dan tidak bocor lewat Referer.
  buildLetterLink: function (publicToken) {
    return VM_CONFIG.appBaseUrl + VM_CONFIG.readPage + '#t=' + encodeURIComponent(publicToken);
  },

  /**
   * Ambil daftar surat milik pengguna.
   * @returns {Promise<Array>} (DB.lastTotal berisi total sebenarnya)
   */
  listLetters: async function ({ search = '', from = null, to = null, limit = 50, offset = 0 } = {}) {
    const user = await DB.requireLogin();
    const q = Validate.text(search, 80);

    if (DB.has('search')) {
      const { data, error } = await supabaseClient.rpc('search_letters', {
        p_q: q,
        p_from: Validate.isoDate(from),
        p_to: Validate.isoDate(to),
        p_limit: Validate.int(limit, { min: 1, max: 100, fallback: 50 }),
        p_offset: Validate.int(offset, { min: 0, fallback: 0 }),
      });
      if (!error && data) {
        DB.lastTotal = Number(data.total) || 0;
        return data.items || [];
      }
      if (error && !isMissingFn(error)) throw error;
    }

    let query = supabaseClient
      .from('letters')
      .select('*', { count: 'exact' })
      .eq('sender_id', user.id)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (from) query = query.gte('created_at', from + 'T00:00:00');
    if (to) query = query.lte('created_at', to + 'T23:59:59');
    if (q) {
      const safe = q.replace(/[,()*%\\]/g, ' ').trim();
      if (safe) {
        query = query.or(
          'recipient_name.ilike.%' + safe + '%,body.ilike.%' + safe + '%,subject.ilike.%' + safe + '%'
        );
      }
    }

    const { data, error, count } = await query;
    if (error) throw error;
    DB.lastTotal = count == null ? (data || []).length : count;
    return data || [];
  },

  updateLetter: async function (id, patch = {}) {
    const user = await DB.requireLogin();
    const allowed = {};
    if (patch.subject !== undefined) allowed.subject = Validate.text(patch.subject, 160);
    if (patch.recipientName !== undefined) allowed.recipient_name = Validate.text(patch.recipientName, 120) || 'Seseorang';
    if (patch.recipientEmail !== undefined) allowed.recipient_email = Validate.email(patch.recipientEmail) || null;
    if (patch.tokenExpiresAt !== undefined) allowed.token_expires_at = patch.tokenExpiresAt || null;
    if (patch.maxReads !== undefined) allowed.max_reads = Validate.int(patch.maxReads, { min: 1, max: 1000, fallback: null });
    const { error } = await supabaseClient
      .from('letters')
      .update(allowed)
      .eq('id', id)
      .eq('sender_id', user.id);
    if (error) throw error;
  },

  revokeLetter: async function (id) {
    const user = await DB.requireLogin();
    const { error } = await supabaseClient
      .from('letters')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', id)
      .eq('sender_id', user.id);
    if (error) throw error;
  },

  deleteLetter: async function (id) {
    const user = await DB.requireLogin();
    const { error } = await supabaseClient
      .from('letters')
      .delete()
      .eq('id', id)
      .eq('sender_id', user.id);
    if (error) throw error;
  },

  // ---------------- PENERIMA (tanpa akun) ----------------

  /**
   * @returns {Promise<{letter?:object, replies?:Array, error?:string}>}
   */
  getPublicLetter: async function (token) {
    if (!token) return { error: 'not_found' };

    const { data, error } = await supabaseClient.rpc('get_letter_by_token_v2', { p_token: token });
    if (!error && data) return data;
    if (error && !isMissingFn(error)) throw error;

    // Fallback v1
    const { data: rows, error: e2 } = await supabaseClient.rpc('get_letter_by_token', { p_token: token });
    if (e2) throw e2;
    if (!rows || rows.length === 0) return { error: 'not_found' };
    const l = rows[0];
    return {
      letter: Object.assign({}, l, {
        sender_name: null,
        read_count: l.status === 'read' ? 1 : 0,
        token_expires_at: null,
        scheduled_at: null,
      }),
      replies: l.reply
        ? [{ author_kind: 'recipient', body: l.reply, reaction: l.reaction, created_at: l.replied_at || l.created_at }]
        : [],
    };
  },

  letterAction: async function (token, action, { body = null, reaction = null } = {}) {
    if (!['read', 'reply', 'react'].includes(action)) throw new Error('Aksi tidak dikenal.');

    const { data, error } = await supabaseClient.rpc('letter_action_v2', {
      p_token: token,
      p_action: action,
      p_body: body,
      p_reaction: reaction,
    });
    if (!error && data) return data;
    if (error && !isMissingFn(error)) throw error;

    // Fallback v1
    if (action === 'read') {
      const { error: e } = await supabaseClient.rpc('mark_letter_read', { p_token: token });
      if (e) throw e;
      return { ok: true };
    }
    const { error: e } = await supabaseClient.rpc('reply_to_letter', {
      p_token: token,
      p_reply: action === 'reply' ? body : null,
      p_reaction: action === 'react' ? reaction : null,
    });
    if (e) throw e;
    return { ok: true };
  },

  // ---------------- NOTIFIKASI ----------------

  listNotifications: async function (limit = 20) {
    await DB.requireLogin();
    if (!DB.has('replies')) return [];
    const { data, error } = await supabaseClient
      .from('notifications')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(Validate.int(limit, { min: 1, max: 100, fallback: 20 }));
    if (error) {
      if (isMissingFn(error)) return [];
      throw error;
    }
    return data || [];
  },

  markNotificationRead: async function (id) {
    await DB.requireLogin();
    const { error } = await supabaseClient
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', id);
    if (error && !isMissingFn(error)) throw error;
  },

  // ---------------- TODO ----------------

  addTodo: async function ({ text, category, dueDate }) {
    const user = await DB.requireLogin();
    const payload = {
      user_id: user.id,
      text: Validate.text(text, 300),
      category: Validate.text(category, 40) || 'Lainnya',
      due_date: Validate.isoDate(dueDate) || new Date().toISOString().slice(0, 10),
    };
    if (!payload.text) throw new Error('Aktivitas tidak boleh kosong.');
    const { data, error } = await supabaseClient.from('todos').insert(payload).select().single();
    if (error) throw error;
    return data;
  },

  listTodos: async function ({ search = '', from = null, to = null, limit = 200, offset = 0 } = {}) {
    const user = await DB.requireLogin();
    const q = Validate.text(search, 80);

    if (DB.has('search')) {
      const { data, error } = await supabaseClient.rpc('search_todos', {
        p_q: q,
        p_from: Validate.isoDate(from),
        p_to: Validate.isoDate(to),
        p_limit: Validate.int(limit, { min: 1, max: 200, fallback: 50 }),
        p_offset: Validate.int(offset, { min: 0, fallback: 0 }),
      });
      if (!error && data) return data.items || [];
      if (error && !isMissingFn(error)) throw error;
    }

    let query = supabaseClient
      .from('todos')
      .select('*')
      .eq('user_id', user.id)
      .order('due_date', { ascending: false })
      .limit(limit);
    if (from) query = query.gte('due_date', from);
    if (to) query = query.lte('due_date', to);
    if (q) {
      const safe = q.replace(/[,()*%\\]/g, ' ').trim();
      if (safe) query = query.ilike('text', '%' + safe + '%');
    }
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  },

  toggleTodo: async function (id, done) {
    const { error } = await supabaseClient.from('todos').update({ done: !!done }).eq('id', id);
    if (error) throw error;
  },

  deleteTodo: async function (id) {
    const { error } = await supabaseClient.from('todos').delete().eq('id', id);
    if (error) throw error;
  },

  // ---------------- JURNAL ----------------

  addJournalEntry: async function ({ entryDate, body }) {
    const user = await DB.requireLogin();
    const payload = {
      user_id: user.id,
      entry_date: Validate.isoDate(entryDate) || new Date().toISOString().slice(0, 10),
      body: Validate.multiline(body, 10000),
    };
    if (!payload.body) throw new Error('Cerita tidak boleh kosong.');
    const { data, error } = await supabaseClient.from('journal_entries').insert(payload).select().single();
    if (error) throw error;
    return data;
  },

  listJournalEntries: async function ({ search = '', from = null, to = null, limit = 500, offset = 0 } = {}) {
    const user = await DB.requireLogin();
    const q = Validate.text(search, 80);

    if (DB.has('search')) {
      const { data, error } = await supabaseClient.rpc('search_journal', {
        p_q: q,
        p_from: Validate.isoDate(from),
        p_to: Validate.isoDate(to),
        p_limit: Validate.int(limit, { min: 1, max: 200, fallback: 50 }),
        p_offset: Validate.int(offset, { min: 0, fallback: 0 }),
      });
      if (!error && data) return data.items || [];
      if (error && !isMissingFn(error)) throw error;
    }

    let query = supabaseClient
      .from('journal_entries')
      .select('*')
      .eq('user_id', user.id)
      .order('entry_date', { ascending: false })
      .limit(limit);
    if (from) query = query.gte('entry_date', from);
    if (to) query = query.lte('entry_date', to);
    if (q) {
      const safe = q.replace(/[,()*%\\]/g, ' ').trim();
      if (safe) query = query.ilike('body', '%' + safe + '%');
    }
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  },

  deleteJournalEntry: async function (id) {
    const { error } = await supabaseClient.from('journal_entries').delete().eq('id', id);
    if (error) throw error;
  },

  // ---------------- LAMPIRAN ----------------

  uploadAttachment: async function (file) {
    const user = await DB.requireLogin();
    if (!DB.has('attachments')) {
      throw new Error('Lampiran belum aktif di server (migrasi v2 belum dipasang).');
    }
    if (!file) throw new Error('Pilih file dulu.');
    if (file.size > VM_CONFIG.maxAttachmentBytes) {
      throw new Error('Ukuran file maksimal 5 MB.');
    }
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      throw new Error('Format harus PNG, JPG, WEBP, atau PDF.');
    }
    const cleanName = (file.name || 'lampiran')
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'lampiran';
    const uid = (window.crypto && crypto.randomUUID)
      ? crypto.randomUUID()
      : Date.now().toString(36) + '-' + Math.random().toString(16).slice(2);
    const path = user.id + '/' + uid + '-' + cleanName;

    const { error } = await supabaseClient.storage
      .from(DB.caps.storage_bucket || 'letter-assets')
      .upload(path, file, { cacheControl: '3600', upsert: false, contentType: file.type });
    if (error) throw error;

    const { data } = supabaseClient.storage
      .from(DB.caps.storage_bucket || 'letter-assets')
      .getPublicUrl(path);

    return {
      url: data.publicUrl,
      name: file.name,
      type: file.type,
      size: file.size,
      path,
    };
  },

  // ---------------- ADMIN ----------------

  _requireAdmin: async function () {
    await DB.requireLogin();
    if (!DB.has('admin')) {
      throw new Error('Fitur admin belum aktif di server (migrasi v2 belum dipasang).');
    }
  },

  getAdminStats: async function () {
    await DB._requireAdmin();
    const { data, error } = await supabaseClient.rpc('get_admin_stats');
    if (error) throw error;
    return data;
  },

  adminListUsers: async function ({ search = '', limit = 50, offset = 0 } = {}) {
    await DB._requireAdmin();
    const { data, error } = await supabaseClient.rpc('admin_list_users', {
      p_q: Validate.text(search, 80),
      p_limit: Validate.int(limit, { min: 1, max: 200, fallback: 50 }),
      p_offset: Validate.int(offset, { min: 0, fallback: 0 }),
    });
    if (error) throw error;
    return data || { total: 0, items: [] };
  },

  adminSetRole: async function (userId, role) {
    await DB._requireAdmin();
    const { data, error } = await supabaseClient.rpc('admin_set_role', { p_user: userId, p_role: role });
    if (error) throw error;
    return data;
  },

  adminSetBanned: async function (userId, banned) {
    await DB._requireAdmin();
    const { data, error } = await supabaseClient.rpc('admin_set_banned', { p_user: userId, p_banned: !!banned });
    if (error) throw error;
    return data;
  },

  adminListLetters: async function ({ search = '', limit = 50, offset = 0 } = {}) {
    await DB._requireAdmin();
    const { data, error } = await supabaseClient.rpc('admin_list_letters', {
      p_q: Validate.text(search, 80),
      p_limit: Validate.int(limit, { min: 1, max: 200, fallback: 50 }),
      p_offset: Validate.int(offset, { min: 0, fallback: 0 }),
    });
    if (error) throw error;
    return data || { total: 0, items: [] };
  },

  adminDeleteLetter: async function (id) {
    await DB._requireAdmin();
    const { data, error } = await supabaseClient.rpc('admin_delete_letter', { p_id: id });
    if (error) throw error;
    return data;
  },
};

window.DB = DB;
