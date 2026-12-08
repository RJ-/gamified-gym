-- Founding Member badge (before the soft launch).
--
-- Everyone who joins before the gym's founding cutoff gets a permanent
-- founding_member flag: a badge on their profile, their share card, and next
-- to their nickname on the TV (only when they opted in to the TV). Status
-- only, no real-world rewards.
--
--   * gyms.founding_until: founding sign-ups close at this instant. The admin
--     picks the last day on /admin (set_founding_cutoff); null = closed.
--   * members.founding_member: set once, when the member row is created
--     (join_gym), by comparing its created_at with the cutoff. Moving the
--     cutoff later never takes a badge away from anyone.

alter table public.gyms
  add column founding_until timestamptz default '2027-01-01 00:00:00+08';

alter table public.members
  add column founding_member boolean not null default false;

-- The pilot gym is Fitness Lab (only renames the seed's placeholder name).
update public.gyms set name = 'Fitness Lab' where name = 'Pilot Gym';

-- Set the flag on insert, whatever the insert says. -----------------------------------
create function public.members_set_founding() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.founding_member := coalesce(
    new.created_at < (select g.founding_until from public.gyms g where g.id = new.gym_id),
    false);
  return new;
end;
$$;

create trigger members_set_founding
  before insert on public.members
  for each row execute function public.members_set_founding();

-- Everyone who joined before today is a founder: they tried the app first.
update public.members m set founding_member = true
from public.gyms g
where g.id = m.gym_id and m.role <> 'display'
  and m.created_at < coalesce(g.founding_until, now());

-- Admin: the last day of founding sign-ups (Manila). ---------------------------------
-- Sign-ups close at the end of that day. Past days close them right away.
-- Members who already have the badge keep it.
create function public.set_founding_cutoff(p_last_day date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_gym uuid;
begin
  select m.gym_id into v_gym from public.members m
  where m.id = auth.uid() and m.status = 'active' and m.role = 'admin';
  if v_gym is null then
    raise exception 'Admins only';
  end if;
  if p_last_day is null then
    raise exception 'Pick the last day for founding sign-ups';
  end if;
  update public.gyms
  set founding_until = ((p_last_day + 1)::timestamp at time zone 'Asia/Manila')
  where id = v_gym;
end;
$$;

-- Live TV events, now saying whether the member is a founder ------------------------
-- {name, founding, today_count}. founding is only true together with a name.
create function public.tv_notify(p_gym uuid, p_event text, p_name text, p_founding boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_today integer;
begin
  if pg_catalog.to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
    return;
  end if;
  select count(*) into v_today from public.check_ins c
  where c.gym_id = p_gym and c.day_key = (now() at time zone 'Asia/Manila')::date
    and c.counted and c.voided_at is null;
  execute 'select realtime.send($1, $2, $3, true)'
    using jsonb_build_object('name', p_name,
                             'founding', p_name is not null and coalesce(p_founding, false),
                             'today_count', v_today),
          p_event, 'tv:' || p_gym::text;
exception when others then
  raise warning 'tv_notify failed: %', sqlerrm;
end;
$$;

-- The old three-argument form (voids, goal, closures) goes through the new one.
create or replace function public.tv_notify(p_gym uuid, p_event text, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.tv_notify(p_gym, p_event, p_name, false);
end;
$$;

-- Check-in: same as week 5, plus the founding flag for the TV banner. ---------------
create or replace function public.record_check_in(
  p_member public.members,
  p_at timestamptz,
  p_method text,
  p_client_ref uuid,
  p_created_by uuid,
  p_reason text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_day date := (p_at at time zone 'Asia/Manila')::date;
  v_counted boolean;
begin
  -- One at a time per member, so two scans in the same second can't both count.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_member.id::text));

  v_counted := not exists (
    select 1 from public.check_ins c
    where c.member_id = p_member.id and c.day_key = v_day
      and c.counted and c.voided_at is null
  );

  insert into public.check_ins
    (gym_id, member_id, checked_in_at, day_key, counted, method,
     client_ref, created_by, manual_reason)
  values
    (p_member.gym_id, p_member.id, p_at, v_day, v_counted, p_method,
     p_client_ref, p_created_by, p_reason);

  if v_counted then
    insert into public.xp_ledger (gym_id, member_id, amount, kind, ref)
    values (p_member.gym_id, p_member.id, 50, 'check_in', v_day::text)
    on conflict (member_id, kind, ref) where kind <> 'adjustment' do nothing;
    -- The day's +50 was taken back by a void: give it back once.
    if not found and public.check_in_day_xp(p_member.id, v_day) < 50 then
      insert into public.xp_ledger (gym_id, member_id, amount, kind, ref, reason)
      values (p_member.gym_id, p_member.id, 50, 'adjustment', 'check_in:' || v_day::text,
              'Checked in again after a voided check-in');
    end if;
  end if;

  perform public.tv_notify(
    p_member.gym_id, 'check_in',
    case when p_member.show_on_tv then p_member.nickname end,
    p_member.founding_member);

  return case when v_counted then 'counted' else 'already_counted' end;
end;
$$;

-- TV dashboard: same as week 5, plus founding for each opted-in streaker. -----------
create or replace function public.get_tv_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_gym uuid := public.tv_gym_id();
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_month date := pg_catalog.date_trunc('month', v_today::timestamp)::date;
  v_since date := pg_catalog.date_trunc('week', v_today::timestamp)::date - 7 * 104;
begin
  if v_gym is null then
    raise exception 'Only the TV account or staff can show the dashboard';
  end if;

  return jsonb_build_object(
    'gym_name', (select g.name from public.gyms g where g.id = v_gym),
    'monthly_goal', (select g.monthly_visit_goal from public.gyms g where g.id = v_gym),
    'today_count', (select count(*) from public.check_ins c
                    where c.gym_id = v_gym and c.day_key = v_today
                      and c.counted and c.voided_at is null),
    'month_count', (select count(*) from public.check_ins c
                    where c.gym_id = v_gym and c.day_key >= v_month and c.day_key <= v_today
                      and c.counted and c.voided_at is null),
    'closure_weeks', coalesce((select jsonb_agg(w.week_start order by w.week_start)
                               from public.closure_weeks w where w.gym_id = v_gym), '[]'::jsonb),
    'streakers', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', m.nickname,
               'founding', m.founding_member,
               'weekly_target', m.weekly_target,
               'joined_at', m.created_at,
               'days', coalesce((select jsonb_agg(c.day_key order by c.day_key)
                                 from public.check_ins c
                                 where c.member_id = m.id and c.counted and c.voided_at is null
                                   and c.day_key >= v_since), '[]'::jsonb)))
      from public.members m
      where m.gym_id = v_gym and m.status = 'active' and m.role <> 'display'
        and m.show_on_tv and m.nickname is not null
        and exists (select 1 from public.check_ins c
                    where c.member_id = m.id and c.counted and c.voided_at is null
                      and c.day_key >= v_since)), '[]'::jsonb)
  );
end;
$$;

-- Function privileges ---------------------------------------------------------------
revoke all on function
  public.members_set_founding(),
  public.set_founding_cutoff(date),
  public.tv_notify(uuid, text, text, boolean)
  from public, anon, authenticated;
grant execute on function public.set_founding_cutoff(date) to authenticated;
-- create or replace keeps the old grants; restate them for the ones replaced.
revoke all on function public.tv_notify(uuid, text, text) from public, anon, authenticated;
revoke all on function public.record_check_in(public.members, timestamptz, text, uuid, uuid, text)
  from public, anon, authenticated;
revoke all on function public.get_tv_dashboard() from public, anon;
grant execute on function public.get_tv_dashboard() to authenticated;
