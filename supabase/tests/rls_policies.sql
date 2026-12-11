-- Row Level Security and write-function checks. Runs in CI after
-- schema_rules.sql, in the same psql session, against plain Postgres with the
-- stub in auth_stub.sql. Any failed expectation raises.
\set ON_ERROR_STOP 1

create or replace function pg_temp.expect_error(sql text, label text)
returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'EXPECTED FAILURE DID NOT HAPPEN: %', label;
exception
  when others then
    if sqlerrm like 'EXPECTED FAILURE%' then raise; end if;
    raise notice 'ok (rejected): % [%]', label, sqlerrm;
end;
$$;

create or replace function pg_temp.expect(ok boolean, label text)
returns void language plpgsql as $$
begin
  if ok is not true then
    raise exception 'EXPECTATION FAILED: %', label;
  end if;
  raise notice 'ok: %', label;
end;
$$;

grant execute on function pg_temp.expect_error(text, text) to anon, authenticated;
grant execute on function pg_temp.expect(boolean, text) to anon, authenticated;

-- Act as a signed-in user (or nobody, for the anon key).
create or replace function pg_temp.act_as(uid uuid) returns void
language plpgsql as $$
begin
  reset role;
  if uid is null then
    perform set_config('request.jwt.claims', '', false);
    set role anon;
  else
    perform set_config('request.jwt.claims', json_build_object('sub', uid)::text, false);
    set role authenticated;
  end if;
end;
$$;
grant execute on function pg_temp.act_as(uuid) to anon, authenticated;

-- Cast: A = new member, B = another member, S = staff, D = admin,
-- O = staff at another gym, N = signed in but never joined.
insert into auth.users values
  ('aaaaaaaa-0000-0000-0000-000000000000'),
  ('bbbbbbbb-0000-0000-0000-000000000000'),
  ('55555555-0000-0000-0000-000000000000'),
  ('dddddddd-0000-0000-0000-000000000000'),
  ('00000000-0000-0000-0000-0000000000ff'),
  ('eeeeeeee-0000-0000-0000-000000000000');
insert into public.gyms (id, name, created_at)
values ('00000000-0000-0000-0000-000000000002', 'Other Gym', now() + interval '1 day');
insert into public.members
  (id, gym_id, full_name, role, status, privacy_consent_at, privacy_notice_version)
values
  ('bbbbbbbb-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000001',
   'Bea', 'member', 'active', now(), 't'),
  ('55555555-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000001',
   'Sam Staff', 'staff', 'active', now(), 't'),
  ('dddddddd-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000001',
   'Dee Admin', 'admin', 'active', now(), 't'),
  ('00000000-0000-0000-0000-0000000000ff', '00000000-0000-0000-0000-000000000002',
   'Other Staff', 'staff', 'active', now(), 't');
insert into public.check_ins (gym_id, member_id, checked_in_at, day_key, counted, method)
values ('00000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000',
        '2026-11-23 07:30+08', '2026-11-23', true, 'qr');
insert into public.xp_ledger (gym_id, member_id, amount, kind, ref)
values ('00000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000',
        50, 'check_in', '2026-11-23');

-- Signed out (anon key): nothing at all ---------------------------------------
select pg_temp.act_as(null);
select pg_temp.expect_error($$ select count(*) from public.members $$, 'anon reads members');
select pg_temp.expect_error($$ select count(*) from public.gyms $$, 'anon reads gyms');
select pg_temp.expect_error($$ select public.join_gym('X', null, false, 'v1') $$, 'anon joins');
select pg_temp.expect_error($$ select public.delete_my_account() $$, 'anon deletes an account');

-- Joining ----------------------------------------------------------------------
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000000');
select pg_temp.expect_error($$ select public.join_gym('Ana', null, false, null) $$,
  'join without privacy consent');
select pg_temp.expect_error($$ select public.join_gym('   ', null, false, 'v1') $$,
  'join without a name');
select pg_temp.expect_error($$
  insert into public.members (id, gym_id, full_name, role, status, privacy_consent_at, privacy_notice_version)
  values ('aaaaaaaa-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000001',
          'Ana', 'admin', 'active', now(), 'v1')
$$, 'member inserts their own row as an active admin');
select public.join_gym('  Ana Cruz ', ' Ana ', true, 'v1');
select public.join_gym('Changed', null, false, 'v1'); -- double tap: no change
select pg_temp.expect(
  (select full_name = 'Ana Cruz' and nickname = 'Ana' and show_on_tv
          and role = 'member' and status = 'pending'
          and privacy_notice_version = 'v1' and privacy_consent_at is not null
          and gym_id = '00000000-0000-0000-0000-000000000001'
   from public.members where id = auth.uid()),
  'join creates a pending member in the pilot gym with consent recorded');

-- A member sees only their own rows ----------------------------------------------
select pg_temp.expect((select count(*) from public.members) = 1, 'member sees only their own row');
select pg_temp.expect((select count(*) from public.check_ins) = 0, 'member sees no one else''s check-ins');
select pg_temp.expect((select count(*) from public.xp_ledger) = 0, 'member sees no one else''s XP');
select pg_temp.expect((select count(*) from public.gyms) = 1, 'member sees their own gym only');

select pg_temp.expect_error($$ update public.members set role = 'admin', status = 'active' where id = auth.uid() $$,
  'member promotes themselves');
select pg_temp.expect_error($$ delete from public.members $$, 'member deletes member rows');
select pg_temp.expect_error($$
  insert into public.check_ins (gym_id, member_id, checked_in_at, day_key, counted, method)
  values ('00000000-0000-0000-0000-000000000001', auth.uid(), now(), (now() at time zone 'Asia/Manila')::date, true, 'qr')
$$, 'member writes their own check-in directly');
select pg_temp.expect_error($$
  insert into public.xp_ledger (gym_id, member_id, amount, kind, reason)
  values ('00000000-0000-0000-0000-000000000001', auth.uid(), 99999, 'adjustment', 'free xp')
$$, 'member grants themselves XP');
select pg_temp.expect_error($$ truncate public.check_ins $$, 'member truncates check-ins');
select pg_temp.expect_error($$ select public.set_member_status(auth.uid(), 'active') $$,
  'member approves themselves');
select pg_temp.expect_error($$ select public.set_member_role(auth.uid(), 'staff') $$,
  'member makes themselves staff');

-- Profile edits
select public.update_my_profile('Ana M. Cruz', 'AnaC', false);
select pg_temp.expect(
  (select full_name = 'Ana M. Cruz' and nickname = 'AnaC' and not show_on_tv
   from public.members where id = auth.uid()),
  'pending member edits name, nickname and TV opt-in');
select pg_temp.expect_error($$ select public.update_my_profile('Ana', repeat('x', 25), false) $$,
  'nickname longer than 24');
select pg_temp.expect_error($$ select public.update_my_profile('Ana', E'bad\nnick', false) $$,
  'nickname with control characters');

-- Never joined
select pg_temp.act_as('eeeeeeee-0000-0000-0000-000000000000');
select pg_temp.expect((select count(*) from public.members) = 0, 'non-member sees no members');
select pg_temp.expect((select count(*) from public.gyms) = 0, 'non-member sees no gym');
select pg_temp.expect_error($$ select public.update_my_profile('X', null, false) $$,
  'non-member edits a profile');

-- Staff ------------------------------------------------------------------------
select pg_temp.act_as('55555555-0000-0000-0000-000000000000');
select pg_temp.expect((select count(*) from public.members) = 4, 'staff see every member of their gym, not other gyms');
select pg_temp.expect((select count(*) from public.check_ins) = 1, 'staff see their gym''s check-ins');
select public.set_member_status('aaaaaaaa-0000-0000-0000-000000000000', 'active');
select pg_temp.expect(
  (select status = 'active' and approved_by = '55555555-0000-0000-0000-000000000000'
          and approved_at is not null
   from public.members where id = 'aaaaaaaa-0000-0000-0000-000000000000'),
  'staff approve a pending member in one call');
select pg_temp.expect_error($$ select public.set_member_status('aaaaaaaa-0000-0000-0000-000000000000', 'pending') $$,
  'staff set an unknown status');
select pg_temp.expect_error($$ select public.set_member_status('55555555-0000-0000-0000-000000000000', 'deactivated') $$,
  'staff change their own status');
select pg_temp.expect_error($$ select public.set_member_status('dddddddd-0000-0000-0000-000000000000', 'deactivated') $$,
  'staff deactivate the admin');
select pg_temp.expect_error($$ select public.set_member_status('00000000-0000-0000-0000-0000000000ff', 'deactivated') $$,
  'staff change a member of another gym');
select pg_temp.expect_error($$ select public.set_member_role('bbbbbbbb-0000-0000-0000-000000000000', 'staff') $$,
  'staff promote a member');
select pg_temp.expect_error($$ update public.members set status = 'deactivated' where id = 'bbbbbbbb-0000-0000-0000-000000000000' $$,
  'staff update members directly');
select public.set_member_status('bbbbbbbb-0000-0000-0000-000000000000', 'deactivated');
select public.set_member_status('bbbbbbbb-0000-0000-0000-000000000000', 'active');

-- Admin ------------------------------------------------------------------------
select pg_temp.act_as('dddddddd-0000-0000-0000-000000000000');
select public.set_member_role('aaaaaaaa-0000-0000-0000-000000000000', 'staff');
select pg_temp.expect_error($$ select public.set_member_role('aaaaaaaa-0000-0000-0000-000000000000', 'admin') $$,
  'admin makes someone admin from the app');
select pg_temp.expect_error($$ select public.set_member_role('dddddddd-0000-0000-0000-000000000000', 'member') $$,
  'admin demotes themselves');

-- A (now staff) cannot change other staff; deactivated staff lose access
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000000');
select pg_temp.expect_error($$ select public.set_member_status('55555555-0000-0000-0000-000000000000', 'deactivated') $$,
  'staff deactivate other staff');
select pg_temp.act_as('dddddddd-0000-0000-0000-000000000000');
select public.set_member_status('aaaaaaaa-0000-0000-0000-000000000000', 'deactivated');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000000');
select pg_temp.expect((select count(*) from public.members) = 1, 'deactivated staff see only their own row');
select pg_temp.expect_error($$ select public.set_member_status('bbbbbbbb-0000-0000-0000-000000000000', 'deactivated') $$,
  'deactivated staff use staff tools');

-- TV check-in (week 3) ----------------------------------------------------------------
-- T = the TV's display account. State here: A deactivated, B active member,
-- S staff, D admin, O staff at another gym.
reset role;
insert into auth.users values ('cccccccc-0000-0000-0000-000000000000');
insert into public.members
  (id, gym_id, full_name, role, status, privacy_consent_at, privacy_notice_version)
values ('cccccccc-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000001',
        'Gym TV', 'display', 'active', now(), 't');

select pg_temp.act_as(null);
select pg_temp.expect_error($$ select * from public.get_tv_secrets() $$, 'anon fetches TV secrets');
select pg_temp.expect_error($$ select public.check_in_with_code('1.aaaaaaaaaaaa', gen_random_uuid()) $$,
  'anon checks in');

select pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000000');
select pg_temp.expect_error($$ select * from public.get_tv_secrets() $$, 'member fetches TV secrets');
select pg_temp.expect_error($$ select * from public.tv_day_secrets $$, 'member reads TV secrets table');
select pg_temp.expect_error($$ select public.tv_code_mac('\x00'::bytea, 1) $$, 'member calls the mac helper');
select pg_temp.expect_error($$
  select public.record_check_in(m, now(), 'qr', null, null, null) from public.members m where id = auth.uid()
$$, 'member calls record_check_in directly');

select pg_temp.act_as('cccccccc-0000-0000-0000-000000000000');
select pg_temp.expect(
  (select count(*) = 2 and min(day_key) = (now() at time zone 'Asia/Manila')::date
          and bool_and(length(secret) = 64)
   from public.get_tv_secrets()),
  'the TV gets today''s and tomorrow''s secrets');
select pg_temp.expect((select count(*) from public.get_tv_secrets()) = 2,
  'fetching again reuses the same secrets');
select pg_temp.expect_error($$ select * from public.tv_day_secrets $$, 'TV reads the secrets table directly');
select pg_temp.expect_error($$ select public.check_in_with_code('1.aaaaaaaaaaaa', gen_random_uuid()) $$,
  'TV account checks in');
select pg_temp.act_as('dddddddd-0000-0000-0000-000000000000');
select pg_temp.expect((select count(*) from public.get_tv_secrets()) = 2, 'admin can open the TV code too');

-- Codes as the TV would draw them: now, 20+ hours ago on the previous Manila day
-- (saved offline; never today, whatever time CI runs), 25 hours
-- ago (too old) and 10 minutes ahead (wrong clock).
reset role;
insert into public.tv_day_secrets (gym_id, day_key, secret)
select '00000000-0000-0000-0000-000000000001', d::date, sha256(convert_to(d::text, 'UTF8'))
from (values (least(now() - interval '20 hours', (date_trunc('day', now() at time zone 'Asia/Manila') - interval '1 minute') at time zone 'Asia/Manila')), (now() - interval '25 hours')) v (t),
     lateral (select (t at time zone 'Asia/Manila')::date) x (d)
on conflict do nothing;
create function pg_temp.code_at(t timestamptz) returns text language sql as $$
  select w || '.' || public.tv_code_mac(s.secret, w)
  from (select floor(extract(epoch from t) / 30)::bigint) x (w)
  join public.tv_day_secrets s
    on s.gym_id = '00000000-0000-0000-0000-000000000001'
   and s.day_key = (public.tv_code_time(w) at time zone 'Asia/Manila')::date
$$;
select pg_temp.code_at(now()) as code_now,
       pg_temp.code_at(least(now() - interval '20 hours', (date_trunc('day', now() at time zone 'Asia/Manila') - interval '1 minute') at time zone 'Asia/Manila')) as code_old,
       pg_temp.code_at(now() - interval '25 hours') as code_expired,
       floor(extract(epoch from now()) / 30)::bigint + 20 as w_future
\gset

select pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000000');
select pg_temp.expect(public.check_in_with_code(:'code_now', '10000000-0000-0000-0000-000000000001') ->> 'outcome' = 'counted',
  'a fresh TV code counts');
select pg_temp.expect(public.check_in_with_code(:'code_now', '10000000-0000-0000-0000-000000000002') ->> 'outcome' = 'already_counted',
  'a second scan the same day is saved but not counted');
select pg_temp.expect(public.check_in_with_code(:'code_now', '10000000-0000-0000-0000-000000000001') ->> 'outcome' = 'counted',
  'sending the same queued scan again changes nothing');
select pg_temp.expect(
  (select count(*) = 2 and count(*) filter (where counted) = 1 and bool_and(method = 'qr')
   from public.check_ins where day_key = (now() at time zone 'Asia/Manila')::date),
  'two rows today, one counted');
select pg_temp.expect(
  (select count(*) = 1 and sum(amount) = 50 from public.xp_ledger
   where kind = 'check_in' and ref = ((now() at time zone 'Asia/Manila')::date)::text),
  'a counted check-in earns +50 XP once');
select pg_temp.expect(
  public.check_in_with_code(:'code_old', '10000000-0000-0000-0000-000000000003') ->> 'outcome' = 'counted',
  'a scan saved offline 20 hours ago counts');
select pg_temp.expect(
  (select checked_in_at = to_timestamp(split_part(:'code_old', '.', 1)::bigint * 30)
       from public.check_ins where client_ref = '10000000-0000-0000-0000-000000000003'),
  'and lands on the day of the visit');
select pg_temp.expect(public.check_in_with_code(:'code_expired', gen_random_uuid()) ->> 'outcome' = 'expired',
  'a code older than 24 hours is refused');
select pg_temp.expect(
  public.check_in_with_code(:'w_future' || '.' || '000000000000', gen_random_uuid()) ->> 'outcome' = 'invalid_code',
  'a code from the future is refused');
select pg_temp.expect(
  public.check_in_with_code(split_part(:'code_now', '.', 1) || '.000000000000', gen_random_uuid()) ->> 'outcome' = 'invalid_code',
  'a made-up code is refused');
select pg_temp.expect(public.check_in_with_code('hello', gen_random_uuid()) ->> 'outcome' = 'invalid_code',
  'garbage is refused');
select pg_temp.expect_error($$ select public.check_in_with_code('1.aaaaaaaaaaaa', null) $$, 'scan without an id');

select pg_temp.act_as('dddddddd-0000-0000-0000-000000000000');
select pg_temp.expect_error(format('select public.check_in_with_code(%L, %L)', :'code_now', '10000000-0000-0000-0000-000000000001'),
  'reusing another member''s scan id');
select pg_temp.act_as('aaaaaaaa-0000-0000-0000-000000000000');
select pg_temp.expect(public.check_in_with_code(:'code_now', gen_random_uuid()) ->> 'outcome' = 'not_active',
  'a deactivated member can''t check in');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000ff');
select pg_temp.expect(public.check_in_with_code(:'code_now', gen_random_uuid()) ->> 'outcome' = 'invalid_code',
  'a code from another gym''s TV is refused');

-- Manual check-in by staff
select pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000000');
select pg_temp.expect_error($$ select public.manual_check_in(auth.uid(), 'forgot phone') $$,
  'member checks themselves in manually');
select pg_temp.act_as('55555555-0000-0000-0000-000000000000');
select pg_temp.expect_error($$ select public.manual_check_in('bbbbbbbb-0000-0000-0000-000000000000', '  ') $$,
  'manual check-in without a reason');
select pg_temp.expect_error($$ select public.manual_check_in('aaaaaaaa-0000-0000-0000-000000000000', 'x') $$,
  'manual check-in of a deactivated member');
select pg_temp.expect_error($$ select public.manual_check_in('cccccccc-0000-0000-0000-000000000000', 'x') $$,
  'manual check-in of the TV account');
select pg_temp.expect_error($$ select public.manual_check_in('00000000-0000-0000-0000-0000000000ff', 'x') $$,
  'manual check-in of another gym''s member');
select pg_temp.expect(
  public.manual_check_in('bbbbbbbb-0000-0000-0000-000000000000', 'Phone dead') ->> 'outcome' = 'already_counted',
  'manual check-in after a scan is saved but not counted');
select pg_temp.expect(
  public.manual_check_in('dddddddd-0000-0000-0000-000000000000', 'No smartphone') ->> 'outcome' = 'counted',
  'staff check in a member by name');
select pg_temp.expect(
  (select created_by = '55555555-0000-0000-0000-000000000000' and manual_reason = 'No smartphone'
       from public.check_ins where member_id = 'dddddddd-0000-0000-0000-000000000000' and method = 'manual'),
  'manual check-in records who and why');

-- Weekly bonus job (week 4) --------------------------------------------------------------
-- Week of Mon 2026-11-09: B 3 days (one voided, plus a 4th), D 2 days (target 3),
-- S 2 days with target 2. This week: B 3 days, but the week isn't over.
reset role;
update public.members set weekly_target = 2 where id = '55555555-0000-0000-0000-000000000000';
insert into public.check_ins (gym_id, member_id, checked_in_at, day_key, counted, method, voided_at, voided_by, void_reason)
select '00000000-0000-0000-0000-000000000001', m::uuid, (d || ' 07:00+08')::timestamptz, d::date, true, 'qr',
       case when v then now() end, case when v then '55555555-0000-0000-0000-000000000000'::uuid end,
       case when v then 'test' end
from (values
  ('bbbbbbbb-0000-0000-0000-000000000000', '2026-11-09', false),
  ('bbbbbbbb-0000-0000-0000-000000000000', '2026-11-11', true),
  ('bbbbbbbb-0000-0000-0000-000000000000', '2026-11-13', false),
  ('bbbbbbbb-0000-0000-0000-000000000000', '2026-11-15', false),  -- Sunday
  ('dddddddd-0000-0000-0000-000000000000', '2026-11-10', false),
  ('dddddddd-0000-0000-0000-000000000000', '2026-11-12', false),
  ('55555555-0000-0000-0000-000000000000', '2026-11-10', false),
  ('55555555-0000-0000-0000-000000000000', '2026-11-12', false)
) x (m, d, v);
-- B meets a target of 3 this week too, but this week isn't over yet.
insert into public.check_ins (gym_id, member_id, checked_in_at, day_key, counted, method, manual_reason)
select '00000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', t,
       (t at time zone 'Asia/Manila')::date, true, 'manual', 'test'
from (select date_trunc('week', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'
             + make_interval(days => h, hours => 7) as t
      from (values (0), (1), (2)) h (h)) x
where t <= now()
  and not exists (select 1 from public.check_ins c where c.member_id = 'bbbbbbbb-0000-0000-0000-000000000000'
                    and c.day_key = (t at time zone 'Asia/Manila')::date and c.counted);

select pg_temp.act_as('dddddddd-0000-0000-0000-000000000000');
select pg_temp.expect_error($$ select public.grant_weekly_bonuses() $$, 'admin runs the bonus job from the app');
reset role;
select pg_temp.expect(public.grant_weekly_bonuses() = 2, 'bonus job grants 2 bonuses');
select pg_temp.expect(
  (select array_agg(member_id::text || ' ' || ref order by member_id) from public.xp_ledger where kind = 'weekly_bonus')
  = array['55555555-0000-0000-0000-000000000000 2026-11-09', 'bbbbbbbb-0000-0000-0000-000000000000 2026-11-09'],
  'bonus for B (3 of 3, Sunday counts, voided day ignored) and S (2 of 2), not D (2 of 3), not this week');
select pg_temp.expect(
  (select bool_and(amount = 150) from public.xp_ledger where kind = 'weekly_bonus'), 'the bonus is +150 XP');
select pg_temp.expect(public.grant_weekly_bonuses() = 0, 'running the job again grants nothing');
update public.members set weekly_target = 3 where id = '55555555-0000-0000-0000-000000000000';

-- TV dashboard and admin tools (week 5) -------------------------------------------------
-- Stand-in for Supabase Realtime's realtime.send, so we can see what the TV gets.
reset role;
create schema realtime;
create table realtime.sent (payload jsonb, event text, topic text, id serial);
create function realtime.send(p jsonb, e text, t text, priv boolean default true) returns void
language sql as $$ insert into realtime.sent (payload, event, topic) values (p, e, t) $$;

-- B opts in to the TV with a nickname; D doesn't.
select pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000000');
select public.update_my_profile('Bea', 'Bee', true);

-- Who can see the dashboard
select pg_temp.act_as(null);
select pg_temp.expect_error($$ select public.get_tv_dashboard() $$, 'anon reads the TV dashboard');
select pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000000');
select pg_temp.expect_error($$ select public.get_tv_dashboard() $$, 'a member reads the TV dashboard');
select pg_temp.act_as('cccccccc-0000-0000-0000-000000000000');
select pg_temp.expect(
  (select (d ->> 'today_count')::int >= 1 and (d ->> 'monthly_goal')::int = 1000
          and d ->> 'gym_name' = 'Fitness Lab'
          and jsonb_path_query_array(d, '$.streakers[*].name') = '["Bee"]'::jsonb
          and jsonb_array_length(d -> 'streakers' -> 0 -> 'days') >= 3
          and not (d::text like '%Bea%') and not (d::text like '%Dee%')
   from public.get_tv_dashboard() d),
  'TV sees counts and only opted-in nicknames with their days, no full names');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000ff');
select pg_temp.expect(
  (select (d ->> 'today_count')::int = 0 and d -> 'streakers' = '[]'::jsonb from public.get_tv_dashboard() d),
  'staff at another gym see only their own gym');

-- Live TV events: a check-in sends the count, and the nickname only if opted in
reset role;
truncate realtime.sent;
select pg_temp.act_as('55555555-0000-0000-0000-000000000000');
select public.manual_check_in('bbbbbbbb-0000-0000-0000-000000000000', 'Forgot to scan');
reset role;
select pg_temp.expect(
  (select topic = 'tv:00000000-0000-0000-0000-000000000001' and event = 'check_in'
          and payload ->> 'name' = 'Bee' and (payload ->> 'today_count')::int >= 1
   from realtime.sent order by id desc limit 1),
  'an opted-in member''s check-in sends their nickname to the gym''s TV channel');
update public.members set show_on_tv = false where id = 'bbbbbbbb-0000-0000-0000-000000000000';
select pg_temp.act_as('55555555-0000-0000-0000-000000000000');
select public.manual_check_in('bbbbbbbb-0000-0000-0000-000000000000', 'Forgot to scan');
reset role;
select pg_temp.expect(
  (select payload -> 'name' = 'null'::jsonb from realtime.sent order by id desc limit 1),
  'no name on the TV once the member opts out');
update public.members set show_on_tv = true where id = 'bbbbbbbb-0000-0000-0000-000000000000';

-- Void a check-in
select pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000000');
select pg_temp.expect_error(
  $$ select public.void_check_in((select id from public.check_ins limit 1), 'x') $$,
  'a member voids a check-in');
select pg_temp.expect_error($$ insert into public.closure_weeks (gym_id, week_start) values
  ('00000000-0000-0000-0000-000000000001', '2026-12-21') $$, 'a member writes closure_weeks directly');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000ff');
select pg_temp.expect_error(
  $$ select public.void_check_in((select id from public.check_ins c where c.gym_id = '00000000-0000-0000-0000-000000000001' limit 1), 'x') $$,
  'staff at another gym void this gym''s check-in');

-- B's week of Nov 9: Mon, Fri, Sun counted (Wed voided), bonus granted. Give
-- Friday its +50 as a scan would have, then void Friday: the day's +50 and the
-- week's +150 go back.
reset role;
insert into public.xp_ledger (gym_id, member_id, amount, kind, ref)
values ('00000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 50, 'check_in', '2026-11-13');
select pg_temp.act_as('55555555-0000-0000-0000-000000000000');
select pg_temp.expect_error(
  $$ select public.void_check_in((select id from public.check_ins where member_id = 'bbbbbbbb-0000-0000-0000-000000000000' and day_key = '2026-11-13'), ' ') $$,
  'void without a reason');
select pg_temp.expect(
  public.void_check_in(
    (select id from public.check_ins where member_id = 'bbbbbbbb-0000-0000-0000-000000000000' and day_key = '2026-11-13'),
    'Scanned from home') ->> 'xp_removed' = '200',
  'voiding a counted day of a finished, met week takes back 50 + 150 XP');
select pg_temp.expect_error(
  $$ select public.void_check_in((select id from public.check_ins where member_id = 'bbbbbbbb-0000-0000-0000-000000000000' and day_key = '2026-11-13'), 'again') $$,
  'voiding twice');
reset role;
select pg_temp.expect(
  public.check_in_day_xp('bbbbbbbb-0000-0000-0000-000000000000', '2026-11-13') = 0
  and public.weekly_bonus_xp('bbbbbbbb-0000-0000-0000-000000000000', '2026-11-09') = 0
  and (select voided_by = '55555555-0000-0000-0000-000000000000' and void_reason = 'Scanned from home'
       from public.check_ins where member_id = 'bbbbbbbb-0000-0000-0000-000000000000' and day_key = '2026-11-13')
  and (select count(*) = 2 from public.xp_ledger
       where member_id = 'bbbbbbbb-0000-0000-0000-000000000000' and kind = 'adjustment'
         and created_by = '55555555-0000-0000-0000-000000000000' and amount < 0),
  'void records who and why, and adds two negative adjustments');
select pg_temp.expect(public.grant_weekly_bonuses() = 0, 'bonus job doesn''t re-grant a week that is no longer met');
-- A late offline scan for Saturday makes the week met again: the job gives the bonus back.
insert into public.check_ins (gym_id, member_id, checked_in_at, day_key, counted, method)
values ('00000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000',
        '2026-11-14 07:00+08', '2026-11-14', true, 'qr');
select pg_temp.expect(public.grant_weekly_bonuses() = 1, 'bonus job gives back a bonus once the week is met again');
select pg_temp.expect(public.grant_weekly_bonuses() = 0, '... only once');
select pg_temp.expect(public.weekly_bonus_xp('bbbbbbbb-0000-0000-0000-000000000000', '2026-11-09') = 150,
  'the week holds exactly +150 again');

-- D's check-in today: void it, then D checks in again. The day frees up and the +50 comes back once.
select pg_temp.act_as('55555555-0000-0000-0000-000000000000');
select pg_temp.expect(
  public.void_check_in(
    (select id from public.check_ins where member_id = 'dddddddd-0000-0000-0000-000000000000'
       and day_key = (now() at time zone 'Asia/Manila')::date and counted),
    'Wrong person') ->> 'xp_removed' = '50',
  'voiding today''s check-in takes back its 50 XP');
select pg_temp.expect(
  public.manual_check_in('dddddddd-0000-0000-0000-000000000000', 'Phone dead') ->> 'outcome' = 'counted',
  'a voided check-in frees the day');
select pg_temp.expect(
  public.manual_check_in('dddddddd-0000-0000-0000-000000000000', 'Phone dead') ->> 'outcome' = 'already_counted',
  '... and only once');
reset role;
select pg_temp.expect(
  public.check_in_day_xp('dddddddd-0000-0000-0000-000000000000', (now() at time zone 'Asia/Manila')::date) = 50,
  'the day holds exactly +50 again');
select pg_temp.expect(
  (select payload ->> 'name' is null from realtime.sent where event = 'refresh' order by id desc limit 1),
  'a void tells the TV to refresh');

-- Monthly goal (staff) and closure weeks (admin)
select pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000000');
select pg_temp.expect_error($$ select public.set_monthly_goal(10) $$, 'a member sets the monthly goal');
select pg_temp.act_as('55555555-0000-0000-0000-000000000000');
select pg_temp.expect_error($$ select public.set_monthly_goal(-1) $$, 'a negative monthly goal');
select public.set_monthly_goal(400);
select pg_temp.expect_error($$ select public.set_closure_week('2026-12-21', true, 'Christmas') $$,
  'staff mark a closure week (admins only)');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000ff');
select public.set_monthly_goal(7);
reset role;
select pg_temp.expect(
  (select array_agg(monthly_visit_goal order by id desc) from public.gyms) = array[7, 400],
  'staff set their own gym''s monthly goal only');
select pg_temp.act_as('dddddddd-0000-0000-0000-000000000000');
select pg_temp.expect_error($$ select public.set_closure_week('2026-12-22', true, 'Christmas') $$,
  'a closure week that doesn''t start on Monday');
select public.set_closure_week('2026-12-21', true, 'Christmas');
select public.set_closure_week('2026-12-21', true, 'Christmas break');
select public.set_closure_week('2026-12-28', true, 'New Year');
select public.set_closure_week('2026-12-28', false, null);
select pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000000');
select pg_temp.expect(
  (select array_agg(week_start::text || ' ' || reason) from public.closure_weeks where week_start >= '2026-12-01')
    = array['2026-12-21 Christmas break'],
  'admin marks, renames and unmarks closure weeks; members can see them');
select pg_temp.act_as('cccccccc-0000-0000-0000-000000000000');
select pg_temp.expect(
  (select d -> 'closure_weeks' @> '["2026-12-21"]'::jsonb and not d -> 'closure_weeks' @> '["2026-12-28"]'::jsonb and (d ->> 'monthly_goal')::int = 400
   from public.get_tv_dashboard() d),
  'the TV gets closure weeks and the new goal');
reset role;
drop function realtime.send(jsonb, text, text, boolean);
drop table realtime.sent;
drop schema realtime;

-- Failed scans (week 6) ------------------------------------------------------------------
-- The week 3 tests above were turned down: expired 1, invalid 3 (B), not active 1 (A)
-- at this gym, and invalid 1 (O) at the other gym.
select pg_temp.act_as('dddddddd-0000-0000-0000-000000000000');
select pg_temp.expect(
  (select array_agg(outcome || ' ' || n order by outcome)
   from (select outcome, count(*) n from public.scan_failures group by 1) x)
  = array['expired 1', 'invalid_code 3', 'not_active 1'],
  'staff see their gym''s failed scans by outcome');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000ff');
select pg_temp.expect((select count(*) = 1 from public.scan_failures), 'other gym''s staff see only their own');
select pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000000');
select pg_temp.expect((select count(*) = 0 from public.scan_failures), 'members see no failed scans, not even their own');
select pg_temp.expect_error($$ insert into public.scan_failures (gym_id, member_id, outcome)
  values ('00000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'expired') $$,
  'a member writes scan_failures directly');
select pg_temp.expect_error($$ select public.check_in_with_code_unlogged('hello', gen_random_uuid()) $$,
  'calling the unlogged check-in directly');
select pg_temp.expect(public.check_in_with_code('hello', gen_random_uuid()) ->> 'outcome' = 'invalid_code',
  'a bad code still answers invalid_code');
reset role;
select pg_temp.expect(
  (select count(*) = 4 from public.scan_failures where member_id = 'bbbbbbbb-0000-0000-0000-000000000000'
     and outcome = 'invalid_code'),
  '... and is logged');
select pg_temp.act_as(null);
select pg_temp.expect_error($$ select count(*) from public.scan_failures $$, 'anon reads scan_failures');

-- Founding members ------------------------------------------------------------------
-- Only an active admin sets the last day of founding sign-ups.
select pg_temp.act_as(null);
select pg_temp.expect_error($$ select public.set_founding_cutoff('2030-01-31') $$, 'anon sets the founding cutoff');
select pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000000');
select pg_temp.expect_error($$ select public.set_founding_cutoff('2030-01-31') $$, 'a member sets the founding cutoff');
select pg_temp.act_as('55555555-0000-0000-0000-000000000000');
select pg_temp.expect_error($$ select public.set_founding_cutoff('2030-01-31') $$, 'staff set the founding cutoff');
select pg_temp.act_as('dddddddd-0000-0000-0000-000000000000');
select pg_temp.expect_error($$ select public.set_founding_cutoff(null) $$, 'a blank founding cutoff');
select public.set_founding_cutoff('2030-01-31');
reset role;
select pg_temp.expect(
  (select founding_until = '2030-02-01 00:00+08' from public.gyms where id = '00000000-0000-0000-0000-000000000001')
  and (select founding_until is not distinct from '2027-01-01 00:00+08'
       from public.gyms where id = '00000000-0000-0000-0000-000000000002'),
  'the admin''s last day closes sign-ups at the end of that Manila day, only for their gym');

-- Joining while open makes a founder.
insert into auth.users values ('f0f0f0f0-0000-0000-0000-000000000000'), ('f1f1f1f1-0000-0000-0000-000000000000');
select pg_temp.act_as('f0f0f0f0-0000-0000-0000-000000000000');
select public.join_gym('Fia Founder', 'Fia', true, 'v1');
select pg_temp.expect((select founding_member from public.members where id = auth.uid()),
  'joining before the cutoff makes a founding member');

-- Closed: new joiners are not founders, and earlier founders keep the badge.
select pg_temp.act_as('dddddddd-0000-0000-0000-000000000000');
select public.set_founding_cutoff(((now() at time zone 'Asia/Manila')::date - 1));
select pg_temp.act_as('f1f1f1f1-0000-0000-0000-000000000000');
select public.join_gym('Late Lee', null, false, 'v1');
select pg_temp.expect(not (select founding_member from public.members where id = auth.uid()),
  'joining after the cutoff does not');
reset role;
select pg_temp.expect((select founding_member from public.members where id = 'f0f0f0f0-0000-0000-0000-000000000000'),
  'moving the cutoff never takes a badge away');
insert into auth.users values ('f2f2f2f2-0000-0000-0000-000000000000');
insert into public.members (id, gym_id, full_name, founding_member, privacy_consent_at, privacy_notice_version)
values ('f2f2f2f2-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000001', 'Sneaky', true, now(), 't');
select pg_temp.expect(not (select founding_member from public.members where id = 'f2f2f2f2-0000-0000-0000-000000000000'),
  'an insert can''t make itself a founder after the cutoff');
select pg_temp.act_as('f1f1f1f1-0000-0000-0000-000000000000');
select pg_temp.expect_error($$ update public.members set founding_member = true where id = auth.uid() $$,
  'a member makes themselves a founder');

-- The TV gets the founding flag next to opted-in nicknames only.
reset role;
update public.members set founding_member = true where id = 'bbbbbbbb-0000-0000-0000-000000000000';
create schema realtime;
create table realtime.sent (payload jsonb, event text, topic text, id serial);
create function realtime.send(p jsonb, e text, t text, priv boolean default true) returns void
language sql as $$ insert into realtime.sent (payload, event, topic) values (p, e, t) $$;
select pg_temp.act_as('55555555-0000-0000-0000-000000000000');
select public.manual_check_in('bbbbbbbb-0000-0000-0000-000000000000', 'Forgot to scan');
reset role;
select pg_temp.expect(
  (select payload ->> 'name' = 'Bee' and (payload ->> 'founding')::boolean
   from realtime.sent order by id desc limit 1),
  'a founder''s check-in tells the TV banner');
update public.members set show_on_tv = false where id = 'bbbbbbbb-0000-0000-0000-000000000000';
select pg_temp.act_as('55555555-0000-0000-0000-000000000000');
select public.manual_check_in('bbbbbbbb-0000-0000-0000-000000000000', 'Forgot to scan');
reset role;
select pg_temp.expect(
  (select payload -> 'name' = 'null'::jsonb and not (payload ->> 'founding')::boolean
   from realtime.sent order by id desc limit 1),
  'no founding flag on the TV without the opt-in');
update public.members set show_on_tv = true where id = 'bbbbbbbb-0000-0000-0000-000000000000';
drop function realtime.send(jsonb, text, text, boolean);
drop table realtime.sent;
drop schema realtime;
select pg_temp.act_as('cccccccc-0000-0000-0000-000000000000');
select pg_temp.expect(
  (select jsonb_path_query_array(d, '$.streakers[*].founding') = '[true]'::jsonb
   from public.get_tv_dashboard() d),
  'the TV dashboard says which opted-in streakers are founders');
select pg_temp.expect(
  (select (d -> 'streakers' -> 0 ->> 'xp')::int >= 50
   from public.get_tv_dashboard() d),
  'the TV dashboard gives an opted-in streaker''s total XP');
reset role;

-- Profile photos ---------------------------------------------------------------------
-- A tiny stand-in for a real JPEG / WebP: the right first bytes, then padding.
create or replace function pg_temp.fake_image(head text, n integer default 300) returns text
language sql as $$ select encode(decode(head, 'hex') || decode(repeat('00', n), 'hex'), 'base64') $$;
grant execute on function pg_temp.fake_image(text, integer) to anon, authenticated;

select pg_temp.act_as(null);
select pg_temp.expect_error($$ select public.set_my_photo('image/jpeg', pg_temp.fake_image('ffd8ffe0')) $$,
  'anon sets a photo');
select pg_temp.expect_error($$ select * from public.get_member_photo(gen_random_uuid()) $$,
  'anon reads a photo');

select pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000000');
select public.set_my_photo('image/jpeg', pg_temp.fake_image('ffd8ffe0'));
select pg_temp.expect(
  (select photo_id is not null from public.members where id = auth.uid())
  and (select count(*) = 1 from public.get_member_photo(
         (select photo_id from public.members where id = auth.uid()))),
  'a member adds a photo and sees it');
select pg_temp.expect_error($$ select public.set_my_photo('image/svg+xml', pg_temp.fake_image('3c737667')) $$,
  'an SVG photo');
select pg_temp.expect_error($$ select public.set_my_photo('image/webp', pg_temp.fake_image('ffd8ffe0')) $$,
  'a JPEG that says it is WebP');
select pg_temp.expect_error($$ select public.set_my_photo('image/jpeg', pg_temp.fake_image('3c68746d6c3e')) $$,
  'HTML that says it is a JPEG');
select pg_temp.expect_error($$ select public.set_my_photo('image/jpeg', pg_temp.fake_image('ffd8ffe0', 160000)) $$,
  'a photo over 150 KB');
select pg_temp.expect_error($$ select public.set_my_photo('image/jpeg', 'not base64 !!') $$,
  'a photo that is not base64');
select pg_temp.expect_error($$ select count(*) from public.member_photos $$,
  'a member reads the photos table');
select pg_temp.expect_error(
  $$ insert into public.member_photos (member_id, gym_id, photo_id, content_type, image)
     values (auth.uid(), '00000000-0000-0000-0000-000000000001', gen_random_uuid(), 'image/jpeg', '\xffd8ff00') $$,
  'a member writes the photos table');
select pg_temp.expect_error($$ update public.members set photo_id = gen_random_uuid() where id = auth.uid() $$,
  'a member sets photo_id directly');
-- A new upload gets a new id, and the old address stops working.
create temp table photo_ids (k text, id uuid);
grant all on photo_ids to authenticated;
insert into photo_ids select 'old', photo_id from public.members where id = auth.uid();
insert into photo_ids values ('new', public.set_my_photo('image/webp', pg_temp.fake_image('524946460000000057454250')));
select pg_temp.expect(
  (select id from photo_ids where k = 'new') <> (select id from photo_ids where k = 'old')
  and (select photo_id from public.members where id = auth.uid()) = (select id from photo_ids where k = 'new')
  and not exists (select 1 from public.get_member_photo((select id from photo_ids where k = 'old')))
  and (select content_type = 'image/webp' from public.get_member_photo((select id from photo_ids where k = 'new'))),
  'a new photo replaces the old one under a new address');

select pg_temp.act_as('55555555-0000-0000-0000-000000000000');
select pg_temp.expect(exists (select 1 from public.get_member_photo((select id from photo_ids where k = 'new'))),
  'staff see a member''s photo');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000ff');
select pg_temp.expect(not exists (select 1 from public.get_member_photo((select id from photo_ids where k = 'new'))),
  'staff at another gym don''t');
select pg_temp.act_as('f1f1f1f1-0000-0000-0000-000000000000');
select pg_temp.expect(not exists (select 1 from public.get_member_photo((select id from photo_ids where k = 'new'))),
  'other members don''t');
select pg_temp.act_as('cccccccc-0000-0000-0000-000000000000');
select pg_temp.expect(exists (select 1 from public.get_member_photo((select id from photo_ids where k = 'new'))),
  'the TV sees an opted-in member''s photo');
select pg_temp.expect(
  (select jsonb_path_query_array(d, '$.streakers[*].photo') = jsonb_build_array((select id from photo_ids where k = 'new'))
   from public.get_tv_dashboard() d),
  'the TV dashboard gives opted-in streakers'' photos');
select pg_temp.expect_error($$ select public.set_my_photo('image/jpeg', pg_temp.fake_image('ffd8ffe0')) $$,
  'the TV account sets a photo');
reset role;
update public.members set show_on_tv = false where id = 'bbbbbbbb-0000-0000-0000-000000000000';
select pg_temp.act_as('cccccccc-0000-0000-0000-000000000000');
select pg_temp.expect(not exists (select 1 from public.get_member_photo((select id from photo_ids where k = 'new'))),
  'the TV doesn''t see the photo without the opt-in');
reset role;
update public.members set show_on_tv = true where id = 'bbbbbbbb-0000-0000-0000-000000000000';

-- The live banner gets the photo only with the opt-in.
create schema realtime;
create table realtime.sent (payload jsonb, event text, topic text, id serial);
create function realtime.send(p jsonb, e text, t text, priv boolean default true) returns void
language sql as $$ insert into realtime.sent (payload, event, topic) values (p, e, t) $$;
select pg_temp.act_as('55555555-0000-0000-0000-000000000000');
select public.manual_check_in('bbbbbbbb-0000-0000-0000-000000000000', 'Forgot to scan');
reset role;
select pg_temp.expect(
  (select (payload ->> 'photo')::uuid = (select id from photo_ids where k = 'new')
   from realtime.sent order by id desc limit 1),
  'an opted-in check-in sends the photo to the TV banner');
update public.members set show_on_tv = false where id = 'bbbbbbbb-0000-0000-0000-000000000000';
select pg_temp.act_as('55555555-0000-0000-0000-000000000000');
select public.manual_check_in('bbbbbbbb-0000-0000-0000-000000000000', 'Forgot to scan');
reset role;
select pg_temp.expect(
  (select payload -> 'photo' = 'null'::jsonb from realtime.sent order by id desc limit 1),
  'no photo on the TV banner without the opt-in');
update public.members set show_on_tv = true where id = 'bbbbbbbb-0000-0000-0000-000000000000';
drop function realtime.send(jsonb, text, text, boolean);
drop table realtime.sent;
drop schema realtime;

-- Removing it, then adding one back (kept for the deletion check below).
select pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000000');
select public.set_my_photo(null, null);
select pg_temp.expect(
  (select photo_id is null from public.members where id = auth.uid()),
  'a member removes their photo');
select public.set_my_photo('image/jpeg', pg_temp.fake_image('ffd8ffe0'));
reset role;
select pg_temp.expect((select count(*) = 1 from public.member_photos), 'one photo row per member');

-- Security hardening (2026-12-11) ---------------------------------------------------
-- Extra QR scans are capped at 5 a day per member; counted ones never are.
select pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000000');
select pg_temp.expect(
  (select bool_and(public.check_in_with_code(:'code_now', gen_random_uuid()) ->> 'outcome' = 'already_counted')
   from generate_series(1, 10)),
  'ten more scans today all answer already_counted');
reset role;
select pg_temp.expect(
  (select count(*) = 5 from public.check_ins
   where member_id = 'bbbbbbbb-0000-0000-0000-000000000000' and method = 'qr' and not counted
     and day_key = (now() at time zone 'Asia/Manila')::date),
  'but only 5 extra QR scans a day are saved');
select pg_temp.expect(
  (select count(*) = 1 from public.check_ins
   where member_id = 'bbbbbbbb-0000-0000-0000-000000000000' and counted and voided_at is null
     and day_key = (now() at time zone 'Asia/Manila')::date),
  'still one counted check-in today');

-- Failed scans: at most 20 logged per member per hour.
select pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000000');
select pg_temp.expect(
  (select bool_and(public.check_in_with_code('hello', gen_random_uuid()) ->> 'outcome' = 'invalid_code')
   from generate_series(1, 30)),
  'thirty bad scans all answer invalid_code');
reset role;
select pg_temp.expect(
  (select count(*) = 20 from public.scan_failures
   where member_id = 'bbbbbbbb-0000-0000-0000-000000000000' and created_at > now() - interval '1 hour'),
  'but only 20 an hour are logged');

-- Names: no angle brackets or invisible direction-changing characters.
select pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000000');
select pg_temp.expect_error($$ select public.update_my_profile('x', E'abc‮dcb', true) $$,
  'a nickname with a right-to-left override');
select pg_temp.expect_error($$ select public.update_my_profile('x', 'Zero' || E'​' || 'Width', true) $$,
  'a nickname with a zero-width space');
select pg_temp.expect_error($$ select public.update_my_profile('x', '<b>hi</b>', true) $$,
  'a nickname with angle brackets');
select public.update_my_profile('x', 'Niño ''Boy'' Dela-Cruz', true);
select pg_temp.expect(
  (select nickname = 'Niño ''Boy'' Dela-Cruz' from public.members where id = auth.uid()),
  'a normal Filipino nickname still saves');
select pg_temp.act_as('eeeeeeee-0000-0000-0000-000000000000');
select pg_temp.expect_error($$ select public.join_gym('<script>alert(1)</script>', null, false, 'v1') $$,
  'joining with angle brackets in the full name');
reset role;

-- Account deletion -----------------------------------------------------------------
-- Staff S approved A and recorded an adjustment; deleting S keeps those rows.
reset role;
insert into public.xp_ledger (gym_id, member_id, amount, kind, reason, created_by)
values ('00000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000',
        10, 'adjustment', 'test', '55555555-0000-0000-0000-000000000000');
select pg_temp.act_as('55555555-0000-0000-0000-000000000000');
select public.delete_my_account();
reset role;
select pg_temp.expect(
  (select approved_by is null from public.members where id = 'aaaaaaaa-0000-0000-0000-000000000000')
  and (select created_by is null from public.xp_ledger where kind = 'adjustment' and reason = 'test')
  and not exists (select 1 from public.members where id = '55555555-0000-0000-0000-000000000000'),
  'deleting a staff account clears "by" columns and keeps others'' rows');
select pg_temp.expect_error($$ update public.xp_ledger set created_by = null $$,
  'clearing created_by outside a cascade');

select pg_temp.act_as('bbbbbbbb-0000-0000-0000-000000000000');
select public.delete_my_account();
reset role;
select pg_temp.expect(
  not exists (select 1 from auth.users where id = 'bbbbbbbb-0000-0000-0000-000000000000')
  and not exists (select 1 from public.members where id = 'bbbbbbbb-0000-0000-0000-000000000000')
  and not exists (select 1 from public.check_ins where member_id = 'bbbbbbbb-0000-0000-0000-000000000000')
  and not exists (select 1 from public.xp_ledger where member_id = 'bbbbbbbb-0000-0000-0000-000000000000')
  and not exists (select 1 from public.scan_failures where member_id = 'bbbbbbbb-0000-0000-0000-000000000000')
  and not exists (select 1 from public.member_photos where member_id = 'bbbbbbbb-0000-0000-0000-000000000000'),
  'a member deletes their own account and all their rows');

-- Every table still has RLS, and every policy is read-only ---------------------------
select pg_temp.expect(
  not exists (select 1 from pg_policies where schemaname = 'public' and cmd <> 'SELECT'),
  'all policies are SELECT-only (writes go through checked functions)');
select pg_temp.expect(
  not exists (
    select 1 from information_schema.role_table_grants
    where table_schema = 'public' and grantee in ('anon', 'authenticated')
      and (grantee = 'anon' or privilege_type <> 'SELECT')),
  'anon has no table privileges; authenticated can only SELECT');
select pg_temp.expect(
  not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and (p.proconfig is null or not ('search_path=""' = any (p.proconfig)))),
  'every SECURITY DEFINER function pins an empty search_path');
select pg_temp.expect(
  not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
      -- extension functions (pgcrypto) are not ours
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
  'anon can run none of our functions');

\echo 'All RLS checks passed'
