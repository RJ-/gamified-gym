-- Week 5: TV dashboard (live welcome banner, today's count, monthly goal,
-- top streaks) and admin tools (void a check-in, monthly goal, closure weeks).
--
-- Privacy: the TV account still can't read check_ins or members. It gets
-- only what get_tv_dashboard() hands it: counts for the whole gym, plus the
-- check-in days of members who turned on "show me on the TV" (to rank top
-- streaks). The live banner only carries a nickname for opted-in members.
--
-- Live updates use Supabase Realtime "broadcast" on a private channel
-- tv:<gym id>. Only the gym's TV and active staff/admin may listen (policy on
-- realtime.messages below). Plain Postgres in CI has no realtime schema, so
-- those parts are skipped there.
--
-- XP on void: the ledger stays append-only. Voiding a counted check-in adds
-- a -50 adjustment (ref 'check_in:<day>'). If that drops a finished week below
-- the member's target and its bonus was granted, a -150 adjustment
-- (ref 'weekly_bonus:<week>') follows. Checking in again that day, or the week
-- meeting its target again, gives the XP back the same way. Same rules as
-- voidAdjustments() in src/lib/rules/xp.ts.

-- Who may see the TV -----------------------------------------------------------
-- The caller's gym while they are the active TV account or active staff/admin.
create function public.tv_gym_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.gym_id from public.members m
  where m.id = auth.uid() and m.status = 'active'
    and m.role in ('display', 'staff', 'admin')
$$;

-- XP held for one check-in day / one weekly bonus (grant plus adjustments) -------
create function public.check_in_day_xp(p_member uuid, p_day date) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(x.amount), 0)::integer from public.xp_ledger x
  where x.member_id = p_member
    and ((x.kind = 'check_in' and x.ref = p_day::text)
      or (x.kind = 'adjustment' and x.ref = 'check_in:' || p_day::text))
$$;

create function public.weekly_bonus_xp(p_member uuid, p_week date) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(x.amount), 0)::integer from public.xp_ledger x
  where x.member_id = p_member
    and ((x.kind = 'weekly_bonus' and x.ref = p_week::text)
      or (x.kind = 'adjustment' and x.ref = 'weekly_bonus:' || p_week::text))
$$;

-- Live TV events ------------------------------------------------------------------
-- Sends {name, today_count} to the gym's TV channel. name is the nickname of
-- an opted-in member who just checked in, otherwise null. Never blocks a
-- check-in: any Realtime problem only logs a warning.
create function public.tv_notify(p_gym uuid, p_event text, p_name text) returns void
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
    using jsonb_build_object('name', p_name, 'today_count', v_today), p_event, 'tv:' || p_gym::text;
exception when others then
  raise warning 'tv_notify failed: %', sqlerrm;
end;
$$;

-- Check-in, now with XP given back after a void and a live TV event -----------------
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
    case when p_member.show_on_tv then p_member.nickname end);

  return case when v_counted then 'counted' else 'already_counted' end;
end;
$$;

-- Weekly bonus, now also giving back a bonus taken by a void ------------------------
create or replace function public.grant_weekly_bonuses() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_this_week date := pg_catalog.date_trunc('week', (now() at time zone 'Asia/Manila'))::date;
  v_count integer;
  v_back integer;
begin
  insert into public.xp_ledger (gym_id, member_id, amount, kind, ref)
  select m.gym_id, m.id, 150, 'weekly_bonus', w.week_start::text
  from public.weekly_sessions() w
  join public.members m on m.id = w.member_id
  where w.week_start < v_this_week
    and m.role <> 'display'
    and w.sessions >= least(4, greatest(2, m.weekly_target))
  on conflict (member_id, kind, ref) where kind <> 'adjustment' do nothing;
  get diagnostics v_count = row_count;

  -- Weeks met again after a void took their bonus back (rare: a late offline scan).
  insert into public.xp_ledger (gym_id, member_id, amount, kind, ref, reason)
  select m.gym_id, m.id, 150, 'adjustment', 'weekly_bonus:' || w.week_start::text,
         'Weekly target met again'
  from public.weekly_sessions() w
  join public.members m on m.id = w.member_id
  where w.week_start < v_this_week
    and m.role <> 'display'
    and w.sessions >= least(4, greatest(2, m.weekly_target))
    and public.weekly_bonus_xp(m.id, w.week_start) < 150;
  get diagnostics v_back = row_count;

  return v_count + v_back;
end;
$$;

-- Counted, non-voided sessions per member per week (Monday, Manila).
create function public.weekly_sessions()
returns table (member_id uuid, week_start date, sessions integer)
language sql stable security definer set search_path = '' as $$
  select c.member_id,
         pg_catalog.date_trunc('week', c.day_key::timestamp)::date,
         count(distinct c.day_key)::integer
  from public.check_ins c
  where c.counted and c.voided_at is null
  group by 1, 2
$$;

-- Staff: void a check-in ---------------------------------------------------------
-- For a scan that shouldn't count (checked in from home, wrong person). The
-- row stays, marked voided with who and why. Returns {"xp_removed": n}.
create function public.void_check_in(p_check_in_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me public.members%rowtype;
  v_ci public.check_ins%rowtype;
  v_target public.members%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_week date;
  v_sessions integer;
  v_removed integer := 0;
begin
  select * into v_me from public.members
  where id = auth.uid() and status = 'active' and role in ('staff', 'admin');
  if not found then
    raise exception 'Staff only';
  end if;
  if char_length(v_reason) not between 1 and 120 then
    raise exception 'Please give a short reason (up to 120 characters)';
  end if;

  select * into v_ci from public.check_ins where id = p_check_in_id and gym_id = v_me.gym_id;
  if not found then
    raise exception 'Check-in not found';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_ci.member_id::text));
  select * into v_ci from public.check_ins where id = p_check_in_id for update;
  if v_ci.voided_at is not null then
    raise exception 'Already voided';
  end if;

  update public.check_ins set
    voided_at = now(), voided_by = v_me.id, void_reason = v_reason
  where id = v_ci.id;

  if v_ci.counted then
    if public.check_in_day_xp(v_ci.member_id, v_ci.day_key) > 0 then
      insert into public.xp_ledger (gym_id, member_id, amount, kind, ref, reason, created_by)
      values (v_ci.gym_id, v_ci.member_id, -50, 'adjustment', 'check_in:' || v_ci.day_key::text,
              'Check-in voided: ' || v_reason, v_me.id);
      v_removed := 50;
    end if;

    v_week := pg_catalog.date_trunc('week', v_ci.day_key::timestamp)::date;
    select * into v_target from public.members where id = v_ci.member_id;
    select count(distinct c.day_key) into v_sessions from public.check_ins c
    where c.member_id = v_ci.member_id and c.counted and c.voided_at is null
      and c.day_key between v_week and v_week + 6;
    if v_sessions < least(4, greatest(2, v_target.weekly_target))
       and public.weekly_bonus_xp(v_ci.member_id, v_week) > 0 then
      insert into public.xp_ledger (gym_id, member_id, amount, kind, ref, reason, created_by)
      values (v_ci.gym_id, v_ci.member_id, -150, 'adjustment', 'weekly_bonus:' || v_week::text,
              'Weekly target no longer met after a voided check-in', v_me.id);
      v_removed := v_removed + 150;
    end if;
  end if;

  perform public.tv_notify(v_ci.gym_id, 'refresh', null);
  return jsonb_build_object('xp_removed', v_removed);
end;
$$;

-- Staff: the gym's shared monthly visits goal (status only, no prizes) --------------
create function public.set_monthly_goal(p_goal integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_gym uuid := public.my_staff_gym_id();
begin
  if v_gym is null then
    raise exception 'Staff only';
  end if;
  if p_goal is null or p_goal not between 0 and 100000 then
    raise exception 'Pick a goal from 0 to 100,000 visits';
  end if;
  update public.gyms set monthly_visit_goal = p_goal where id = v_gym;
  perform public.tv_notify(v_gym, 'refresh', null);
end;
$$;

-- Admin: mark or unmark a closure week (Holy Week, Christmas) -----------------------
-- Closure weeks are skipped by streaks: they neither add nor break.
create function public.set_closure_week(p_week_start date, p_closed boolean, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_gym uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  select m.gym_id into v_gym from public.members m
  where m.id = auth.uid() and m.status = 'active' and m.role = 'admin';
  if v_gym is null then
    raise exception 'Admins only';
  end if;
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'A closure week starts on a Monday';
  end if;
  if p_closed then
    if char_length(v_reason) > 80 then
      raise exception 'Keep the reason short (up to 80 characters)';
    end if;
    insert into public.closure_weeks (gym_id, week_start, reason)
    values (v_gym, p_week_start, v_reason)
    on conflict (gym_id, week_start) do update set reason = excluded.reason;
  else
    delete from public.closure_weeks where gym_id = v_gym and week_start = p_week_start;
  end if;
  perform public.tv_notify(v_gym, 'refresh', null);
end;
$$;

-- TV: everything the dashboard shows, in one call --------------------------------------
-- {gym_name, today_count, month_count, monthly_goal, closure_weeks: [day],
--  streakers: [{name, weekly_target, joined_at, days: [day]}]}
-- streakers are only members who turned on "show me on the TV", with up to two
-- years of counted days; the app works out their streaks with the same rules
-- as the member home (src/lib/rules/streak.ts) and sends the TV only the top few.
create function public.get_tv_dashboard() returns jsonb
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
  public.tv_gym_id(),
  public.check_in_day_xp(uuid, date),
  public.weekly_bonus_xp(uuid, date),
  public.tv_notify(uuid, text, text),
  public.weekly_sessions(),
  public.void_check_in(uuid, text),
  public.set_monthly_goal(integer),
  public.set_closure_week(date, boolean, text),
  public.get_tv_dashboard()
  from public, anon, authenticated;
grant execute on function
  public.tv_gym_id(),
  public.void_check_in(uuid, text),
  public.set_monthly_goal(integer),
  public.set_closure_week(date, boolean, text),
  public.get_tv_dashboard()
  to authenticated;
-- create or replace keeps the old grants; restate them for the two replaced.
revoke all on function public.record_check_in(public.members, timestamptz, text, uuid, uuid, text)
  from public, anon, authenticated;
revoke all on function public.grant_weekly_bonuses() from public, anon, authenticated;

-- Realtime: only the gym's TV and staff may listen to tv:<gym id> ---------------------
do $$
begin
  if pg_catalog.to_regclass('realtime.messages') is not null then
    execute $p$
      create policy tv_listens_to_own_gym on realtime.messages
        for select to authenticated
        using (realtime.messages.extension = 'broadcast'
               and (select realtime.topic()) = 'tv:' || (select public.tv_gym_id())::text)
    $p$;
  else
    raise notice 'realtime schema not available: TV live channel policy not created';
  end if;
end $$;
