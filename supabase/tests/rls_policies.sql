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

-- Codes as the TV would draw them: now, 20 hours ago (saved offline), 25 hours
-- ago (too old) and 10 minutes ahead (wrong clock).
reset role;
insert into public.tv_day_secrets (gym_id, day_key, secret)
select '00000000-0000-0000-0000-000000000001', d::date, sha256(convert_to(d::text, 'UTF8'))
from (values (now() - interval '20 hours'), (now() - interval '25 hours')) v (t),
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
       pg_temp.code_at(now() - interval '20 hours') as code_old,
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
  and not exists (select 1 from public.xp_ledger where member_id = 'bbbbbbbb-0000-0000-0000-000000000000'),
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
