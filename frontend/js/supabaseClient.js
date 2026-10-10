// ============================================================
// Vintage Mail — Koneksi ke Supabase
// ============================================================
// GANTI 2 nilai di bawah ini pakai punya project Supabase lu sendiri.
// Ada di: Supabase Dashboard -> Project Settings -> API
//   - "Project URL"                 -> SUPABASE_URL
//   - "anon public" / "publishable" -> SUPABASE_ANON_KEY
// ============================================================
const SUPABASE_URL = "https://qhslirndrfysitvzjrnd.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_hKe6Qde4oGGafEW4ZifTSA_3C9l-PsN";

// PENTING: variabelnya dinamain "supabaseClient", BUKAN "supabase" --
// karena "supabase" itu udah dipake sama library-nya sendiri buat
// nyimpen fungsi createClient. Kalau dinamain sama, bakal tabrakan
// dan bikin .auth jadi undefined.
let supabaseClient;
if (typeof window.supabase === "undefined") {
  alert("Gagal muat library Supabase. Cek koneksi internet kamu, lalu refresh halaman ini.");
} else {
  const { createClient } = window.supabase;
  supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}
