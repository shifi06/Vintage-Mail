# ✒️ Vintage Mail

Rumah kecil di internet buat nulis surat sepanjang yang kamu mau, atur rencana besok, dan simpan cerita harianmu — semuanya dengan nuansa vintage & klasik.

## Struktur Proyek

```
vintage-mail/
├── database/
│   └── schema.sql          <- Jalankan ini di Supabase (SQL Editor) buat bikin semua tabel + aturan keamanan
├── frontend/
│   ├── index.html          <- Aplikasi utama (Beranda, Ruang User, Panel Admin)
│   ├── read.html           <- Halaman publik yang dibuka PENERIMA surat lewat link/QR (tanpa perlu login)
│   ├── css/
│   │   └── styles.css      <- Semua styling
│   ├── js/
│   │   ├── supabaseClient.js  <- Koneksi ke project Supabase kamu
│   │   ├── auth.js            <- Login / daftar akun
│   │   ├── api.js             <- Fungsi simpan/ambil data (surat, todo, jurnal)
│   │   └── app.js             <- Semua interaksi UI (wizard tulis surat, dsb)
│   └── assets/images/      <- 52 ilustrasi vintage (ikon, amplop, kertas gulungan, dll)
└── README.md                <- file ini
```

## Cara Menjalankan (±15 menit)

### 1. Setup database (Supabase — gratis)
1. Daftar di [supabase.com](https://supabase.com), bikin project baru
2. Buka **SQL Editor** → **New query** → copy-paste seluruh isi `database/schema.sql` → **Run**
3. Buka **Project Settings → API**, catat **Project URL** dan **anon public key**
4. Buka `frontend/js/supabaseClient.js`, ganti `SUPABASE_URL` dan `SUPABASE_ANON_KEY` sesuai punya kamu

### 2. Coba di komputer sendiri
Buka `frontend/index.html` langsung di browser. Karena browser membatasi beberapa hal untuk file lokal, lebih aman jalankan lewat local server kecil:
```bash
cd frontend
python3 -m http.server 8000
# buka http://localhost:8000 di browser
```

### 3. Deploy gratis (biar bisa diakses dari HP mana aja)
1. Push folder `frontend/` ke repo GitHub baru
2. Daftar di [vercel.com](https://vercel.com) pakai akun GitHub
3. **Add New Project** → pilih repo kamu → set **Root Directory** ke `frontend` → Deploy
4. Selesai — dapet URL publik gratis, misal `https://vintage-mail.vercel.app`

## Fitur yang sudah ada

| Fitur | Status |
|---|---|
| Tulis surat (5 gaya kertas, pilih prangko & cap lilin terpisah) | ✅ |
| Kirim via link / kode QR asli | ✅ |
| Read-receipt (pengirim tau surat udah dibaca) | ✅ (lewat `read.html`) |
| Penerima bisa balas / kasih reaksi tanpa perlu akun | ✅ |
| Rencana Besok (to-do dengan kategori, checklist, riwayat) | ✅ |
| My Journey Today (jurnal, otomatis jadi "buku" per bulan) | ✅ |
| Search & filter tanggal di semua fitur | ✅ |
| Login / daftar akun | ✅ |
| Panel Admin (statistik) | ⚠️ masih data contoh, belum tersambung ke database asli |

## Kenapa surat aman & privat?

Setiap surat punya kode acak (`public_token`) yang jadi satu-satunya kunci buat membukanya. Nggak ada cara buat "ngintip semua surat orang" lewat API biasa — akses penerima **hanya** lewat 3 fungsi khusus di database (`get_letter_by_token`, `mark_letter_read`, `reply_to_letter`) yang wajib tahu kode itu persis. Detail lengkapnya ada di komentar `database/schema.sql`.

## Lisensi

MIT — bebas dipakai, diubah, dan disebarluaskan siapa saja.
