# Model Keamanan Vintage Mail

Dokumen ini menjelaskan apa yang **dijamin** sistem, apa yang **tidak**, dan
bagaimana mengujinya. Angka uji merujuk `database/tests/0001_v2.test.sql`.

---

## 1. Aset & aktor

| Aset | Sensitivitas |
|---|---|
| Isi surat | tinggi (pesan pribadi) |
| `recipient_email` | tinggi (PII) |
| Lampiran | sedang–tinggi |
| Profil (nama, bio) | sedang |
| Peran admin | kritis (kontrol penuh) |

Aktor: **anon** (pemegang link), **authenticated** (penulis), **admin**,
**service_role** (hanya server/Edge Function, tidak pernah ke browser).

Prinsip: *link adalah kunci* — penerima tidak perlu akun, jadi setiap
pemeriksaan harus dilakukan pada RPC, bukan diasumsikan dari UI.

---

## 2. Matriks RLS (ringkas)

| Tabel | anon | authenticated | catatan |
|---|---|---|---|
| `letters` | ❌ | select/insert/update/delete **milik sendiri** | `sender_id = auth.uid()` |
| `profiles` | ❌ | select semua, update diri sendiri (kolom aman) | `role`/`banned` dikunci trigger |
| `settings` | ❌ | hanya milik sendiri | |
| `todos`, `journal_entries` | ❌ | hanya milik sendiri | |
| `letter_events` | ❌ | select bila pemilik surat | insert hanya via trigger |
| `notifications` | ❌ | select/update milik sendiri | |
| `rate_limits` | ❌ | ❌ | hanya `service_role` & definer |
| `schema_migrations` | ❌ | ❌ | hanya skrip migrasi |

Akses penerima **tidak** lewat tabel, melainkan tiga RPC `SECURITY DEFINER`
(`get_letter_by_token_v2`, `letter_action_v2`, `mark_letter_read`), yang
mengembalikan payload terbatas.

---

## 3. Kontrol yang terpasang

### 3.1 Escalation role
- `protect_profile_update()` (BEFORE UPDATE pada `profiles`) mengembalikan nilai
  lama untuk `role`, `banned`, `email`, `created_at` kecuali pemanggil *trusted*.
- Yang dianggap trusted: `auth.role() = 'service_role'` **atau** claims kosong
  (psql/SQL Editor). Ini yang memungkinkan bootstrap admin pertama.
- `admin_set_role()` menolak menurunkan admin terakhir (`last_admin`).

### 3.2 Pemalsuan nama pengirim
- `set_letter_sender_name()` **selalu** menimpa `sender_name` dari `profiles`
  pada INSERT/UPDATE, kecuali trusted. Klien tidak bisa memalsukan identitas
  penulis meskipun mengirim field `sender_name`.

### 3.3 User ter-ban
- `can_write()` false bila `profiles.banned`; semua policy INSERT/UPDATE
  memakainya, sehingga user ter-ban tidak bisa menulis surat/todo/jurnal.
- Login tetap boleh agar bisa melihat pesan ban; UI menampilkan banner.

### 3.4 Token surat
- `public_token` = UUID v4 (122 bit acak) → tidak bisa dienumerasi.
- Token dibawa di **fragment URL** (`read.html#t=...`), bukan query string:
  fragment tidak dikirim ke server/CDN dan tidak ikut header `Referer`.
  Link format lama `?t=` masih diterima (kompatibilitas) lalu ditulis ulang
  ke fragment di browser.
- Pemeriksaan berurutan: `not_found` → `revoked` → `expired` → `exhausted`.
- `max_reads` dibatasi integer; `read_count` dinaikkan di dalam transaksi RPC.
- `letter_action_v2` hanya menerima satu balasan/reaksi (`already_replied`).

### 3.5 Rate limit
- `consume_rate_limit(key, limit, window)` atomik (`INSERT ... ON CONFLICT`),
  `SECURITY DEFINER`, `search_path` dikunci.
- Kunci yang dipakai: `read:<ip>` (60/jam), `reply:<ip>` (20/jam),
  `edge:create:<uid>` (20/jam), `edge:create-ip:<ip>` (60/jam).
- Bersih-bersih oleh `cron`.

### 3.6 Kebocoran PII
- RPC publik tidak mengembalikan `sender_id`, `recipient_email`, atau
  `attachment_url` mentah (lampiran hanya ditampilkan bila memang publik).
- Pencarian (`search_letters`) selalu di-scope `sender_id = auth.uid()`;
  tidak ada endpoint "cari semua surat".

### 3.7 Storage
- Bucket privat; policy memaksa `(storage.foldername(name))[1] = auth.uid()`.
- Batas 5 MB & allow-list MIME ditegakkan di klien **dan** sebaiknya juga di
  policy/bucket settings (Dashboard → Storage → Settings → file size limit).

### 3.8 Frontend
- Semua output di-escape (`Validate.esc` / `escAttr`).
- `safeUrl`/`safeImg` menolak `javascript:`, `data:` (kecuali gambar raster
  terbatas), dan SVG inline — mengurangi vektor XSS lewat metadata surat.
- Anon key bersifat publik; **service role key tidak pernah** dikirim ke browser.

### 3.9 Edge Functions
- `requireUser()` memverifikasi JWT lewat `auth.getUser(token)`.
- `requireAdmin()` membaca `profiles.role` di server, bukan mempercayai klaim klien.
- `notify`/`cron` hanya menerima service role key atau `CRON_SECRET`.
- Semua input dibatasi panjangnya (`clean`, `multiline`, `readJson` maks 64 KB).

---

## 4. Ancaman & mitigasi

| Ancaman | Mitigasi | Status |
|---|---|---|
| IDOR surat orang lain | RLS + scope `sender_id` | ✅ diuji |
| IDOR balasan | RPC token-based, tanpa `id` surat | ✅ diuji |
| Escalation ke admin | trigger proteksi + guard admin terakhir | ✅ diuji |
| Spoof nama pengirim | trigger `set_letter_sender_name` | ✅ diuji |
| Brute force token | UUID v4 + rate limit baca | ✅ diuji (rate limit) |
| Balasan ganda / spam | `already_replied`, rate limit | ✅ diuji |
| XSS di isi surat | escaping + CSP-friendly markup | ✅ statis |
| Enumerasi user | `admin_list_users` hanya admin | ✅ diuji |
| Curi service key | tidak pernah di bundle frontend | ✅ by design |
| Replay link setelah kedaluwarsa | cek `token_expires_at`/`max_reads` | ✅ diuji |
| DoS tulis | rate limit + `max_reads` | ⚠️ parsial (tanpa WAF) |

---

## 5. Yang **tidak** dijamin

1. **Kerahasiaan link.** Siapa pun yang memegang URL bisa membuka surat.
   Pemilik link bisa memotret/meneruskan. Ini sifat dasar desain.
2. **Kerahasiaan dari admin.** Admin (dan `service_role`) secara teknis bisa
   membaca semua surat. Jangan janjikan *end-to-end encryption*.
3. **Anti-spam email.** Tidak ada verifikasi domain pengirim di sisi aplikasi;
   `RESEND_API_KEY` + `MAIL_FROM` adalah batas kepercayaan.
4. **Ketersediaan.** Tidak ada WAF/anti-DDoS bawaan; batasnya adalah Supabase +
   CDN yang dipakai.
5. **Audit tamper-proof.** `letter_events` bisa dihapus admin; bukan ledger.

---

## 6. Cara menguji ulang

```bash
./scripts/test-db.sh          # 43 assertion RLS/kontrak, Postgres lokal
npm run db:schema -- --check  # schema.sql sinkron dengan migrasi
```

Uji manual REST (anon key, tanpa sesi):

```bash
curl -s "$SUPABASE_URL/rest/v1/letters?select=*" -H "apikey: $ANON" -H "Authorization: Bearer $ANON"
# harus: [] atau 401 — bukan data
```

---

## 7. Jika terjadi insiden

1. **Rotasi** service role key (Dashboard → API) → set ulang secret fungsi.
2. Cabut semua surat aktif: `update letters set revoked_at = now() where revoked_at is null;`
3. Ban akun terkait: `update profiles set banned = true where id = '...';`
4. Periksa `letter_events` dan log Edge Functions (`supabase functions logs`).
5. Paksa logout massal: hapus sesi di Auth → Users (revoke sessions).
