-- ============================================================
-- Vintage Mail — Supabase Schema
-- ============================================================
-- Cara pakai:
-- 1. Buka project Supabase lu -> menu "SQL Editor" -> "New query"
-- 2. Copy-paste SELURUH isi file ini -> klik "Run"
-- 3. Selesai, semua tabel + aturan keamanan langsung jadi
-- ============================================================

create extension if not exists "pgcrypto";  

-- Reset jika sebelumnya sudah pernah dibuat atau ada tabel bentrok
drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user() cascade;
drop function if exists public.get_letter_by_token(uuid);
drop function if exists public.mark_letter_read(uuid);
drop function if exists public.reply_to_letter(uuid, text, text);
drop function if exists public.get_admin_stats();
drop function if exists public.is_admin();

drop table if exists public.journal_entries cascade;
drop table if exists public.todos cascade;
drop table if exists public.letters cascade;
drop table if exists public.profiles cascade;

-- ============================================================
-- PROFILES  (data akun penulis surat & peran admin/user)
-- ============================================================
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz default now()
);

alter table public.profiles enable row level security;

create policy "Lihat profil sendiri"
  on public.profiles for select
  using (auth.uid() = id);

create policy "Update profil sendiri"
  on public.profiles for update
  using (auth.uid() = id);

create policy "Insert profil sendiri"
  on public.profiles for insert
  with check (auth.uid() = id);

-- otomatis bikin baris profile begitu ada yang daftar akun baru
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'display_name', 'Penulis Baru'),
    'user'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- helper cek apakah user saat ini adalah admin
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- RPC untuk mengambil statistik riil sistem khusus admin
create or replace function public.get_admin_stats()
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total_users int;
  v_total_letters int;
  v_read_letters int;
  v_total_journals int;
  v_total_todos int;
begin
  if not public.is_admin() then
    raise exception 'Akses ditolak: Hanya admin yang dapat melihat statistik platform.';
  end if;

  select count(*) into v_total_users from public.profiles;
  select count(*) into v_total_letters from public.letters;
  select count(*) into v_read_letters from public.letters where status = 'read';
  select count(*) into v_total_journals from public.journal_entries;
  select count(*) into v_total_todos from public.todos;

  return json_build_object(
    'total_users', v_total_users,
    'total_letters', v_total_letters,
    'read_letters', v_read_letters,
    'total_journals', v_total_journals,
    'total_todos', v_total_todos
  );
end;
$$;

grant execute on function public.is_admin() to authenticated;
grant execute on function public.get_admin_stats() to authenticated;


-- ============================================================
-- LETTERS  (surat)
-- ============================================================
create table public.letters (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid references public.profiles(id) on delete cascade not null,
  recipient_name text not null default 'Seseorang',
  body text not null,
  paper_style text default 'scroll',       -- scroll | classic | rose | pink | ink
  prangko_img text,                        -- url gambar prangko yang dipilih
  wax_img text,                            -- url gambar cap lilin yang dipilih
  send_method text default 'link',         -- link | qr
  public_token uuid unique not null default gen_random_uuid(),
  status text default 'sent',              -- sent | read
  read_at timestamptz,
  reply text,
  reaction text,
  replied_at timestamptz,
  created_at timestamptz default now()
);

alter table public.letters enable row level security;

-- Pengirim (yang login) bisa CRUD penuh surat miliknya sendiri
create policy "Pengirim kelola surat sendiri"
  on public.letters for all
  using (auth.uid() = sender_id)
  with check (auth.uid() = sender_id);

-- PENTING: sengaja TIDAK ada policy SELECT publik di tabel ini.
-- Penerima (yang gak punya akun) mengakses surat lewat 3 fungsi RPC
-- di bawah, bukan lewat tabel langsung -- supaya orang lain gak bisa
-- "intip semua surat" cuma dengan query API biasa. Satu-satunya jalan
-- masuk buat penerima adalah tau persis public_token dari link/QR-nya.

-- RPC 1: penerima buka surat pakai token dari link/QR (tanpa perlu login)
create or replace function public.get_letter_by_token(p_token uuid)
returns table (
  id uuid, recipient_name text, body text, paper_style text,
  prangko_img text, wax_img text, status text, read_at timestamptz,
  reply text, reaction text, created_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select id, recipient_name, body, paper_style, prangko_img, wax_img,
         status, read_at, reply, reaction, created_at
  from public.letters
  where public_token = p_token;
$$;

-- RPC 2: tandai surat udah dibaca (dipanggil pas penerima klik/buka amplop)
create or replace function public.mark_letter_read(p_token uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.letters
  set status = 'read', read_at = coalesce(read_at, now())
  where public_token = p_token;
$$;

-- RPC 3: penerima kirim balasan teks atau reaksi cepat
create or replace function public.reply_to_letter(p_token uuid, p_reply text, p_reaction text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.letters
  set reply = coalesce(p_reply, reply),
      reaction = coalesce(p_reaction, reaction),
      replied_at = now()
  where public_token = p_token;
$$;

-- izinin role "anon" (pengunjung tanpa login) manggil 3 fungsi di atas
grant execute on function public.get_letter_by_token(uuid) to anon, authenticated;
grant execute on function public.mark_letter_read(uuid) to anon, authenticated;
grant execute on function public.reply_to_letter(uuid, text, text) to anon, authenticated;


-- ============================================================
-- TODOS  (Rencana Besok)
-- ============================================================
create table public.todos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade not null,
  text text not null,
  category text default 'Lainnya',
  due_date date not null,
  done boolean default false,
  created_at timestamptz default now()
);

alter table public.todos enable row level security;

create policy "Pemilik kelola todo sendiri"
  on public.todos for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);


-- ============================================================
-- JOURNAL ENTRIES  (My Journey Today)
-- ============================================================
create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade not null,
  entry_date date not null,
  body text not null,
  created_at timestamptz default now()
);

alter table public.journal_entries enable row level security;

create policy "Pemilik kelola jurnal sendiri"
  on public.journal_entries for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);


-- ============================================================
-- INDEX (biar query riwayat & filter tanggal cepat)
-- ============================================================
create index idx_letters_sender on public.letters(sender_id, created_at desc);
create index idx_letters_token on public.letters(public_token);
create index idx_todos_user on public.todos(user_id, due_date);
create index idx_journal_user on public.journal_entries(user_id, entry_date);


-- ============================================================
-- HAK AKSES TABEL (GRANT PERMISSIONS)
-- ============================================================
-- Berikan hak akses tabel ke role Supabase (anon & authenticated)
-- Catatan: Row Level Security (RLS) tetap mengontrol baris mana yang boleh diakses.
grant usage on schema public to anon, authenticated;
grant all on table public.profiles to anon, authenticated, service_role;
grant all on table public.letters to anon, authenticated, service_role;
grant all on table public.todos to anon, authenticated, service_role;
grant all on table public.journal_entries to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;

