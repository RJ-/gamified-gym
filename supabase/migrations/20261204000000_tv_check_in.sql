-- Week 3: TV check-in with a rotating QR code, and manual check-in by staff.
--
-- How the TV code works (see src/lib/checkin-code.ts for the TV side):
--   * Each gym gets a random secret per Manila calendar day (tv_day_secrets).
--     Only the TV (an active "display" account) and active staff/admin can
--     fetch it, through get_tv_secrets().
--   * Every 30 seconds the TV draws a code "<window>.<mac>" where window is
--     floor(unix seconds / 30) and mac is the first 12 hex characters of
--     sha256(secret || window as text). It needs no internet to do that.
--   * A member's phone sends the code to check_in_with_code(). The code
--     carries its own time, so a scan saved offline and sent hours later still
--     lands on the right day. Codes are accepted for 24 hours.
--   * One counted check-in per member per Manila day (the unique index from
--     week 1); extra scans are saved with counted = false. A counted check-in
--     also writes +50 XP to the ledger, once per day.
--
-- Uses only built-in Postgres (sha256, gen_random_uuid), no extensions.

-- Day secrets ------------------------------------------------------------------
create table public.tv_day_secrets (
  gym_id     uuid not null references public.gyms (id) on delete cascade,
  day_key    date not null,
  secret     bytea not null check (octet_length(secret) = 32),
  created_at timestamptz not null default now(),
  primary key (gym_id, day_key)
);

-- Nobody reads this table directly, not even staff: no policies, no grants.
alter table public.tv_day_secrets enable row level security;
revoke all on public.tv_day_secrets from public, anon, authenticated;

-- Code helpers ------------------------------------------------------------------

-- The 12-character check of a code. Must match checkInCodeMac() in
-- src/lib/checkin-code.ts (a test in schema_rules.sql pins both).
create function public.tv_code_mac(p_secret bytea, p_window bigint) returns text
language sql immutable set search_path = '' as $$
  select left(encode(pg_catalog.sha256(p_secret || pg_catalog.convert_to(p_window::text, 'UTF8')), 'hex'), 12)
$$;

-- When a 30-second window starts.
create function public.tv_code_time(p_window bigint) returns timestamptz
language sql immutable set search_path = '' as $$
  select pg_catalog.to_timestamp(p_window * 30)
$$;

-- TV: today's and tomorrow's secrets -----------------------------------------------
-- Tomorrow's too, so a TV that loses Wi-Fi before midnight keeps working into
-- the next day. Creates them on first use and forgets secrets older than a week.
create function public.get_tv_secrets()
returns table (day_key date, secret text, server_now timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_gym uuid;
  v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  select m.gym_id into v_gym from public.members m
  where m.id = auth.uid() and m.status = 'active'
    and m.role in ('display', 'staff', 'admin');
  if v_gym is null then
    raise exception 'Only the TV account or staff can show the check-in code';
  end if;

  insert into public.tv_day_secrets as s (gym_id, day_key, secret)
  select v_gym, d,
         decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex')
  from (values (v_today), (v_today + 1)) as days (d)
  on conflict do nothing;

  delete from public.tv_day_secrets s
  where s.gym_id = v_gym and s.day_key < v_today - 7;

  return query
    select s.day_key, encode(s.secret, 'hex'), now()
    from public.tv_day_secrets s
    where s.gym_id = v_gym and s.day_key between v_today and v_today + 1
    order by s.day_key;
end;
$$;

-- Shared by QR and manual check-in -------------------------------------------------
-- Not callable by users; the two functions below check who is calling first.
-- Returns 'counted' or 'already_counted'.
create function public.record_check_in(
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
  end if;

  return case when v_counted then 'counted' else 'already_counted' end;
end;
$$;

-- Member: check in with a code scanned from the TV ----------------------------------
-- Returns {"outcome": ..., "day": "YYYY-MM-DD"}. Outcomes:
--   counted, already_counted  saved (sending the same client_ref again is a no-op)
--   invalid_code              not a code from this gym's TV
--   expired                   older than 24 hours
--   not_active                staff haven't approved this member (or deactivated them)
create function public.check_in_with_code(p_code text, p_client_ref uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me public.members%rowtype;
  v_prev public.check_ins%rowtype;
  v_parts text[];
  v_window bigint;
  v_at timestamptz;
  v_when timestamptz;
  v_day date;
  v_secret bytea;
  v_outcome text;
begin
  select * into v_me from public.members where id = auth.uid();
  if not found then
    raise exception 'Join the gym first';
  end if;
  if v_me.role = 'display' then
    raise exception 'The TV account can''t check in';
  end if;
  if p_client_ref is null then
    raise exception 'Missing scan id';
  end if;

  -- A queued scan sent twice: answer the same as the first time.
  select * into v_prev from public.check_ins where client_ref = p_client_ref;
  if found then
    if v_prev.member_id <> v_me.id then
      raise exception 'Scan id already used';
    end if;
    return jsonb_build_object(
      'outcome', case when v_prev.counted then 'counted' else 'already_counted' end,
      'day', v_prev.day_key);
  end if;

  if v_me.status <> 'active' then
    return jsonb_build_object('outcome', 'not_active');
  end if;

  v_parts := pg_catalog.regexp_match(coalesce(p_code, ''), '^([0-9]{1,12})\.([0-9a-f]{12})$');
  if v_parts is null then
    return jsonb_build_object('outcome', 'invalid_code');
  end if;
  v_window := v_parts[1]::bigint;
  v_at := public.tv_code_time(v_window);
  if v_at > now() + interval '2 minutes' then
    return jsonb_build_object('outcome', 'invalid_code');
  end if;
  if v_at < now() - interval '24 hours' then
    return jsonb_build_object('outcome', 'expired');
  end if;

  v_day := (v_at at time zone 'Asia/Manila')::date;
  select s.secret into v_secret from public.tv_day_secrets s
  where s.gym_id = v_me.gym_id and s.day_key = v_day;
  if v_secret is null or public.tv_code_mac(v_secret, v_window) <> v_parts[2] then
    return jsonb_build_object('outcome', 'invalid_code');
  end if;

  -- A fresh code is a live scan: use the server's clock. An old one was saved
  -- offline: use the time on the code, so it lands on the day of the visit.
  v_when := case when v_at > now() - interval '2 minutes'
                 then least(now(), v_at + interval '30 seconds') else v_at end;
  v_outcome := public.record_check_in(v_me, v_when, 'qr', p_client_ref, null, null);
  return jsonb_build_object('outcome', v_outcome,
                            'day', (v_when at time zone 'Asia/Manila')::date);
end;
$$;

-- Staff: check in a member by name (dead phone, no smartphone, forgot) -------------
create function public.manual_check_in(p_member_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me public.members%rowtype;
  v_target public.members%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_outcome text;
begin
  select * into v_me from public.members
  where id = auth.uid() and status = 'active' and role in ('staff', 'admin');
  if not found then
    raise exception 'Staff only';
  end if;
  if char_length(v_reason) not between 1 and 120 then
    raise exception 'Please give a short reason (up to 120 characters)';
  end if;

  select * into v_target from public.members
  where id = p_member_id and gym_id = v_me.gym_id;
  if not found then
    raise exception 'Member not found';
  end if;
  if v_target.role = 'display' then
    raise exception 'The TV account can''t check in';
  end if;
  if v_target.status <> 'active' then
    raise exception 'Approve the member first';
  end if;

  v_outcome := public.record_check_in(v_target, now(), 'manual', null, v_me.id, v_reason);
  return jsonb_build_object('outcome', v_outcome, 'day', (now() at time zone 'Asia/Manila')::date);
end;
$$;

-- Function privileges ---------------------------------------------------------------
revoke all on function
  public.tv_code_mac(bytea, bigint),
  public.tv_code_time(bigint),
  public.get_tv_secrets(),
  public.record_check_in(public.members, timestamptz, text, uuid, uuid, text),
  public.check_in_with_code(text, uuid),
  public.manual_check_in(uuid, text)
  from public, anon, authenticated;
grant execute on function
  public.get_tv_secrets(),
  public.check_in_with_code(text, uuid),
  public.manual_check_in(uuid, text)
  to authenticated;
