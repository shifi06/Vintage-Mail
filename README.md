# ✒️ Vintage Mail

Rumah kecil di internet buat nulis surat sepanjang yang kamu mau, atur rencana
besok, dan simpan cerita harianmu — semuanya dengan nuansa vintage & klasik.

Frontend statis + Supabase (Postgres + RLS + Storage + Edge Functions).
Tanpa server aplikasi sendiri.

---

## Struktur proyek

```
vintage-mail/
├── database/
│   ├── migrations/
│   │   └── 0001_vintage_mail_v2.sql   <- SUMBER KEBENARAN skema (tabel, RLS, RPC, trigger)
│   ├── schema.sql                     <- hasil build otomatis (jangan diedit)
│   └── tests/
│       ├── harness.sql                <- stub auth/storage untuk Postgres polos
│       └── 0001_v2.test.sql           <- 43 assertion RLS & kontrak
├── frontend/
│   ├── index.html                     <- aplikasi utama (beranda, ruang penulis, admin)
│   ├── read.html                      <- halaman penerima (token di #t=..., tanpa login)
│   ├── manifest.webmanifest, sw.js, favicon.svg
│   ├── css/styles.css
│   ├── js/
│   │   ├── config.js          <- VM_CONFIG (URL & anon key, bisa di-override <meta>)
│   │   ├── supabaseClient.js  <- inisialisasi supabase-js
│   │   ├── validate.js        <- escaping, validasi, format tanggal
│   │   ├── ui.js              <- toast, modal konfirmasi, skeleton
│   │   ├── auth.js            <- Auth
│   │   ├── api.js             <- DB (semua I/O data + fallback skema v1)
│   │   └── app.js             <- App (state, render, event)
│   └── assets/images/         <- ilustrasi vintage
├── supabase/
│   ├── config.toml
│   ├── .env.example           <- APP_BASE_URL, APP_ORIGINS, CRON_SECRET, Resend
│   └── functions/             <- health, letters, admin, account-delete, notify, cron
├── scripts/
│   ├── build-schema.mjs       <- gabung migrasi -> database/schema.sql (+ --check)
│   ├── migrate.mjs            <- runner migrasi (catat di schema_migrations)
│   ├── check-live.mjs         <- verifikasi project Supabase (URL + anon key)
│   └── test-db.sh             <- harness + migrasi (2x, uji idempoten) + test
├── vercel.json                <- deploy statis: outputDirectory frontend + header keamanan
└── docs/
    ├── deploy.md      <- langkah demi langkah deploy Supabase + Vercel
    ├── architecture.md
    ├── security.md
    └── api.md
```

---

## Mulai cepat (lokal)

```bash
# 1. Database (butuh Postgres lokal; test runner membuat DB sementara sendiri)
./scripts/test-db.sh            # 43/43 assertion lulus kalau semuanya sehat

# 2. Frontend
cd frontend && python3 -m http.server 5501
# buka http://localhost:5501
```

Aplikasi tetap bisa jalan tanpa Supabase yang dikonfigurasi — halaman tampil,
namun fitur data menampilkan pesan "login dulu".

---

## Deploy (Supabase + Vercel)

Urutan lengkap ada di **[docs/deploy.md](docs/deploy.md)**. Ringkasnya:

1. Buat project Supabase baru → catat **Project URL**, **anon key**, **ref**.
2. **SQL Editor** → tempel `database/schema.sql` → Run.
   (Sudah termasuk tabel, RLS, RPC, bucket `letter-assets` + policy storage.)
3. Deploy 6 Edge Functions + secrets:
   ```bash
   cp supabase/.env.example supabase/.env     # isi APP_BASE_URL, APP_ORIGINS, CRON_SECRET
   supabase secrets set --env-file supabase/.env
   supabase functions deploy health letters admin account-delete notify cron
   ```
4. Bootstrap admin pertama lewat SQL Editor:
   ```sql
   update public.profiles set role = 'admin'
    where id = (select id from auth.users where email = 'kamu@domain.com');
   ```
5. Import repo ke Vercel (framework **Other**, output `frontend` — sudah diatur
   `vercel.json`) → deploy.
6. Supabase → **Authentication → URL Configuration**: isi Site URL +
   Redirect URLs domain Vercel.
7. Uji end-to-end (daftar → buat surat → incognito → balas → notifikasi → ban).
8. Jadwalkan cron **5 menit** dengan `pg_cron` di Supabase (bukan Vercel Cron).

Verifikasi cepat kapan saja:

```bash
npm run check:live -- https://<ref>.supabase.co <anon_key>
# target: 6/6 pemeriksaan lulus
```

### Link surat

Link memakai fragment: `https://<domain>/read.html#t=<uuid>`. Token tidak
dikirim ke server, tidak tercatat di log akses/CDN, dan tidak bocor lewat
`Referer`. Link lama `?t=<uuid>` tetap berfungsi dan otomatis dirapikan ke
format fragment.

> `frontend/js/config.js` hanya boleh berisi **URL + anon key**. Service role
> key, `RESEND_API_KEY`, dan `CRON_SECRET` hanya hidup sebagai secret Edge
> Functions — jangan pernah dimasukkan ke frontend/repo.

---

## Fitur

| Fitur | Status |
|---|---|
| Tulis surat (5 gaya kertas, prangko & cap lilin) | ✅ |
| Kirim via link / QR asli | ✅ |
| Read-receipt + hitungan buka (`read_count`) | ✅ |
| Balas & reaksi tanpa akun, tampil sebagai *thread* | ✅ |
| Kedaluwarsa link & batas jumlah buka | ✅ |
| Cabut / hapus surat | ✅ |
| Surat terjadwal (`scheduled_at`) | ✅ |
| Lampiran (gambar/PDF, 5 MB) | ✅ |
| Rencana Besok (to-do, kategori, riwayat) | ✅ |
| My Journey Today (jurnal per bulan) | ✅ |
| Pencarian & filter tanggal di sisi server | ✅ |
| Notifikasi (lonceng + email opsional via Resend) | ✅ |
| Panel Admin (statistik, kelola penulis, ban, hapus surat) | ✅ |
| PWA (install ke home screen, cache shell offline) | ✅ |
| Tema gelap? | ❌ (belum) |

---

## Perintah

```bash
npm run db:migrate     # terapkan migrasi yang belum jalan
npm run db:status      # daftar migrasi terpasang
npm run db:schema      # regenerasi database/schema.sql
npm run db:check       # pastikan schema.sql sinkron dengan migrasi
npm run check:live     # verifikasi project Supabase (URL + anon key)
npm run test:db        # alias scripts/test-db.sh
npm run serve          # server statis lokal di :5501
npm run check:js       # syntax check semua JS frontend
```

Butuh `DATABASE_URL` untuk `db:migrate`/`db:status` (bisa diisi di `.env`).
Test hanya butuh Postgres lokal dan membuat database sementara sendiri
(`KEEP_DB=1` untuk menyimpannya).

---

## Keamanan dalam satu paragraf

Setiap surat punya `public_token` UUID v4 — satu-satunya kunci untuk membukanya.
Akses penerima tidak lewat tabel, melainkan RPC `SECURITY DEFINER` yang
memeriksa *revoked → expired → exhausted*, menaikkan `read_count`, dan
mengembalikan payload tanpa `sender_id`/`recipient_email`. Escalation role
dikunci trigger (`role`/`banned` hanya bisa diubah pemanggil *trusted*),
nama pengirim selalu ditimpa dari profil, penulis ter-ban tidak bisa menulis,
dan semua endpoint publik dibatasi rate limit di database. Rincian + matriks
RLS: **[docs/security.md](docs/security.md)**.

---

## Lisensi

MIT — bebas dipakai, diubah, dan disebarluaskan siapa saja.
