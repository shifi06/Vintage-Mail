-- =====================================================================
-- 0001_v2.test.sql — RLS + RPC behavioural tests for the Vintage-Mail
-- v2 schema.  Run AFTER harness.sql and the migration.
--
--   psql -v ON_ERROR_STOP=1 -d vmtest -f database/tests/0001_v2.test.sql
--
-- Exits non-zero when any check fails.
-- =====================================================================

\set ON_ERROR_STOP on

-- ---------------------------------------------------------------------
-- assertion helpers
-- ---------------------------------------------------------------------
create table if not exists tests.results (
  id     serial primary key,
  name   text,
  ok     boolean,
  detail text
);
truncate tests.results restart identity;

-- security definer: boleh dipanggil dari dalam konteks role lain (RLS aktif)
create or replace function tests.ok(p_name text, p_ok boolean, p_detail text default '')
returns void
language plpgsql
security definer
set search_path = tests
as $$
begin
  insert into tests.results (name, ok, detail)
  values (p_name, coalesce(p_ok, false), left(coalesce(p_detail, ''), 400));
end
$$;

-- Returns the SQLSTATE of the failing statement, or NULL if it succeeded.
create or replace function tests.fails(p_sql text)
returns text
language plpgsql
security invoker
as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate;
end
$$;

grant usage on schema tests to anon, authenticated;
grant execute on function tests.fails(text) to anon, authenticated;
grant execute on function tests.ok(text, boolean, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- seed
-- ---------------------------------------------------------------------
-- Fixed UUIDs
--   A = ...0001  (sender, normal user)
--   B = ...0002  (other normal user)
--   C = ...0003  (user that will be banned)
--   X = ...0009  (admin)
delete from public.letter_events;
delete from public.rate_limits;
delete from public.notifications;
delete from public.letter_replies;
delete from public.letters;
delete from public.todos;
delete from public.journal_entries;
delete from public.profiles;
delete from auth.users;

insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'alice@example.com', '{"display_name":"Alice"}'),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.com',   '{"display_name":"Bob"}'),
  ('33333333-3333-3333-3333-333333333333', 'carol@example.com', '{"display_name":"Carol"}'),
  ('99999999-9999-9999-9999-999999999999', 'root@example.com',  '{"display_name":"Root"}');

update public.profiles set role = 'admin' where id = '99999999-9999-9999-9999-999999999999';

-- ---------------------------------------------------------------------
-- TEST BLOCK
-- ---------------------------------------------------------------------
do $tests$
declare
  v_a uuid := '11111111-1111-1111-1111-111111111111';
  v_b uuid := '22222222-2222-2222-2222-222222222222';
  v_c uuid := '33333333-3333-3333-3333-333333333333';
  v_x uuid := '99999999-9999-9999-9999-999999999999';
  v_token uuid;
  v_token2 uuid;
  v_cnt int;
  v_role text;
  v_ok boolean;
  v_detail text;
  v_res jsonb;
  v_err text;
  v_notif int;
begin
  ------------------------------------------------------------------
  -- 0. profile bootstrap
  ------------------------------------------------------------------
  select count(*) into v_cnt from public.profiles;
  perform tests.ok('signup trigger creates 4 profiles', v_cnt = 4, 'count=' || v_cnt);

  select display_name into v_detail from public.profiles where id = v_a;
  perform tests.ok('signup trigger copies display_name', v_detail = 'Alice', v_detail);
  perform tests.ok('signup trigger forces role=user',
    (select role from public.profiles where id = v_a) = 'user');

  ------------------------------------------------------------------
  -- 1. Alice inserts her own letter
  ------------------------------------------------------------------
  execute 'set role authenticated';
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', v_a, 'role', 'authenticated')::text, false);
  insert into public.letters (sender_id, recipient_name, subject, body, paper_style, public_token)
  values (v_a, 'Budi', 'Halo', 'Isi surat', 'classic', gen_random_uuid())
  returning public_token into v_token;
  execute 'reset role';

  perform tests.ok('alice can insert her own letter', v_token is not null);
  perform tests.ok('sender_name auto-filled from profile',
    (select sender_name from public.letters where public_token = v_token) = 'Alice',
    (select sender_name from public.letters where public_token = v_token));

  -- second letter, will be expired
  insert into public.letters (sender_id, recipient_name, subject, body, public_token, token_expires_at)
  values (v_a, 'Siti', 'Kedaluwarsa', 'Isi', gen_random_uuid(), now() - interval '1 hour')
  returning public_token into v_token2;

  ------------------------------------------------------------------
  -- 2. Bob cannot touch Alice's data
  ------------------------------------------------------------------
  execute 'set role authenticated';
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', v_b, 'role', 'authenticated')::text, false);

  select count(*) into v_cnt from public.letters;
  perform tests.ok('bob cannot SELECT alice letters', v_cnt = 0, 'count=' || v_cnt);

  update public.letters set subject = 'hacked' where public_token = v_token;
  get diagnostics v_cnt = row_count;
  perform tests.ok('bob cannot UPDATE alice letter', v_cnt = 0, 'rows=' || v_cnt);

  delete from public.letters where public_token = v_token;
  get diagnostics v_cnt = row_count;
  perform tests.ok('bob cannot DELETE alice letter', v_cnt = 0, 'rows=' || v_cnt);

  -- insert with someone else's sender_id
  v_err := tests.fails(format(
    'insert into public.letters (sender_id, recipient_name, body, public_token) values (%L, %L, %L, gen_random_uuid())',
    v_a, 'Palsu', 'spoof'));
  perform tests.ok('bob cannot forge sender_id', v_err = '42501', 'sqlstate=' || coalesce(v_err, 'none'));

  -- profile visibility
  select count(*) into v_cnt from public.profiles;
  perform tests.ok('bob sees only his own profile', v_cnt = 1, 'count=' || v_cnt);

  -- profile privilege escalation
  v_err := tests.fails(format('update public.profiles set role = ''admin'' where id = %L', v_b));
  execute 'reset role';
  select role into v_role from public.profiles where id = v_b;
  perform tests.ok('user cannot promote self to admin', v_err = '42501' and v_role = 'user',
                   'sqlstate=' || coalesce(v_err, 'none') || ' role=' || v_role);

  execute 'set role authenticated';
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', v_b, 'role', 'authenticated')::text, false);
  v_err := tests.fails('update public.profiles set banned = true');
  execute 'reset role';
  perform tests.ok('user cannot ban self', v_err = '42501', 'sqlstate=' || coalesce(v_err, 'none'));

  execute 'set role authenticated';
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', v_b, 'role', 'authenticated')::text, false);
  v_err := tests.fails(format('insert into public.profiles (id, display_name) values (%L, %L)', v_a, 'Fake'));
  execute 'reset role';
  perform tests.ok('user cannot insert profile for another user', v_err = '42501',
                   'sqlstate=' || coalesce(v_err, 'none'));

  ------------------------------------------------------------------
  -- 3. anon cannot touch tables, but can use public RPCs
  ------------------------------------------------------------------
  execute 'set role anon';
  perform set_config('request.jwt.claims', '', false);

  v_err := tests.fails('select * from public.letters');
  perform tests.ok('anon has no table access to letters', v_err = '42501', 'sqlstate=' || coalesce(v_err, 'none'));

  v_err := tests.fails('select * from public.profiles');
  perform tests.ok('anon has no table access to profiles', v_err = '42501', 'sqlstate=' || coalesce(v_err, 'none'));

  v_res := public.get_letter_by_token_v2(v_token);
  perform tests.ok('anon can open letter by token', v_res ? 'letter', v_res::text);
  perform tests.ok('anon sees sender_name', v_res->'letter'->>'sender_name' = 'Alice',
                   coalesce(v_res->'letter'->>'sender_name', 'NULL'));

  v_res := public.get_letter_by_token_v2(v_token2);
  perform tests.ok('expired token rejected', v_res->>'error' = 'expired', v_res::text);

  v_res := public.get_letter_by_token_v2(gen_random_uuid());
  perform tests.ok('unknown token rejected', v_res->>'error' = 'not_found', v_res::text);

  execute 'reset role';

  ------------------------------------------------------------------
  -- 4. anon reply / reaction + notification fan-out
  ------------------------------------------------------------------
  execute 'set role anon';
  v_res := public.letter_action_v2(v_token, 'reply', 'Terima kasih!', null);
  perform tests.ok('anon can reply via RPC', v_res->>'ok' = 'true', v_res::text);

  v_res := public.letter_action_v2(v_token, 'react', null, 'love');
  perform tests.ok('anon can react via RPC', v_res->>'ok' = 'true', v_res::text);

  v_res := public.letter_action_v2(v_token, 'reply', '', null);
  perform tests.ok('empty reply rejected', v_res->>'error' = 'bad_body', v_res::text);
  execute 'reset role';

  select count(*) into v_notif from public.notifications where user_id = v_a;
  perform tests.ok('sender notified about reply+reaction', v_notif = 2, 'count=' || v_notif);

  select count(*) into v_cnt from public.letter_replies where letter_id =
    (select id from public.letters where public_token = v_token);
  perform tests.ok('reply thread persisted', v_cnt = 2, 'count=' || v_cnt);

  -- Bob must not see Alice's notifications or the reply thread
  execute 'set role authenticated';
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', v_b, 'role', 'authenticated')::text, false);
  select count(*) into v_cnt from public.notifications;
  perform tests.ok('bob cannot see alice notifications', v_cnt = 0, 'count=' || v_cnt);
  select count(*) into v_cnt from public.letter_replies;
  perform tests.ok('bob cannot see alice reply thread', v_cnt = 0, 'count=' || v_cnt);

  ------------------------------------------------------------------
  -- 5. todos & journal isolation
  ------------------------------------------------------------------
  insert into public.todos (user_id, text, due_date) values (v_b, 'beli susu', current_date);
  select count(*) into v_cnt from public.todos;
  perform tests.ok('bob sees own todo', v_cnt = 1, 'count=' || v_cnt);
  v_err := tests.fails(format('insert into public.todos (user_id, text, due_date) values (%L, %L, current_date)', v_a, 'spoof'));
  perform tests.ok('bob cannot create todo for alice', v_err = '42501', 'sqlstate=' || coalesce(v_err, 'none'));

  insert into public.journal_entries (user_id, body, entry_date) values (v_b, 'hari ini', current_date);
  select count(*) into v_cnt from public.journal_entries;
  perform tests.ok('bob sees own journal', v_cnt = 1, 'count=' || v_cnt);
  select count(*) into v_cnt from public.journal_entries where user_id = v_a;
  perform tests.ok('bob sees no alice journal', v_cnt = 0, 'count=' || v_cnt);

  ------------------------------------------------------------------
  -- 6. search RPCs are scoped to caller
  ------------------------------------------------------------------
  v_res := public.search_letters('', null, null, 50, 0);
  perform tests.ok('bob search returns 0 letters', (v_res->>'total')::int = 0, v_res::text);
  execute 'reset role';

  execute 'set role authenticated';
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', v_a, 'role', 'authenticated')::text, false);
  v_res := public.search_letters('', null, null, 50, 0);
  perform tests.ok('alice search returns 2 letters', (v_res->>'total')::int = 2, v_res::text);
  v_res := public.search_letters('Halo', null, null, 50, 0);
  perform tests.ok('alice search filters by keyword', (v_res->>'total')::int = 1, v_res::text);
  v_res := public.search_letters('zzz', null, null, 50, 0);
  perform tests.ok('alice search no match', (v_res->>'total')::int = 0, v_res::text);
  execute 'reset role';

  ------------------------------------------------------------------
  -- 7. admin surface
  ------------------------------------------------------------------
  execute 'set role authenticated';
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', v_b, 'role', 'authenticated')::text, false);
  v_err := tests.fails('select public.admin_list_users(null, 50, 0)');
  perform tests.ok('non-admin blocked from admin_list_users', v_err is not null, 'sqlstate=' || coalesce(v_err, 'none'));
  execute 'reset role';

  execute 'set role authenticated';
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', v_x, 'role', 'authenticated')::text, false);
  v_res := public.admin_list_users(null, 50, 0);
  perform tests.ok('admin lists users', (v_res->>'total')::int = 4, v_res::text);

  v_res := public.admin_set_banned(v_c, true);
  perform tests.ok('admin can ban user', v_res->>'ok' = 'true', v_res::text);
  v_res := public.get_admin_stats();
  perform tests.ok('admin stats returns totals',
    v_res ? 'total_users' and (v_res->>'total_users')::int = 4, v_res::text);

  v_err := tests.fails(format('select public.admin_set_banned(%L, true)', v_x));
  perform tests.ok('last admin cannot be disabled', v_err is not null, 'sqlstate=' || coalesce(v_err, 'none'));
  execute 'reset role';

  -- banned user can no longer write
  execute 'set role authenticated';
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', v_c, 'role', 'authenticated')::text, false);
  v_err := tests.fails(format(
    'insert into public.letters (sender_id, recipient_name, body, public_token) values (%L, %L, %L, gen_random_uuid())',
    v_c, 'X', 'blocked'));
  perform tests.ok('banned user cannot create letters', v_err = '42501', 'sqlstate=' || coalesce(v_err, 'none'));
  execute 'reset role';

  ------------------------------------------------------------------
  -- 8. rate limiting
  ------------------------------------------------------------------
  execute 'set role anon';
  declare
    v_calls int := 0;
    v_last  jsonb;
  begin
    for i in 1..200 loop
      v_calls := i;
      v_last := public.get_letter_by_token_v2(v_token);
      if v_last->>'error' = 'rate_limited' then
        exit;
      end if;
    end loop;
    perform tests.ok('open-letter rate limit engages', v_last->>'error' = 'rate_limited',
                     'stopped at call ' || v_calls);
  end;
  execute 'reset role';
end
$tests$;

-- ---------------------------------------------------------------------
-- rate limiter privilege: hanya service_role yang boleh memanggil langsung
-- ---------------------------------------------------------------------
select tests.login(gen_random_uuid(), 'authenticated');
do $$
begin
  begin
    perform public.consume_rate_limit('unit:direct:auth', 5, 60);
    perform tests.ok('authenticated cannot call consume_rate_limit directly', false, 'no error raised');
  exception when insufficient_privilege then
    perform tests.ok('authenticated cannot call consume_rate_limit directly', true, 'sqlstate=42501');
  end;
end $$;

select tests.login(gen_random_uuid(), 'service_role');
do $$
declare v boolean; v_ok boolean;
begin
  begin
    v := public.consume_rate_limit('unit:direct:service', 5, 60);
    v_ok := (v is true);
  exception when others then
    v_ok := false;
  end;
  reset role;
  perform tests.ok('service_role can call consume_rate_limit directly', v_ok, 'returns=' || coalesce(v::text, 'error'));
end $$;
select tests.logout();

-- ---------------------------------------------------------------------
-- report
-- ---------------------------------------------------------------------
\echo
\echo '================ TEST RESULTS ================'
select id, case when ok then 'PASS' else 'FAIL' end as result, name, detail
from tests.results order by id;

do $$
declare
  v_fail int;
  v_total int;
begin
  select count(*) filter (where not ok), count(*) into v_fail, v_total from tests.results;
  raise notice '% / % checks passed', v_total - v_fail, v_total;
  if v_fail > 0 then
    raise exception '% CHECK(S) FAILED', v_fail;
  end if;
end
$$;
