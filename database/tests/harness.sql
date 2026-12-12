-- =====================================================================
-- harness.sql
-- Stub Supabase runtime objects so that the Vintage-Mail schema can be
-- applied and tested on a plain PostgreSQL instance.
-- NEVER run this against the real Supabase project.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Roles used by Supabase / PostgREST
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- auth schema
-- ---------------------------------------------------------------------
create schema if not exists auth;

create table if not exists auth.users (
  id                  uuid primary key default gen_random_uuid(),
  email               text unique,
  encrypted_password  text,
  raw_user_meta_data  jsonb not null default '{}'::jsonb,
  created_at          timestamptz not null default now()
);

-- Equivalent of Supabase's auth.uid(): reads the JWT `sub` claim that
-- PostgREST injects via `request.jwt.claims`.
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(
           (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'sub',
           ''
         )::uuid
$$;

create or replace function auth.role()
returns text
language sql
stable
as $$
  select coalesce(
           (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role',
           current_user)
$$;

-- ---------------------------------------------------------------------
-- storage schema (minimal surface used by the migration)
-- ---------------------------------------------------------------------
create schema if not exists storage;

create table if not exists storage.buckets (
  id                 text primary key,
  name               text not null,
  public             boolean not null default false,
  file_size_limit    bigint,
  allowed_mime_types text[],
  created_at         timestamptz not null default now()
);

create table if not exists storage.objects (
  id          uuid primary key default gen_random_uuid(),
  bucket_id   text references storage.buckets (id),
  name        text not null,
  owner       uuid,
  metadata    jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table storage.objects enable row level security;

-- Supabase built-in: returns all path segments except the last one.
create or replace function storage.foldername(name text)
returns text[]
language sql
immutable
as $$
  select (string_to_array(name, '/'))[1 : greatest(array_length(string_to_array(name, '/'), 1) - 1, 0)]
$$;

-- ---------------------------------------------------------------------
-- Supertest helper: impersonate a JWT subject for RLS tests.
--   select tests.login('<uuid>');
-- ---------------------------------------------------------------------
create schema if not exists tests;

create or replace function tests.login(p_user uuid, p_role text default 'authenticated')
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_user, 'role', p_role)::text, false);
  execute format('set role %I', p_role);
end
$$;

create or replace function tests.logout()
returns void
language plpgsql
as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', false);
end
$$;

-- ---------------------------------------------------------------------
-- Grants that real Supabase already provides
-- ---------------------------------------------------------------------
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid()  to anon, authenticated, service_role;
grant execute on function auth.role() to anon, authenticated, service_role;

grant usage on schema storage to authenticated, service_role;
grant execute on function storage.foldername(text) to authenticated, service_role;
