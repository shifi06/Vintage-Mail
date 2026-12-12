-- =====================================================================
--  Vintage-Mail — database/schema.sql
--  DIGENERATE OTOMATIS. JANGAN DIEDIT TANGAN.
--
--  Sumber : database/migrations/*.sql
--  Build  : node scripts/build-schema.mjs
--
--  Sifat   : idempotent (aman dijalankan berulang) dan NON-DESTRUKTIF
--            (tidak pernah DROP TABLE / DROP SCHEMA data pengguna).
--
--  Cara pakai:
--    Supabase Dashboard -> SQL Editor -> tempel seluruh file ini -> Run
--    atau: node scripts/migrate.mjs  (butuh DATABASE_URL)
-- =====================================================================

-- >>> BEGIN 0001_vintage_mail_v2.sql
-- ============================================================================
-- Vintage Mail — Migration 0001: schema v2 (hardening + fitur baru)
-- ----------------------------------------------------------------------------
-- Sifat: IDEMPOTENT dan NON-DESTRUCTIF.
--   - Aman dijalankan pada database kosong (fresh install).
--   - Aman dijalankan ulang pada database v1 (upgrade tanpa menghapus data).
--   - Tidak ada `drop table ... cascade` seperti schema.sql v1.
--
-- Cara pakai:
--   Supabase Dashboard → SQL Editor → paste file ini → Run.
--   Atau: node scripts/migrate.mjs (butuh SUPABASE_DB_URL / DATABASE_URL).
--
-- Yang diperbaiki/ditambah:
--   [SEC]  eskalasi role profiles (WITH CHECK + trigger proteksi)
--   [SEC]  least-privilege GRANT (anon hanya boleh RPC publik)
--   [SEC]  constraint panjang/enum, rate-limit table, token lifecycle
--   [DB]   letter_replies, letter_events, notifications, rate_limits
--   [DB]   sender_name snapshot, read_count, max_reads, expiry, revoke
--   [DB]   subject, recipient_email, scheduled_at, attachment metadata
--   [DB]   index pencarian pg_trgm + RPC search dengan pagination
--   [DB]   RPC publik v2, RPC admin, capability probe
-- ============================================================================

create extension if not exists "pgcrypto";
create extension if not exists "pg_trgm";

-- ============================================================================
-- 1. TABEL DASAR (create if not exists = aman untuk fresh & upgrade)
-- ============================================================================

create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role         text not null default 'user',
  banned       boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.letters (
  id                uuid primary key default gen_random_uuid(),
  sender_id         uuid not null references public.profiles(id) on delete cascade,
  sender_name       text,
  recipient_name    text not null default 'Seseorang',
  recipient_email   text,
  subject           text,
  body              text not null,
  paper_style       text not null default 'scroll',
  prangko_img       text,
  wax_img           text,
  send_method       text not null default 'link',
  public_token      uuid not null default gen_random_uuid(),
  status            text not null default 'sent',
  read_at           timestamptz,
  read_count        integer not null default 0,
  reply             text,
  reaction          text,
  replied_at        timestamptz,
  token_expires_at  timestamptz,
  revoked_at        timestamptz,
  max_reads         integer,
  scheduled_at      timestamptz,
  sent_at           timestamptz,
  delivery_status   text not null default 'none',
  attachment_url    text,
  attachment_name   text,
  attachment_type   text,
  attachment_size   integer,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table if not exists public.todos (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  text       text not null,
  category   text default 'Lainnya',
  due_date   date not null,
  done       boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.journal_entries (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  entry_date date not null,
  body       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Balasan/reaksi penerima (thread). Akses penerima hanya lewat RPC token.
create table if not exists public.letter_replies (
  id          uuid primary key default gen_random_uuid(),
  letter_id   uuid not null references public.letters(id) on delete cascade,
  author_kind text not null default 'recipient',
  body        text,
  reaction    text,
  created_at  timestamptz not null default now()
);

-- Audit event surat (dibuka, dibaca, dibalas, reaksi, dicabut, ...).
create table if not exists public.letter_events (
  id         bigint generated always as identity primary key,
  letter_id  uuid not null references public.letters(id) on delete cascade,
  event      text not null,
  meta       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Outbox notifikasi (email/webhook) yang diproses Edge Function/cron.
create table if not exists public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid references public.profiles(id) on delete cascade,
  letter_id  uuid references public.letters(id) on delete cascade,
  kind       text not null,
  payload    jsonb not null default '{}'::jsonb,
  status     text not null default 'queued',
  attempts   integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  sent_at    timestamptz
);

-- Rate limit sederhana berbasis Postgres (dipakai RPC/Edge Function).
create table if not exists public.rate_limits (
  key          text primary key,
  window_start timestamptz not null default now(),
  count        integer not null default 0
);

-- ============================================================================
-- 2. KOLOM BARU UNTUK UPGRADE DARI v1 (no-op bila sudah ada)
-- ============================================================================

alter table public.profiles add column if not exists banned     boolean not null default false;
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

alter table public.letters add column if not exists sender_name       text;
alter table public.letters add column if not exists recipient_email   text;
alter table public.letters add column if not exists subject           text;
alter table public.letters add column if not exists read_count        integer not null default 0;
alter table public.letters add column if not exists token_expires_at  timestamptz;
alter table public.letters add column if not exists revoked_at        timestamptz;
alter table public.letters add column if not exists max_reads         integer;
alter table public.letters add column if not exists scheduled_at      timestamptz;
alter table public.letters add column if not exists sent_at           timestamptz;
alter table public.letters add column if not exists delivery_status   text not null default 'none';
alter table public.letters add column if not exists attachment_url    text;
alter table public.letters add column if not exists attachment_name   text;
alter table public.letters add column if not exists attachment_type   text;
alter table public.letters add column if not exists attachment_size   integer;
alter table public.letters add column if not exists updated_at        timestamptz not null default now();

alter table public.todos add column if not exists updated_at timestamptz not null default now();
alter table public.journal_entries add column if not exists updated_at timestamptz not null default now();

-- ============================================================================
-- 3. CONSTRAINTS (NOT VALID agar upgrade data lama tidak gagal;
--    baris baru tetap divalidasi penuh)
-- ============================================================================

do $$
declare
  c record;
begin
  for c in
    select * from (values
      ('profiles_role_chk',        'profiles',    'role in (''user'',''admin'')'),
      ('letters_status_chk',      'letters',     'status in (''sent'',''read'')'),
      ('letters_method_chk',      'letters',     'send_method in (''link'',''qr'',''email'')'),
      ('letters_paper_chk',       'letters',     'paper_style in (''scroll'',''classic'',''rose'',''pink'',''ink'')'),
      ('letters_body_len_chk',    'letters',     'char_length(body) between 1 and 2000'),
      ('letters_recipient_len_chk','letters',    'char_length(recipient_name) between 1 and 120'),
      ('letters_subject_len_chk', 'letters',     'subject is null or char_length(subject) <= 160'),
      ('letters_reply_len_chk',   'letters',     'reply is null or char_length(reply) <= 2000'),
      ('letters_reaction_len_chk','letters',     'reaction is null or char_length(reaction) <= 80'),
      ('letters_max_reads_chk',   'letters',     'max_reads is null or max_reads >= 1'),
      ('letters_read_count_chk',  'letters',     'read_count >= 0'),
      ('letters_email_len_chk',   'letters',     'recipient_email is null or char_length(recipient_email) <= 254'),
      ('letters_attach_size_chk', 'letters',     'attachment_size is null or attachment_size between 0 and 5242880'),
      ('letters_delivery_chk',    'letters',     'delivery_status in (''none'',''queued'',''sent'',''failed'')'),
      ('todos_text_len_chk',      'todos',       'char_length(text) between 1 and 500'),
      ('todos_category_len_chk',  'todos',       'char_length(coalesce(category,'''')) <= 40'),
      ('journal_body_len_chk',    'journal_entries', 'char_length(body) between 1 and 20000'),
      ('replies_body_len_chk',    'letter_replies',  'body is null or char_length(body) <= 2000'),
      ('replies_reaction_len_chk','letter_replies',  'reaction is null or char_length(reaction) <= 80'),
      ('replies_author_chk',      'letter_replies',  'author_kind in (''sender'',''recipient'')'),
      ('replies_content_chk',     'letter_replies',  'body is not null or reaction is not null'),
      ('notifications_kind_chk',  'notifications',   'char_length(kind) between 1 and 64'),
      ('notifications_status_chk','notifications',   'status in (''queued'',''sent'',''failed'',''skipped'')')
    ) as t(conname, tbl, expr)
  loop
    if not exists (select 1 from pg_constraint where conname = c.conname) then
      execute format('alter table public.%I add constraint %I check (%s) not valid', c.tbl, c.conname, c.expr);
    end if;
  end loop;
end $$;

-- Token wajib unik (unique constraint sudah ada di v1; pastikan tetap ada)
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'letters_public_token_key') then
    alter table public.letters add constraint letters_public_token_key unique (public_token);
  end if;
end $$;

-- ============================================================================
-- 4. FUNGSI HELPER
-- ============================================================================

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and banned = false
  );
$$;

create or replace function public.is_banned()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select banned from public.profiles where id = auth.uid()), false);
$$;

create or replace function public.can_write()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and not public.is_banned();
$$;

-- Probe kemampuan backend untuk frontend (feature detection & fallback).
create or replace function public.app_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'schema', 2,
    'replies', true,
    'reactions', true,
    'sender_name', true,
    'token_lifecycle', true,
    'scheduled', true,
    'attachments', true,
    'search', true,
    'admin', true,
    'rate_limit', true,
    'storage_bucket', 'letter-assets',
    'server_time', now()
  );
$$;

-- Rate limiter atomik (dipanggil RPC/Edge). true = masih boleh.
create or replace function public.consume_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_window integer := greatest(coalesce(p_window_seconds, 60), 1);
begin
  if p_key is null or p_key = '' then
    return true;
  end if;
  if p_limit is null or p_limit < 1 then
    return true;
  end if;

  insert into public.rate_limits as rl (key, window_start, count)
  values (left(p_key, 200), now(), 1)
  on conflict (key) do update
    set count = case
          when rl.window_start < now() - make_interval(secs => v_window) then 1
          else rl.count + 1
        end,
        window_start = case
          when rl.window_start < now() - make_interval(secs => v_window) then now()
          else rl.window_start
        end
  returning count into v_count;

  return v_count <= p_limit;
end;
$$;

-- ============================================================================
-- 5. TRIGGER
-- ============================================================================

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Proteksi kolom sensitif profiles (role/banned) + updated_at.
--
-- "Trusted" = dipanggil dari psql/SQL editor (tanpa klaim JWT) atau oleh
-- service_role. Ini penting agar admin pertama masih bisa dibuat lewat
-- Dashboard → SQL Editor. Request PostgREST selalu membawa klaim JWT
-- (termasuk anon), jadi tidak bisa menyamar sebagai trusted.
create or replace function public.protect_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claims  text := coalesce(current_setting('request.jwt.claims', true), '');
  v_trusted boolean;
begin
  v_trusted := v_claims = ''
               or coalesce((v_claims::jsonb) ->> 'role', '') = 'service_role';

  if new.id is distinct from old.id then
    raise exception 'Kolom id tidak boleh diubah.' using errcode = '42501';
  end if;

  if new.role is distinct from old.role or new.banned is distinct from old.banned then
    if not (v_trusted or public.is_admin()) then
      raise exception 'Hanya admin yang boleh mengubah role/status akun.' using errcode = '42501';
    end if;

    -- Jangan sampai admin terakhir hilang.
    if old.role = 'admin' and (new.role is distinct from 'admin' or new.banned = true) then
      if (select count(*) from public.profiles where role = 'admin' and banned = false) <= 1 then
        raise exception 'Tidak bisa menonaktifkan admin terakhir.' using errcode = '42501';
      end if;
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- Snapshot nama pengirim + updated_at untuk surat.
-- Pemanggil biasa tidak boleh memalsukan sender_name (selalu diambil dari
-- profil); psql/SQL-Editor/service_role boleh mengisi eksplisit (impor data).
create or replace function public.set_letter_sender_name()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name    text;
  v_claims  text := coalesce(current_setting('request.jwt.claims', true), '');
  v_trusted boolean;
begin
  v_trusted := v_claims = ''
               or coalesce((v_claims::jsonb) ->> 'role', '') = 'service_role';

  if not (v_trusted and coalesce(new.sender_name, '') <> '') then
    select coalesce(nullif(display_name, ''), 'Penulis')
      into v_name
      from public.profiles
      where id = new.sender_id;
    new.sender_name := coalesce(v_name, 'Penulis');
  end if;

  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- Profil otomatis saat user auth baru dibuat.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, role, banned)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), 'Penulis Baru'),
    'user',
    false
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

drop trigger if exists trg_profiles_touch on public.profiles;
create trigger trg_profiles_touch before update on public.profiles
  for each row execute procedure public.protect_profile_update();

-- (insert profil ditangani trigger on_auth_user_created di atas)
-- bersihkan trigger duplikat dari versi sebelumnya
drop trigger if exists trg_profiles_new on public.profiles;

drop trigger if exists trg_letters_sender on public.letters;
create trigger trg_letters_sender before insert or update on public.letters
  for each row execute procedure public.set_letter_sender_name();

drop trigger if exists trg_todos_touch on public.todos;
create trigger trg_todos_touch before update on public.todos
  for each row execute procedure public.touch_updated_at();

drop trigger if exists trg_journal_touch on public.journal_entries;
create trigger trg_journal_touch before update on public.journal_entries
  for each row execute procedure public.touch_updated_at();

-- ============================================================================
-- 6. RPC PUBLIK (penerima tanpa akun; wajib tahu token)
-- ============================================================================

-- v1 dipertahankan agar frontend lama tetap jalan.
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
  where public_token = p_token
    and revoked_at is null
    and (token_expires_at is null or token_expires_at > now())
    and (scheduled_at is null or scheduled_at <= now());
$$;

create or replace function public.mark_letter_read(p_token uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.letters
  set status = 'read',
      read_at = coalesce(read_at, now()),
      read_count = read_count + 1,
      updated_at = now()
  where public_token = p_token
    and revoked_at is null
    and (token_expires_at is null or token_expires_at > now())
    and (scheduled_at is null or scheduled_at <= now());
$$;

create or replace function public.reply_to_letter(p_token uuid, p_reply text, p_reaction text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.letters
  set reply = coalesce(left(nullif(p_reply, ''), 2000), reply),
      reaction = coalesce(left(nullif(p_reaction, ''), 80), reaction),
      replied_at = now(),
      updated_at = now()
  where public_token = p_token
    and revoked_at is null
    and (token_expires_at is null or token_expires_at > now())
    and (scheduled_at is null or scheduled_at <= now());
$$;

-- v2: satu endpoint untuk buka/balas/reaksi + thread + validasi token.
create or replace function public.get_letter_by_token_v2(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  l public.letters%rowtype;
  v_replies jsonb;
begin
  if p_token is null then
    return jsonb_build_object('error', 'not_found');
  end if;
  if not public.consume_rate_limit('open:' || p_token::text, 120, 60) then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  select * into l from public.letters where public_token = p_token;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if l.revoked_at is not null then
    return jsonb_build_object('error', 'revoked');
  end if;
  if l.token_expires_at is not null and l.token_expires_at <= now() then
    return jsonb_build_object('error', 'expired');
  end if;
  if l.max_reads is not null and l.read_count >= l.max_reads then
    return jsonb_build_object('error', 'exhausted');
  end if;
  if l.scheduled_at is not null and l.scheduled_at > now() then
    return jsonb_build_object('error', 'not_yet', 'scheduled_at', l.scheduled_at);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'author_kind', r.author_kind,
           'body', r.body, 'reaction', r.reaction, 'created_at', r.created_at
         ) order by r.created_at), '[]'::jsonb)
    into v_replies
    from public.letter_replies r
    where r.letter_id = l.id;

  return jsonb_build_object(
    'letter', jsonb_build_object(
      'id', l.id,
      'sender_name', l.sender_name,
      'recipient_name', l.recipient_name,
      'subject', l.subject,
      'body', l.body,
      'paper_style', l.paper_style,
      'prangko_img', l.prangko_img,
      'wax_img', l.wax_img,
      'status', l.status,
      'read_at', l.read_at,
      'read_count', l.read_count,
      'max_reads', l.max_reads,
      'reply', l.reply,
      'reaction', l.reaction,
      'created_at', l.created_at,
      'token_expires_at', l.token_expires_at,
      'scheduled_at', l.scheduled_at,
      'attachment_url', l.attachment_url,
      'attachment_name', l.attachment_name,
      'attachment_type', l.attachment_type,
      'attachment_size', l.attachment_size
    ),
    'replies', v_replies
  );
end;
$$;

create or replace function public.letter_action_v2(
  p_token uuid,
  p_action text,
  p_body text default null,
  p_reaction text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  l public.letters%rowtype;
  v_body text;
  v_reaction text;
  v_reply_id uuid;
begin
  if p_token is null then
    return jsonb_build_object('error', 'not_found');
  end if;
  if p_action not in ('read', 'reply', 'react') then
    return jsonb_build_object('error', 'bad_action');
  end if;

  select * into l from public.letters where public_token = p_token;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if l.revoked_at is not null then
    return jsonb_build_object('error', 'revoked');
  end if;
  if l.token_expires_at is not null and l.token_expires_at <= now() then
    return jsonb_build_object('error', 'expired');
  end if;
  if l.scheduled_at is not null and l.scheduled_at > now() then
    return jsonb_build_object('error', 'not_yet');
  end if;

  if p_action = 'read' then
    if l.max_reads is not null and l.read_count >= l.max_reads then
      return jsonb_build_object('error', 'exhausted');
    end if;
    if not public.consume_rate_limit('read:' || p_token::text, 60, 60) then
      return jsonb_build_object('error', 'rate_limited');
    end if;

    update public.letters
       set status = 'read',
           read_at = coalesce(read_at, now()),
           read_count = read_count + 1,
           updated_at = now()
     where id = l.id
     returning * into l;

    insert into public.letter_events (letter_id, event, meta)
    values (l.id, 'read', jsonb_build_object('read_count', l.read_count));

    return jsonb_build_object('ok', true, 'status', l.status,
                              'read_at', l.read_at, 'read_count', l.read_count);
  end if;

  if p_action = 'reply' then
    v_body := btrim(coalesce(p_body, ''));
    if v_body = '' or char_length(v_body) > 2000 then
      return jsonb_build_object('error', 'bad_body');
    end if;
    if not public.consume_rate_limit('reply:' || p_token::text, 10, 3600) then
      return jsonb_build_object('error', 'rate_limited');
    end if;

    insert into public.letter_replies (letter_id, author_kind, body)
    values (l.id, 'recipient', v_body)
    returning id into v_reply_id;

    update public.letters
       set reply = v_body, replied_at = now(), updated_at = now()
     where id = l.id
     returning * into l;

    insert into public.letter_events (letter_id, event, meta)
    values (l.id, 'reply', jsonb_build_object('reply_id', v_reply_id));

    insert into public.notifications (user_id, letter_id, kind, payload)
    values (l.sender_id, l.id, 'letter_reply',
            jsonb_build_object('recipient_name', l.recipient_name, 'reply', v_body));

    return jsonb_build_object('ok', true, 'reply', jsonb_build_object(
      'id', v_reply_id, 'author_kind', 'recipient', 'body', v_body, 'created_at', now()
    ));
  end if;

  -- react
  v_reaction := btrim(coalesce(p_reaction, ''));
  if v_reaction = '' or char_length(v_reaction) > 80 then
    return jsonb_build_object('error', 'bad_reaction');
  end if;
  if not public.consume_rate_limit('react:' || p_token::text, 30, 3600) then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  insert into public.letter_replies (letter_id, author_kind, reaction)
  values (l.id, 'recipient', v_reaction)
  returning id into v_reply_id;

  update public.letters
     set reaction = v_reaction, replied_at = now(), updated_at = now()
   where id = l.id;

  insert into public.letter_events (letter_id, event, meta)
  values (l.id, 'reaction', jsonb_build_object('reaction', v_reaction));

  insert into public.notifications (user_id, letter_id, kind, payload)
  values (l.sender_id, l.id, 'letter_reaction',
          jsonb_build_object('recipient_name', l.recipient_name, 'reaction', v_reaction));

  return jsonb_build_object('ok', true, 'reaction', jsonb_build_object(
    'id', v_reply_id, 'author_kind', 'recipient', 'reaction', v_reaction, 'created_at', now()
  ));
end;
$$;

-- ============================================================================
-- 7. RPC PENCARIAN + PAGINATION (security invoker = RLS tetap berlaku)
-- ============================================================================

create or replace function public.search_letters(
  p_q text default '',
  p_from date default null,
  p_to date default null,
  p_limit integer default 20,
  p_offset integer default 0
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
with base as (
  select *
  from public.letters
  where sender_id = auth.uid()
    and (coalesce(p_q, '') = ''
         or recipient_name ilike '%' || p_q || '%'
         or coalesce(sender_name, '') ilike '%' || p_q || '%'
         or coalesce(subject, '') ilike '%' || p_q || '%'
         or body ilike '%' || p_q || '%')
    and (p_from is null or created_at >= p_from)
    and (p_to is null or created_at < (p_to + interval '1 day'))
),
page as (
  select * from base
  order by created_at desc
  limit greatest(least(coalesce(p_limit, 20), 100), 1)
  offset greatest(coalesce(p_offset, 0), 0)
)
select jsonb_build_object(
  'total', (select count(*) from base),
  'items', coalesce((select jsonb_agg(to_jsonb(p)) from page p), '[]'::jsonb)
);
$$;

create or replace function public.search_todos(
  p_q text default '',
  p_from date default null,
  p_to date default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
with base as (
  select *
  from public.todos
  where user_id = auth.uid()
    and (coalesce(p_q, '') = '' or text ilike '%' || p_q || '%')
    and (p_from is null or due_date >= p_from)
    and (p_to is null or due_date <= p_to)
),
page as (
  select * from base
  order by due_date desc, created_at desc
  limit greatest(least(coalesce(p_limit, 50), 200), 1)
  offset greatest(coalesce(p_offset, 0), 0)
)
select jsonb_build_object(
  'total', (select count(*) from base),
  'items', coalesce((select jsonb_agg(to_jsonb(p)) from page p), '[]'::jsonb)
);
$$;

create or replace function public.search_journal(
  p_q text default '',
  p_from date default null,
  p_to date default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
with base as (
  select *
  from public.journal_entries
  where user_id = auth.uid()
    and (coalesce(p_q, '') = '' or body ilike '%' || p_q || '%')
    and (p_from is null or entry_date >= p_from)
    and (p_to is null or entry_date <= p_to)
),
page as (
  select * from base
  order by entry_date desc, created_at desc
  limit greatest(least(coalesce(p_limit, 50), 200), 1)
  offset greatest(coalesce(p_offset, 0), 0)
)
select jsonb_build_object(
  'total', (select count(*) from base),
  'items', coalesce((select jsonb_agg(to_jsonb(p)) from page p), '[]'::jsonb)
);
$$;

-- ============================================================================
-- 8. RPC ADMIN (cek is_admin di server)
-- ============================================================================

create or replace function public.get_admin_stats()
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v json;
begin
  if not public.is_admin() then
    raise exception 'Akses ditolak: hanya admin.' using errcode = '42501';
  end if;

  select json_build_object(
    'total_users',     (select count(*) from public.profiles),
    'total_letters',   (select count(*) from public.letters),
    'read_letters',    (select count(*) from public.letters where status = 'read'),
    'total_journals',  (select count(*) from public.journal_entries),
    'total_todos',     (select count(*) from public.todos),
    'banned_users',    (select count(*) from public.profiles where banned),
    'replies',         (select count(*) from public.letter_replies),
    'active_letters',  (select count(*) from public.letters where revoked_at is null),
    'expired_letters', (select count(*) from public.letters where token_expires_at is not null and token_expires_at <= now())
  ) into v;
  return v;
end;
$$;

create or replace function public.admin_list_users(
  p_q text default '',
  p_limit integer default 20,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'Akses ditolak: hanya admin.' using errcode = '42501';
  end if;

  with base as (
    select p.id, p.display_name, p.role, p.banned, p.created_at, u.email
    from public.profiles p
    left join auth.users u on u.id = p.id
    where coalesce(p_q, '') = ''
       or coalesce(p.display_name, '') ilike '%' || p_q || '%'
       or coalesce(u.email, '') ilike '%' || p_q || '%'
  ),
  page as (
    select * from base
    order by created_at desc
    limit greatest(least(coalesce(p_limit, 20), 100), 1)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from base),
    'items', coalesce((select jsonb_agg(to_jsonb(page)) from page), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

create or replace function public.admin_set_role(p_user uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Akses ditolak: hanya admin.' using errcode = '42501';
  end if;
  if p_role not in ('user', 'admin') then
    raise exception 'Role tidak valid.' using errcode = '22023';
  end if;
  update public.profiles set role = p_role, updated_at = now() where id = p_user;
  if not found then
    raise exception 'User tidak ditemukan.' using errcode = 'P0002';
  end if;
  return jsonb_build_object('ok', true, 'id', p_user, 'role', p_role);
end;
$$;

create or replace function public.admin_set_banned(p_user uuid, p_banned boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Akses ditolak: hanya admin.' using errcode = '42501';
  end if;
  if p_user = auth.uid() and p_banned then
    raise exception 'Tidak bisa memblokir akun sendiri.' using errcode = '22023';
  end if;
  update public.profiles set banned = coalesce(p_banned, false), updated_at = now() where id = p_user;
  if not found then
    raise exception 'User tidak ditemukan.' using errcode = 'P0002';
  end if;
  return jsonb_build_object('ok', true, 'id', p_user, 'banned', coalesce(p_banned, false));
end;
$$;

create or replace function public.admin_list_letters(
  p_q text default '',
  p_limit integer default 20,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'Akses ditolak: hanya admin.' using errcode = '42501';
  end if;

  with base as (
    select id, sender_id, sender_name, recipient_name, subject, status,
           read_count, created_at, read_at, revoked_at, token_expires_at,
           delivery_status, left(body, 280) as body_preview
    from public.letters
    where coalesce(p_q, '') = ''
       or coalesce(recipient_name, '') ilike '%' || p_q || '%'
       or coalesce(sender_name, '') ilike '%' || p_q || '%'
       or coalesce(subject, '') ilike '%' || p_q || '%'
       or body ilike '%' || p_q || '%'
  ),
  page as (
    select * from base
    order by created_at desc
    limit greatest(least(coalesce(p_limit, 20), 100), 1)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from base),
    'items', coalesce((select jsonb_agg(to_jsonb(page)) from page), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

create or replace function public.admin_delete_letter(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Akses ditolak: hanya admin.' using errcode = '42501';
  end if;
  delete from public.letters where id = p_id;
  return jsonb_build_object('ok', true, 'deleted', p_id);
end;
$$;

-- ============================================================================
-- 9. ROW LEVEL SECURITY
-- ============================================================================

alter table public.profiles        enable row level security;
alter table public.letters         enable row level security;
alter table public.todos           enable row level security;
alter table public.journal_entries enable row level security;
alter table public.letter_replies  enable row level security;
alter table public.letter_events   enable row level security;
alter table public.notifications   enable row level security;
alter table public.rate_limits     enable row level security;

-- Bersihkan policy v1 + policy v2 (agar idempotent)
drop policy if exists "Lihat profil sendiri" on public.profiles;
drop policy if exists "Update profil sendiri" on public.profiles;
drop policy if exists "Insert profil sendiri" on public.profiles;
drop policy if exists "Pengirim kelola surat sendiri" on public.letters;
drop policy if exists "Pemilik kelola todo sendiri" on public.todos;
drop policy if exists "Pemilik kelola jurnal sendiri" on public.journal_entries;

drop policy if exists profiles_select_own   on public.profiles;
drop policy if exists profiles_select_admin on public.profiles;
drop policy if exists profiles_update_own   on public.profiles;
drop policy if exists profiles_update_admin on public.profiles;
drop policy if exists profiles_insert_own   on public.profiles;

create policy profiles_select_own on public.profiles
  for select using (auth.uid() = id);
create policy profiles_select_admin on public.profiles
  for select using (public.is_admin());
create policy profiles_update_own on public.profiles
  for update using (auth.uid() = id and not public.is_banned())
  with check (auth.uid() = id);
create policy profiles_update_admin on public.profiles
  for update using (public.is_admin())
  with check (public.is_admin());
create policy profiles_insert_own on public.profiles
  for insert with check (auth.uid() = id and role = 'user' and banned = false);

drop policy if exists letters_owner  on public.letters;
drop policy if exists letters_admin  on public.letters;
create policy letters_owner on public.letters
  for all using (auth.uid() = sender_id and public.can_write())
  with check (auth.uid() = sender_id and public.can_write());
create policy letters_admin on public.letters
  for all using (public.is_admin())
  with check (public.is_admin());

drop policy if exists todos_owner on public.todos;
create policy todos_owner on public.todos
  for all using (auth.uid() = user_id and public.can_write())
  with check (auth.uid() = user_id and public.can_write());

drop policy if exists journal_owner on public.journal_entries;
create policy journal_owner on public.journal_entries
  for all using (auth.uid() = user_id and public.can_write())
  with check (auth.uid() = user_id and public.can_write());

drop policy if exists replies_sender_select on public.letter_replies;
drop policy if exists replies_sender_insert on public.letter_replies;
create policy replies_sender_select on public.letter_replies
  for select using (
    exists (select 1 from public.letters l
            where l.id = letter_id and l.sender_id = auth.uid() and public.can_write())
  );
create policy replies_sender_insert on public.letter_replies
  for insert with check (
    author_kind = 'sender'
    and exists (select 1 from public.letters l
                where l.id = letter_id and l.sender_id = auth.uid() and public.can_write())
  );

drop policy if exists notifications_own on public.notifications;
create policy notifications_own on public.notifications
  for select using (auth.uid() = user_id);
drop policy if exists notifications_own_update on public.notifications;
create policy notifications_own_update on public.notifications
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- letter_events & rate_limits: tanpa policy (hanya definer/service role).

-- ============================================================================
-- 10. INDEX
-- ============================================================================

create index if not exists idx_letters_sender      on public.letters (sender_id, created_at desc);
create index if not exists idx_letters_token       on public.letters (public_token);
create index if not exists idx_letters_active      on public.letters (public_token) where revoked_at is null;
create index if not exists idx_todos_user          on public.todos (user_id, due_date desc);
create index if not exists idx_journal_user        on public.journal_entries (user_id, entry_date desc);
create index if not exists idx_replies_letter      on public.letter_replies (letter_id, created_at);
create index if not exists idx_events_letter       on public.letter_events (letter_id, created_at desc);
create index if not exists idx_notifications_user  on public.notifications (user_id, created_at desc);
create index if not exists idx_notifications_queue on public.notifications (status) where status = 'queued';
create index if not exists idx_rate_limits_window  on public.rate_limits (window_start);

-- Trigram index untuk pencarian parsial (nama/isi/subjek)
create index if not exists idx_letters_trgm on public.letters
  using gin ((coalesce(recipient_name, '') || ' ' || coalesce(sender_name, '') || ' ' || coalesce(subject, '') || ' ' || body) gin_trgm_ops);
create index if not exists idx_todos_trgm on public.todos using gin (text gin_trgm_ops);
create index if not exists idx_journal_trgm on public.journal_entries using gin (body gin_trgm_ops);

-- ============================================================================
-- 11. GRANT / LEAST PRIVILEGE
-- ============================================================================

revoke all on public.profiles         from anon;
revoke all on public.letters          from anon;
revoke all on public.todos            from anon;
revoke all on public.journal_entries  from anon;
revoke all on public.letter_replies   from anon;
revoke all on public.letter_events    from anon;
revoke all on public.notifications    from anon;
revoke all on public.rate_limits      from anon;

grant select, insert, update, delete on public.profiles         to authenticated;
grant select, insert, update, delete on public.letters          to authenticated;
grant select, insert, update, delete on public.todos            to authenticated;
grant select, insert, update, delete on public.journal_entries  to authenticated;
grant select, insert on public.letter_replies                   to authenticated;
grant select, update on public.notifications                    to authenticated;

-- Admin RPC membutuhkan akses baca ke auth.users (security definer milik postgres).
grant usage on schema public to anon, authenticated;

-- Cabut default PUBLIC execute dari semua fungsi milik project ini.
revoke all on function public.app_capabilities() from public;
revoke all on function public.consume_rate_limit(text, integer, integer) from public;
revoke all on function public.is_admin() from public;
revoke all on function public.is_banned() from public;
revoke all on function public.can_write() from public;
revoke all on function public.get_letter_by_token(uuid) from public;
revoke all on function public.mark_letter_read(uuid) from public;
revoke all on function public.reply_to_letter(uuid, text, text) from public;
revoke all on function public.get_letter_by_token_v2(uuid) from public;
revoke all on function public.letter_action_v2(uuid, text, text, text) from public;
revoke all on function public.search_letters(text, date, date, integer, integer) from public;
revoke all on function public.search_todos(text, date, date, integer, integer) from public;
revoke all on function public.search_journal(text, date, date, integer, integer) from public;
revoke all on function public.get_admin_stats() from public;
revoke all on function public.admin_list_users(text, integer, integer) from public;
revoke all on function public.admin_set_role(uuid, text) from public;
revoke all on function public.admin_set_banned(uuid, boolean) from public;
revoke all on function public.admin_list_letters(text, integer, integer) from public;
revoke all on function public.admin_delete_letter(uuid) from public;

-- Rate limiter hanya untuk server (Edge Functions memakai service key).
-- Klien anon/authenticated TIDAK boleh memanggilnya langsung.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.consume_rate_limit(text, integer, integer) to service_role';
  end if;
end $$;

grant execute on function public.app_capabilities() to anon, authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_banned() to authenticated;
grant execute on function public.can_write() to authenticated;
grant execute on function public.get_letter_by_token(uuid) to anon, authenticated;
grant execute on function public.mark_letter_read(uuid) to anon, authenticated;
grant execute on function public.reply_to_letter(uuid, text, text) to anon, authenticated;
grant execute on function public.get_letter_by_token_v2(uuid) to anon, authenticated;
grant execute on function public.letter_action_v2(uuid, text, text, text) to anon, authenticated;
grant execute on function public.search_letters(text, date, date, integer, integer) to authenticated;
grant execute on function public.search_todos(text, date, date, integer, integer) to authenticated;
grant execute on function public.search_journal(text, date, date, integer, integer) to authenticated;
grant execute on function public.get_admin_stats() to authenticated;
grant execute on function public.admin_list_users(text, integer, integer) to authenticated;
grant execute on function public.admin_set_role(uuid, text) to authenticated;
grant execute on function public.admin_set_banned(uuid, boolean) to authenticated;
grant execute on function public.admin_list_letters(text, integer, integer) to authenticated;
grant execute on function public.admin_delete_letter(uuid) to authenticated;

-- ============================================================================
-- 12. STORAGE (bucket opsional untuk lampiran & prangko custom)
-- ============================================================================

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('letter-assets', 'letter-assets', true, 5242880,
            array['image/png', 'image/jpeg', 'image/webp'])
    on conflict (id) do update
      set public = excluded.public,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;

    execute 'drop policy if exists "vm_assets_read" on storage.objects';
    execute 'create policy "vm_assets_read" on storage.objects for select using (bucket_id = ''letter-assets'')';
    execute 'drop policy if exists "vm_assets_insert" on storage.objects';
    execute 'create policy "vm_assets_insert" on storage.objects for insert with check (bucket_id = ''letter-assets'' and auth.uid()::text = (storage.foldername(name))[1])';
    execute 'drop policy if exists "vm_assets_update" on storage.objects';
    execute 'create policy "vm_assets_update" on storage.objects for update using (bucket_id = ''letter-assets'' and auth.uid()::text = (storage.foldername(name))[1])';
    execute 'drop policy if exists "vm_assets_delete" on storage.objects';
    execute 'create policy "vm_assets_delete" on storage.objects for delete using (bucket_id = ''letter-assets'' and auth.uid()::text = (storage.foldername(name))[1])';
  end if;
exception
  when insufficient_privilege then
    raise notice 'Lewati pembuatan policy storage (bukan owner storage.objects). Buat manual di Dashboard → Storage → Policies.';
end $$;

-- ============================================================================
-- SELESAI
-- ============================================================================
-- <<< END 0001_vintage_mail_v2.sql
