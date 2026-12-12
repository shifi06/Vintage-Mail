# Arsitektur Vintage Mail

## 1. Peta lapisan

```
frontend/
  index.html          shell aplikasi (tulis surat, lemari, todo, jurnal, admin)
  read.html           halaman penerima (token di fragment #t=, fallback ?t=)
  js/config.js        VM_CONFIG — URL/kunci Supabase, bisa di-override <meta>
  js/supabaseClient.js klien supabase-js (persistSession, autoRefresh)
  js/validate.js      escaping, validasi, format tanggal  (tidak menyentuh DOM)
  js/ui.js            toast, modal konfirmasi, skeleton, busy-state
  js/auth.js          Auth — signUp/signIn/profil/hapus akun
  js/api.js           DB  — semua I/O data (RPC/REST) + fallback v1
  js/app.js           App — state + render + event handler
  sw.js / manifest    PWA shell

database/
  migrations/0001_vintage_mail_v2.sql   sumber kebenaran skema
  schema.sql                            hasil build (jangan diedit)
  tests/harness.sql                     stub auth/storage untuk Postgres polos
  tests/0001_v2.test.sql                43 assertion RLS/kontrak

supabase/functions/
  _shared/mod.ts      CORS, auth, validasi, rate limit, email
  health | letters | admin | account-delete | notify | cron
```

Aturan ketergantungan: `validate`/`ui` tidak boleh mengimpor `api`; `app.js`
adalah satu-satunya yang menyentuh DOM global; `api.js` tidak tahu DOM.

## 2. Model data

```
auth.users ──1:1── profiles ──1:1── settings
                     │
                     ├──1:N── letters ──1:N── letter_events
                     │            │
                     │            └──1:N── notifications
                     ├──1:N── todos
                     └──1:N── journal_entries

rate_limits(key, window_start, count)   -- tabel pendukung rate limit
schema_migrations(version, applied_at)  -- dipegang skrip migrasi
```

### Surat (`letters`)

| Kolom | Arti |
|---|---|
| `public_token` | UUID v4; satu-satunya kunci akses penerima |
| `status` | `sent` / `expired` (informasional, dicek bersama kolom lain) |
| `max_reads` / `read_count` | batas buka; `read_count` naik di RPC |
| `token_expires_at` | kedaluwarsa absolut |
| `revoked_at` | dicabut manual oleh pengirim/admin |
| `scheduled_at` / `delivery_status` | penjadwalan (`scheduled` → `sent`) |
| `reply`, `reaction`, `replied_at` | respons penerima (satu kali) |
| `attachment_*` | metadata lampiran opsional |

## 3. Alur kritis

### Membuat surat
`app.sealLetter()` → `DB.createLetter()` → `insert letters` (RLS: `sender_id = auth.uid()`
dan `can_write()`) → trigger `set_letter_sender_name` menimpa `sender_name` dari
profil → trigger `log_letter_created` mencatat `letter_events`.

### Membuka surat (anon)

Token dibaca dari **fragment** `read.html#t=<uuid>` (tidak dikirim ke server/CDN,
tidak bocor lewat Referer). Link lama `?t=` tetap diterima lalu dirapikan ke
fragment dengan `history.replaceState`.

`read.html` → `DB.getPublicLetter(token)` → RPC `get_letter_by_token_v2(token)`:
1. cari surat; jika tidak ada → `not_found` (tanpa membocorkan keberadaan);
2. cek `revoked_at` → `revoked`;
3. cek `token_expires_at` → `expired`;
4. cek `max_reads` → `exhausted`;
5. `consume_rate_limit('read:<ip>', 60, 3600)`;
6. naikkan `read_count`, isi `read_at` bila kosong, catat event `read`;
7. kembalikan payload **terbatas** (tanpa `sender_id`, `recipient_email`).

### Balas / reaksi
`letter_action_v2(token, action, reply, reaction)` → validasi status yang sama →
tulis `reply`/`reaction` sekali → trigger menulis `notifications` untuk pemilik.

### Notifikasi
Trigger database hanya **mengantre** (`status='queued'`). Pengiriman email
dilakukan `notify` (dipanggil `cron` atau manual dengan service role). Ini
memisahkan jalur tulis dari jalur email yang lambat/gagal.

## 4. Kontrak kapabilitas

Aplikasi bisa berjalan di atas skema v1 (mis. DB lama yang belum dimigrasi).

- `DB.init()` memanggil RPC `app_capabilities()`; hasilnya disimpan dan
  menentukan jalur mana yang dipakai.
- Bila RPC belum ada (`PGRST202` / `42883` / `PGRST203`), semua kapabilitas
  dianggap `false` dan kode memakai fallback v1 (mis. `select letters` langsung,
  pencarian di sisi klien, tanpa paginasi/search server).
- UI membaca `App.caps` untuk menyembunyikan fitur yang tak tersedia
  (badge status, pencarian server, statistik admin lanjutan).

## 5. Frontend: state & render

- `App` menyimpan `user`, `profile`, `caps`, `letters`, `todos`, `journal`.
- Render sepenuhnya via string HTML + `Validate.esc`/`escAttr`; **tidak ada**
  `innerHTML` dengan data mentah.
- ID elemen dinamis (mis. `linkOut`, `letterMore`, `statusLine`) dibuat saat
  render, sehingga tidak ada di HTML statis.
- Setiap aksi async dibungkus `UI.busy(el, fn)` agar tombol tidak dobel-klik.
- Navigasi halaman (`show('page')`) hanya men-toggle class; tidak ada router.

## 6. PWA

`sw.js` menyimpan shell (HTML/CSS/JS/ikon) dengan *cache-first*, dan
**melewati** semua request lintas-origin (Supabase/CDN) agar data sensitif
tidak pernah masuk cache. Navigasi memakai *network-first* dengan fallback
`index.html`.

## 7. Keputusan desain

| Keputusan | Alasan |
|---|---|
| Otorisasi di DB, bukan server | frontend statis, tanpa backend sendiri |
| UUID token, bukan JWT per surat | sederhana, bisa dicabut & dibatasi hitungan buka |
| `SECURITY DEFINER` + `search_path` dikunci | mencegah hijack fungsi |
| Rate limit di tabel, RPC atomik | konsisten antar jalur (RPC & Edge Function) |
| Migrasi non-destruktif | aman dijalankan di proyek yang sudah berisi data |
| Skema v1 tetap didukung | deploy bertahap tanpa memaksa migrasi serentak |
