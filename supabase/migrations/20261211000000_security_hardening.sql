-- Pre-launch security hardening (audit of 2026-12-11).
--
-- 1. Scan flooding. Any Google account can sign up (as pending) and call
--    check_in_with_code() as often as it likes. Before this, every turned-down
--    scan added a scan_failures row, and every extra scan with a valid code
--    added a check_ins row and flashed a banner on the gym TV. A script could
--    fill the free database (500 MB) or spam the TV. Now:
--      * at most 20 failed scans per member per hour are logged (the scan is
--        still answered the same way; only the log entry is skipped)
--      * at most 5 extra (not counted) QR scans per member per day are saved
--        and sent to the TV. Later ones answer already_counted and change
--        nothing. Counted check-ins and staff manual check-ins are never capped.
-- 2. Names. The app only allows letters, numbers and a little punctuation,
--    but the database only checked length and control characters, so a
--    direct API call could save "<", ">" or invisible direction-changing
--    characters (U+202E) that make a nickname on the TV read differently.
--    New rows and edits are now checked; existing rows are left alone
--    (NOT VALID), since the app never let those characters in.

-- 1a. Failed-scan log: capped per member -------------------------------------------
create index if not exists scan_failures_member_time_idx
  on public.scan_failures (member_id, created_at);

create or replace function public.check_in_with_code(p_code text, p_client_ref uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb := public.check_in_with_code_unlogged(p_code, p_client_ref);
  v_gym uuid;
begin
  if v_result ->> 'outcome' in ('invalid_code', 'expired', 'not_active') then
    select m.gym_id into v_gym from public.members m where m.id = auth.uid();
    if v_gym is not null
       and (select count(*) from public.scan_failures f
            where f.member_id = auth.uid()
              and f.created_at > now() - interval '1 hour') < 20 then
      insert into public.scan_failures (gym_id, member_id, outcome)
      values (v_gym, auth.uid(), v_result ->> 'outcome');
      delete from public.scan_failures f
      where f.gym_id = v_gym and f.created_at < now() - interval '90 days';
    end if;
  end if;
  return v_result;
end;
$$;

-- 1b. Extra QR scans: capped per member per day -------------------------------------
-- Same as the member_photos version, plus the cap.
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

  -- Already counted today and already scanned a few extra times: nothing to
  -- save, and nothing to show on the TV again.
  if not v_counted and p_method = 'qr' and (
       select count(*) from public.check_ins c
       where c.member_id = p_member.id and c.day_key = v_day
         and not c.counted and c.method = 'qr') >= 5 then
    return 'already_counted';
  end if;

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
    p_member.founding_member,
    p_member.photo_id);

  return case when v_counted then 'counted' else 'already_counted' end;
end;
$$;

-- 2. Names: no angle brackets, zero-width or direction-changing characters --------
alter table public.members
  add constraint members_nickname_safe_chars
    check (nickname !~ '[<>​-‏‪-‮⁠-⁤⁦-⁩﻿]') not valid,
  add constraint members_full_name_safe_chars
    check (full_name !~ '[<>​-‏‪-‮⁠-⁤⁦-⁩﻿]') not valid;

-- Function privileges ---------------------------------------------------------------
-- create or replace keeps the old grants; restate them anyway.
revoke all on function public.check_in_with_code(text, uuid) from public, anon;
grant execute on function public.check_in_with_code(text, uuid) to authenticated;
revoke all on function public.record_check_in(public.members, timestamptz, text, uuid, uuid, text)
  from public, anon, authenticated;
