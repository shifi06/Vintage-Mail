# Kontrak API Vintage Mail

Semua panggilan data lewat `supabase-js` di `frontend/js/api.js`.
Tabel mentah **hampir tidak** dipakai langsung — hampir semuanya RPC, agar
scope dan validasi terpusat di database.

Konvensi error: RPC mengembalikan objek `{ "error": "<kode>" }` untuk kegagalan
yang diharapkan (bukan exception), dan melempar exception SQL (`42501`) untuk
pelanggaran otorisasi tak terduga.

---

## 1. RPC publik (anon boleh)

### `app_capabilities() → jsonb`
Menandai kemampuan skema. Dipakai `DB.init()` untuk memilih jalur v2/v1.

```json
{ "schema": 2, "replies": true, "reactions": true, "sender_name": true,
  "token_lifecycle": true, "scheduled": true, "attachments": true,
  "search": true, "admin": true, "rate_limit": true,
  "storage_bucket": "letter-assets", "server_time": "..." }
```

### `get_letter_by_token_v2(p_token uuid) → jsonb`
| Hasil | Arti |
|---|---|
| `{ letter: {...} }` | surat bisa dibuka |
| `{ error: "not_found" }` | token tidak ada |
| `{ error: "revoked" }` | dicabut pengirim |
| `{ error: "expired" }` | lewat `token_expires_at` |
| `{ error: "exhausted" }` | `read_count >= max_reads` |
| `{ error: "rate_limited" }` | limit `open:<token>` (120/menit) |

Payload `letter` **tidak** menyertakan `sender_id`, `recipient_email`.
Membuka surat menaikkan `read_count` dan mengisi `read_at` bila kosong.

### `letter_action_v2(p_token uuid, p_action text, p_body text, p_reaction text) → jsonb`
`p_action` ∈ `reply` | `reaction`. Balasan/reaksi hanya sekali:
`{ error: "already_replied" }` bila sudah ada. Rate limit `reply:<ip>`.

### `consume_rate_limit(p_key text, p_limit int, p_window_seconds int) → boolean`
Atomik. `true` = masih boleh. Hanya untuk `SECURITY DEFINER`/service role.

---

## 2. RPC terautentikasi

### `search_letters(p_q text, p_from date, p_to date, p_limit int, p_offset int) → jsonb`
Selalu di-scope `sender_id = auth.uid()`.

```json
{ "total": 12, "items": [ { "id": "...", "recipient_name": "...", "status": "sent",
  "read_count": 1, "reply": null, "created_at": "..." } ] }
```

`p_q` mencocokkan `recipient_name`, `subject`, `body`, `reply` (ILIKE).

### `search_todos(...)` / `search_journal(...)`
Bentuk sama; `p_from`/`p_to` memfilter tanggal. Milik sendiri saja.

### `is_admin()`, `is_banned()`, `can_write() → boolean`
Helper untuk UI & policy.

### Tabel langsung (RLS aktif)
- `letters`: `insert` (sender_id = auth.uid(), can_write()), `update`, `delete`
- `todos`, `journal_entries`: CRUD milik sendiri
- `notifications`: `select`/`update` milik sendiri
- `profiles`: `select` semua; `update` diri sendiri (kolom sensitif dikunci trigger)

---

## 3. RPC admin (harus `role='admin'`)

| RPC | Argumen | Hasil |
|---|---|---|
| `get_admin_stats()` | — | `{ users, letters, replies, banned, active_letters, expired_letters, banned_users }` |
| `admin_list_users(p_q, p_limit, p_offset)` | teks | `{ total, items:[{id, display_name, email, role, banned, created_at}] }` |
| `admin_set_role(p_user uuid, p_role text)` | `admin`\|`user` | `{ ok:true }`; menolak demosi admin terakhir |
| `admin_set_banned(p_user uuid, p_banned bool)` | | `{ ok:true }`; menolak ban diri sendiri |
| `admin_list_letters(p_q, p_limit, p_offset)` | | `{ total, items }` |
| `admin_delete_letter(p_id uuid)` | | `{ ok:true }` |

Semua menolak dengan `42501` bila pemanggil bukan admin.

---

## 4. Edge Functions

Base: `https://<ref>.supabase.co/functions/v1`
Semua menerima `Authorization: Bearer <access_token>` (kecuali `health`).

### `GET /health`
```json
{ "ok": true, "schema": 2, "env": { "service_role": true, "email": false },
  "time": "2026-..." }
```

### `POST /letters`
```json
{ "recipient_name": "Ibu", "recipient_email": "ibu@mail.com", "subject": "Rindu",
  "body": "…", "paper_style": "scroll", "send_method": "link",
  "token_expires_at": "2026-12-31T00:00:00Z", "max_reads": 3,
  "scheduled_at": null,
  "attachment": { "url": "https://…", "name": "foto.jpg", "type": "image/jpeg", "size": 12345 } }
```
→ `201 { "letter": { … } }`. Rate limit `create:<uid>` 20/jam.
Bila `recipient_email` + Resend dikonfigurasi, email dikirim dan
`delivery_status` diperbarui.

### `GET /letters?q=&from=&to=&limit=&offset=`
Sama dengan `search_letters`.

### `POST /admin`
```json
{ "action": "set_banned", "user_id": "…", "banned": true }
```
`action` ∈ `stats` | `list_users` | `set_role` | `set_banned` | `list_letters` | `delete_letter`.

### `POST /account-delete`
```json
{ "confirm": "DELETE" }
```
Menolak (`409 last_admin`) bila admin terakhir. Menghapus objek storage,
profil, lalu `auth.users`.

### `POST /notify`
Header `Authorization: Bearer <SERVICE_ROLE_KEY>` **atau** `x-cron-secret`.
Body `{ "limit": 50 }`. Memproses antrean `notifications` (`status='queued'`)
dan mengirim email. → `{ processed, sent, failed }`.

### `POST /cron`
Header `x-cron-secret: <CRON_SECRET>` wajib. Mempromosikan surat terjadwal,
menandai kedaluwarsa, membersihkan tabel, memicu `notify`.

---

## 5. Kode error yang mungkin dilihat UI

| Kode | Pesan UI |
|---|---|
| `not_found` | "Surat tidak ditemukan." |
| `revoked` | "Surat ini telah dicabut oleh pengirim." |
| `expired` | "Surat ini sudah kedaluwarsa." |
| `exhausted` | "Batas jumlah pembukaan sudah tercapai." |
| `rate_limited` | "Terlalu banyak percobaan. Coba lagi nanti." |
| `already_replied` | "Surat ini sudah dibalas." |
| `banned` / `can_write` false | banner "Akun dibatasi". |
| `last_admin` | "Tidak bisa menghapus admin terakhir." |
