// ============================================================
// Vintage Mail — API layer (ganti localStorage lama jadi Supabase)
// ============================================================
const DB = {

requireLogin: function() {
  return Auth.getCurrentUser().then(user => {
    if (!user) throw new Error("Kamu harus login dulu.");
    return user;
  });
},

createLetter: async function({ recipientName, body, paperStyle, prangkoImg, waxImg, sendMethod }) {
  const user = await DB.requireLogin();
  const { data, error } = await supabaseClient
    .from("letters")
    .insert({
      sender_id: user.id,
      recipient_name: recipientName || "Seseorang",
      body,
      paper_style: paperStyle,
      prangko_img: prangkoImg || null,
      wax_img: waxImg || null,
      send_method: sendMethod,
    })
    .select()
    .single();
  if (error) throw error;
  return data;
},

buildLetterLink: function(publicToken) {
  let origin = window.location.origin;
  // Jika dibuka lewat 127.0.0.1 / localhost di PC, otomatis konversi ke IP Wi-Fi PC (10.144.232.1)
  // agar QR Code & Link bisa langsung dibuka dari HP tanpa error connection refused.
  if (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost') {
    origin = origin.replace(window.location.hostname, '10.144.232.1');
  }
  const basePath = window.location.pathname.replace(/index\.html$/, '');
  return `${origin}${basePath}${basePath.endsWith('/') ? '' : '/'}read.html?t=${publicToken}`;
},

listLetters: async function({ search = "", from = null, to = null } = {}) {
  const user = await DB.requireLogin();
  let query = supabaseClient
    .from("letters")
    .select("*")
    .eq("sender_id", user.id)
    .order("created_at", { ascending: false });
  if (from) query = query.gte("created_at", from);
  if (to) query = query.lte("created_at", to + "T23:59:59");
  if (search) query = query.or(`recipient_name.ilike.%${search}%,body.ilike.%${search}%`);
  const { data, error } = await query;
  if (error) throw error;
  return data;
},

addTodo: async function({ text, category, dueDate }) {
  const user = await DB.requireLogin();
  const { data, error } = await supabaseClient
    .from("todos")
    .insert({ user_id: user.id, text, category, due_date: dueDate })
    .select()
    .single();
  if (error) throw error;
  return data;
},

listTodos: async function({ search = "", from = null, to = null } = {}) {
  const user = await DB.requireLogin();
  let query = supabaseClient
    .from("todos")
    .select("*")
    .eq("user_id", user.id)
    .order("due_date", { ascending: false });
  if (from) query = query.gte("due_date", from);
  if (to) query = query.lte("due_date", to);
  if (search) query = query.ilike("text", `%${search}%`);
  const { data, error } = await query;
  if (error) throw error;
  return data;
},

toggleTodo: async function(id, done) {
  const { error } = await supabaseClient.from("todos").update({ done }).eq("id", id);
  if (error) throw error;
},

deleteTodo: async function(id) {
  const { error } = await supabaseClient.from("todos").delete().eq("id", id);
  if (error) throw error;
},

addJournalEntry: async function({ entryDate, body }) {
  const user = await DB.requireLogin();
  const { data, error } = await supabaseClient
    .from("journal_entries")
    .insert({ user_id: user.id, entry_date: entryDate, body })
    .select()
    .single();
  if (error) throw error;
  return data;
},

listJournalEntries: async function({ search = "", from = null, to = null } = {}) {
  const user = await DB.requireLogin();
  let query = supabaseClient
    .from("journal_entries")
    .select("*")
    .eq("user_id", user.id)
    .order("entry_date", { ascending: false });
  if (from) query = query.gte("entry_date", from);
  if (to) query = query.lte("entry_date", to);
  if (search) query = query.ilike("body", `%${search}%`);
  const { data, error } = await query;
  if (error) throw error;
  return data;
},

getAdminStats: async function() {
  await DB.requireLogin();
  const { data, error } = await supabaseClient.rpc("get_admin_stats");
  if (error) throw error;
  return data;
},

};
