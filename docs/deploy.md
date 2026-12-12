# Deploy Vintage Mail — Supabase + Vercel

Urutan lengkap dari nol sampai teruji. Ikuti berurutan; setiap langkah punya
cara verifikasi sendiri.

```
1. Buat project Supabase          → 2. Terapkan database/schema.sql
3. Deploy 6 Edge Functions        → 4. Bootstrap admin pertama
5. Import repo ke Vercel          → 6. Atur Auth Site URL + Redirect URLs
7. Uji end-to-end
```

Arsitektur singkat:

```
Browser ──► Vercel (frontend statis, vercel.json)
   │              └──► Supabase PostgREST/RPC (RLS) ──► Postgres
   │                                     └──► Storage (letter-assets)
   └──────────► Edge Functions (letters, admin, account-delete, notify, cron, health)
```

- **Tanpa server aplikasi sendiri** dan **tanpa build step** (HTML/CSS/JS statis).
- Semua otorisasi ada di database (RLS + RPC `SECURITY DEFINER`).
- **Jangan pernah** menaruh `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, atau
  `CRON_SECRET` di `frontend/` atau repo. Nilai itu hanya untuk secret Edge Functions.

---

## 1. Buat project Supabase baru

1. [supabase.com/dashboard](https://supabase.com/dashboard) → **New project**.
2. Pilih region terdekat (mis. `Southeast Asia (Singapore)`), isi nama & password
   database. **Simpan password** di password manager.
3. Tunggu provisioning selesai, lalu catat:
   - **Project URL**: `https://<ref>.supabase.co`
   - **Publishable/anon key**: `sb_publishable_...`
   - **Project ref**: bagian `<ref>` dari URL

> Anon key memang publik (aman ada di frontend). **Service role key tidak.**

Verifikasi konektivitas:

```bash
npm run check:live -- https://<ref>.supabase.co <anon_key>
# saat ini harus gagal di "RPC app_capabilities" (skema belum ada) — normal
```

---

## 2. Terapkan skema database

Pilih **salah satu**. Keduanya idempoten dan non-destruktif.

### 2a. SQL Editor (tanpa kredensial DB — cara tercepat)

1. Dashboard → **SQL Editor** → **New query**.
2. Tempel **seluruh isi** `database/schema.sql`.
3. **Run**.

File itu sudah mencakup: tabel, index, RLS, trigger, RPC, tabel
`schema_migrations`, **bucket `letter-assets` (private, 5 MB, allowlist MIME)**
dan 4 policy storage untuk folder `<uid>/...`.

> Jangan mengedit `database/schema.sql` manual. Itu hasil build dari
> `database/migrations/`. Ubah migrasinya, lalu `npm run db:schema`.

### 2b. Lewat psql (untuk migrasi berikutnya)

```bash
cp .env.example .env    # isi DATABASE_URL (Dashboard → Project Settings → Database)
export DATABASE_URL='postgresql://postgres.<ref>:<password>@...:5432/postgres'
npm run db:status
npm run db:migrate
```

### Verifikasi

```bash
npm run check:live -- https://<ref>.supabase.co <anon_key>
# target: 6/6 lulus
```

Atau di SQL Editor:

```sql
select public.app_capabilities();          -- schema: 2
select id, public, file_size_limit from storage.buckets;  -- letter-assets | false | 5242880
select policyname from pg_policies where schemaname='storage' and policyname like 'vm_assets%'; -- 4 baris
```

---

## 3. Deploy 6 Edge Functions + secrets

### 3a. Login & link

```bash
supabase login
supabase link --project-ref <ref>
```

### 3b. Secrets (isi dulu, deploy belakangan)

```bash
cp supabase/.env.example supabase/.env
```

Edit `supabase/.env`:

| Variabel | Wajib | Isi |
|---|---|---|
| `APP_BASE_URL` | ya | domain Vercel, mis. `https://vintage-mail.vercel.app` |
| `APP_ORIGINS` | ya | origin yang boleh memanggil fungsi (dipisah koma) |
| `CRON_SECRET` | untuk cron | string acak panjang, mis. `openssl rand -hex 32` |
| `RESEND_API_KEY` | tidak | kalau kosong, email dilewati |
| `MAIL_FROM` | tidak | pengirim terverifikasi di Resend |

Contoh `APP_ORIGINS` (produksi + dev lokal):

```
APP_ORIGINS=https://vintage-mail.vercel.app,http://localhost:5501,http://127.0.0.1:5501
```

Kalau butuh preview deployment, tambahkan pola yang **spesifik proyek + tim
kamu**, jangan wildcard umum:

```
APP_ORIGINS=https://vintage-mail.vercel.app,https://vintage-mail-abc123-teamku.vercel.app,http://localhost:5501
# atau, bila nama deployment preview berubah-ubah:
APP_ORIGINS=https://vintage-mail.vercel.app,https://vintage-mail-*-teamku.vercel.app,http://localhost:5501
```

Aturan pencocokan (lihat `supabase/functions/_shared/origins_test.ts`):

- Setiap pola dicocokkan **penuh** (`^...$`), case-insensitive pada skema/host.
  Tidak ada pencocokan substring — `https://vintage-mail.vercel.app.evil.com`
  dan `https://evil-vintage-mail.vercel.app` ditolak.
- `*` hanya menggantikan **satu label host** dan tidak boleh melewati titik.
  Jadi `https://vintage-mail-*-teamku.vercel.app` menerima
  `vintage-mail-abc123-teamku.vercel.app`, tetapi menolak
  `vintage-mail-x.team-lain.vercel.app`.
- **Jangan** pakai `https://*.vercel.app` (atau `*`): itu mengizinkan project
  milik orang lain. Origin `https://evil.vercel.app` **ditolak** oleh
  konfigurasi di atas.
- `APP_ORIGINS` kosong = semua permintaan lintas-origin ditolak (tanpa header
  `Access-Control-Allow-Origin`); isi wajib sebelum fungsi dipakai browser.

CORS dan `APP_BASE_URL` **hanya** dibaca dari secret ini — tidak ada domain
yang di-hardcode di fungsi.

```bash
supabase secrets set --env-file supabase/.env
```

### 3c. Deploy fungsi

```bash
supabase functions deploy health          --no-verify-jwt
supabase functions deploy letters         --no-verify-jwt
supabase functions deploy admin           --no-verify-jwt
supabase functions deploy account-delete  --no-verify-jwt
supabase functions deploy notify
supabase functions deploy cron
```

> `notify` & `cron` memverifikasi service role key / `CRON_SECRET` sendiri,
> jadi `verify_jwt` tidak wajib. (Bisa juga diatur lewat `supabase/config.toml`.)

Cek tipe sebelum deploy (opsional, butuh Deno 2):

```bash
deno check --node-modules-dir=auto \
  supabase/functions/health/index.ts \
  supabase/functions/letters/index.ts \
  supabase/functions/admin/index.ts \
  supabase/functions/account-delete/index.ts \
  supabase/functions/notify/index.ts \
  supabase/functions/cron/index.ts \
  supabase/functions/_shared/mod.ts

deno test --node-modules-dir=auto supabase/functions/_shared/origins_test.ts
```

### Verifikasi

```bash
curl -s https://<ref>.supabase.co/functions/v1/health | jq
# { "ok": true, "schema": 2, "env": { "app_base_url": "...", "cors_origins": ["https://..."] } }
```

### 3d. Jadwal 5 menit — **pg_cron di Supabase, bukan Vercel Cron**

Vercel Cron diperuntukkan bagi serverless function Vercel, sedangkan tugas ini
harus memanggil Edge Function Supabase dengan `CRON_SECRET`. Jadi jadwalkan di
dalam Postgres:

```sql
-- butuh extension pg_cron + pg_net (aktif di dashboard: Database → Extensions)
select cron.schedule(
  'vm-cron', '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://<ref>.supabase.co/functions/v1/cron',
    headers := jsonb_build_object(
      'x-cron-secret', '<CRON_SECRET>',
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb
  );
  $$
);

select * from cron.job;   -- cek jadwal
```

`vercel.json` **tidak** berisi blok `crons` — sengaja.

Tugas cron: promosikan surat terjadwal → `sent`, tandai surat kedaluwarsa,
bersihkan `rate_limits` (>2 hari) & `letter_events` (>180 hari), picu `notify`.

---

## 4. Bootstrap admin pertama

RLS memblokir *self-promotion*. Cara resmi lewat SQL Editor (pemanggil dianggap
*trusted* karena claims kosong):

1. Daftar akun dulu lewat aplikasi (atau Auth → Users → Add user).
2. Jalankan:

```sql
update public.profiles
   set role = 'admin'
 where id = (select id from auth.users where email = 'kamu@domain.com');

select id, display_name, role from public.profiles where role = 'admin';
```

Refresh aplikasi → tab **Admin** muncul.

> Jangan melonggarkan policy `profiles` untuk memungkinkan ini dari client.

---

## 5. Import ke Vercel

Repo ini sudah berisi `vercel.json`:

```json
{
  "framework": null,
  "buildCommand": "",
  "installCommand": "",
  "outputDirectory": "frontend",
  "headers": [
    { "source": "/(.*)", "headers": [
      { "key": "X-Content-Type-Options", "value": "nosniff" },
      { "key": "X-Frame-Options", "value": "DENY" },
      { "key": "Referrer-Policy", "value": "no-referrer" }
    ]},
    { "source": "/sw.js", "headers": [
      { "key": "Cache-Control", "value": "no-cache, no-store, must-revalidate" }
    ]}
  ]
}
```

Artinya: Vercel menyajikan folder `frontend/` apa adanya, tanpa framework,
tanpa build. `sw.js` selalu diambil ulang sehingga update service worker
langsung terdeteksi.

### 5a. Lewat dashboard

1. Push repo ke GitHub (kalau belum).
2. [vercel.com/new](https://vercel.com/new) → **Import** repo.
3. **Framework Preset**: `Other`.
4. **Root Directory**: `.` (root repo; `outputDirectory` sudah menunjuk `frontend`).
5. **Build Command**: kosongkan (atau biarkan `vercel.json` yang menentukan).
6. **Output Directory**: `frontend`.
7. **Deploy**.

### 5b. Lewat CLI (alternatif)

```bash
npm i -g vercel
vercel link
vercel --prod
```

### Verifikasi

```bash
curl -sI https://<domain-vercel>/ | grep -Ei 'x-frame-options|referrer-policy|x-content-type-options'
# X-Frame-Options: DENY, Referrer-Policy: no-referrer, X-Content-Type-Options: nosniff

curl -sI https://<domain-vercel>/sw.js | grep -i cache-control
# cache-control: no-cache, no-store, must-revalidate
```

Buka domain → aplikasi tampil. Kalau muncul "Gagal memuat library Supabase",
cek koneksi CDN (jsdelivr) lalu refresh.

### 5c. Isi konfigurasi frontend

`frontend/js/config.js` hanya berisi **URL + anon key** (dan default di bawah).
Timpa tanpa ubah source lewat `<meta>` di `frontend/index.html` dan
`frontend/read.html`:

```html
<meta name="vm-supabase-url"  content="https://<ref>.supabase.co">
<meta name="vm-supabase-key"  content="sb_publishable_...">
<meta name="vm-functions-url" content="https://<ref>.supabase.co/functions/v1">
```

> Kalau domain Vercel berubah (mis. custom domain), yang perlu diperbarui:
> `<meta>` di HTML (opsional, kalau memakai default), secret `APP_BASE_URL`
> dan `APP_ORIGINS` (wajib, untuk link email/QR dan CORS), serta Auth URL di
> langkah 6.

---

## 6. Auth: Site URL & Redirect URLs

Dashboard → **Authentication → URL Configuration**:

| Field | Nilai |
|---|---|
| **Site URL** | `https://<domain-vercel>` |
| **Redirect URLs** | `https://<domain-vercel>/**` |
| | `https://vintage-mail-*-teamku.vercel.app/**` (opsional, preview proyek/tim sendiri) |
| | `http://localhost:5501/**` (dev lokal) |

Dipakai untuk konfirmasi email dan reset password (`emailRedirectTo`).
Tanpa whitelist ini, Supabase menolak redirect dan pengguna mendarat di Site URL
saja.

Cek juga **Authentication → Providers → Email**: kalau "Confirm email" aktif,
pengguna harus klik tautan sebelum bisa login (UI sudah menampilkan pesan
"cek email").

---

## 7. Uji end-to-end

Lakukan di **jendela incognito** untuk alur penerima.

| # | Langkah | Hasil yang diharapkan |
|---|---|---|
| 1 | Buka domain Vercel → **Daftar** (nama, email, password) | akun masuk; baris baru di `profiles` + `settings` |
| 2 | Tulis surat → pilih kertas/prangko/cap → **Segel** | muncul link & QR; baris baru di `letters`, `letter_events('created')` |
| 3 | Salin link | berbentuk `https://<domain>/read.html#t=<uuid>` (token **di fragment**, bukan `?t=`) |
| 4 | Scan QR dari HP | membuka surat yang sama |
| 5 | Tutup sesi, buka link di incognito | surat tampil; `read_count` naik jadi 1, `read_at` terisi |
| 6 | Balas surat + kirim reaksi | balasan tampil di thread; `letters.reply`/`reaction` terisi; baris `notifications('letter_reply')` berstatus `queued` |
| 7 | Tunggu ±5 menit (atau `select cron.run_job('vm-cron')` / panggil `/cron` manual) | `notifications.status = 'sent'` (atau `failed` bila Resend tak dikonfigurasi, tanpa mengganggu surat) |
| 8 | Login sebagai pengirim | lonceng notifikasi menampilkan balasan |
| 9 | Buka `/read.html?t=<token>` (format lama) | tetap terbuka, URL otomatis dirapikan ke `#t=` |
| 10 | Admin menekan **Batasi** pada user | user tersebut gagal membuat surat (`can_write()` false); login tetap bisa |
| 11 | Cabut link surat → buka ulang | pesan "Link surat ini sudah dicabut oleh pengirim." |
| 12 | Hapus akun (dari UI) | `auth.users` hilang, surat ikut terhapus (cascade) |

Uji keamanan cepat dari terminal (anon tidak boleh membaca data):

```bash
curl -s "https://<ref>.supabase.co/rest/v1/letters?select=*" \
  -H "apikey: <anon_key>" -H "Authorization: Bearer <anon_key>"
# harapan: []  (bukan data surat)
```

---

## 8. Setelah deploy: rutin

- **Update frontend**: push ke GitHub → Vercel auto-deploy. Naikkan
  `CACHE_VERSION` di `frontend/sw.js` (mis. `vm-v2` → `vm-v3`) setiap kali
  mengubah file yang masuk daftar `SHELL`, agar service worker membuang cache lama.
- **Update fungsi**: `supabase functions deploy <nama>`.
- **Update skema**: tambah migrasi baru di `database/migrations/`, jalankan
  `npm run db:migrate`, lalu `npm run db:schema` (commit keduanya).
- **Cek kesehatan berkala**: `curl -s .../functions/v1/health`.

---

## 9. Troubleshooting

| Gejala | Penyebab umum | Solusi |
|---|---|---|
| Frontend memuat tapi data kosong | meta/ref Supabase salah, atau skema belum diterapkan | jalankan `npm run check:live`, cek `app_capabilities` |
| `blocked by CORS policy` di console | origin Vercel tidak ada di `APP_ORIGINS` | tambah origin, `supabase secrets set`, redeploy fungsi |
| Link di email 404 | `APP_BASE_URL` salah (tanpa domain Vercel) | perbaiki secret, kirim ulang surat |
| Email tidak terkirim | `RESEND_API_KEY`/`MAIL_FROM` kosong atau domain belum diverifikasi | isi secret; surat tetap bisa dibuka via link |
| Notifikasi tetap `queued` | cron belum jalan / `CRON_SECRET` beda | cek `cron.job`, jalankan manual `/cron` |
| QR menampilkan "localhost" | aplikasi dibuka dari file lokal | buka lewat `http://localhost:5501` atau domain |
| `health` 503 | skema belum ada / service role tidak terpasang | ulangi langkah 2, cek secret |

---

## 10. Rollback

- **Frontend**: Vercel → Deployments → pilih deployment lama → **Promote to
  Production**. Atau `git revert` lalu push.
- **Fungsi**: deploy ulang versi lama, atau `supabase functions delete <nama>`.
- **Database**: migrasi bersifat additif. Rollback berarti menulis migrasi baru
  (`0002_*.sql`). **Jangan** menghapus baris `schema_migrations` lalu menjalankan
  ulang versi lama.

---

## 11. Batasan yang diketahui

- Rate limit berbasis Postgres, bukan WAF. Untuk serangan volumetrik pasang
  Cloudflare di depan domain Vercel.
- Token surat = UUID v4; siapa pun yang memegang link bisa membuka sampai
  `max_reads`/kedaluwarsa. Token di `#fragment` tidak terkirim ke server/CDN.
- `X-Frame-Options: DENY` mencegah aplikasi di-embed di iframe.
- Verifikasi email bergantung pengaturan Supabase Auth.
