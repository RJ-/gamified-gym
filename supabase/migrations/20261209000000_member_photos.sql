-- Profile photos (before the soft launch).
--
-- A member can add one small square photo (the phone shrinks it to a 256 x 256
-- JPEG, about 20 KB, before it is sent; WebP is allowed too). It shows on their own home
-- and profile, their share card, to staff on /admin, and on the gym TV only
-- when they opted in to the TV (same switch as the nickname).
--
-- Why a table and not Supabase Storage: the photos are tiny, there are only a
-- few dozen members, and this way the same rules as the rest of the app apply
-- (RLS, checked definer functions, account deletion cascades, CI tests, the
-- weekly backup) with no bucket to set up.
--
--   * member_photos: the image bytes. No grants at all: only the definer
--     functions below read or write it.
--   * members.photo_id: a fresh random id per upload. The app loads the image
--     from /api/photo/<photo_id>, so the browser can cache it for good and a
--     new upload gets a new address. It reveals nothing about the member.

alter table public.members add column photo_id uuid unique;

create table public.member_photos (
  member_id    uuid primary key references public.members (id) on delete cascade,
  gym_id       uuid not null references public.gyms (id),
  photo_id     uuid not null unique,
  content_type text not null check (content_type in ('image/webp', 'image/jpeg')),
  -- 256 x 256 is ~15 KB; 150 KB is a generous ceiling.
  image        bytea not null check (octet_length(image) between 100 and 150000),
  updated_at   timestamptz not null default now(),
  -- The bytes must really be that kind of image (no SVG, HTML or scripts).
  check (
    (content_type = 'image/jpeg' and substring(image from 1 for 3) = '\xffd8ff'::bytea)
    or (content_type = 'image/webp' and substring(image from 1 for 4) = '\x52494646'::bytea
        and substring(image from 9 for 4) = '\x57454250'::bytea)
  )
);

alter table public.member_photos enable row level security;
revoke all on table public.member_photos from public, anon, authenticated;

-- Member: set or remove their own photo. p_data is base64; null removes it. --------------
create function public.set_my_photo(p_content_type text, p_data text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_member public.members;
  v_photo uuid;
begin
  select * into v_member from public.members m where m.id = auth.uid();
  if v_member.id is null then
    raise exception 'Join the gym first';
  end if;
  if v_member.role = 'display' then
    raise exception 'The TV account has no photo';
  end if;

  if p_data is null then
    delete from public.member_photos where member_id = v_member.id;
    update public.members set photo_id = null where id = v_member.id;
    return null;
  end if;

  v_photo := gen_random_uuid();
  begin
    insert into public.member_photos (member_id, gym_id, photo_id, content_type, image)
    values (v_member.id, v_member.gym_id, v_photo, p_content_type, pg_catalog.decode(p_data, 'base64'))
    on conflict (member_id) do update
      set photo_id = excluded.photo_id, content_type = excluded.content_type,
          image = excluded.image, updated_at = now();
  exception when check_violation or invalid_parameter_value or invalid_text_representation then
    raise exception 'That photo didn''t work. Please pick another one.';
  end;
  update public.members set photo_id = v_photo where id = v_member.id;
  return v_photo;
end;
$$;

-- Anyone allowed to see a photo: the member, active staff of their gym, and the
-- gym's TV when the member is active and opted in to the TV. Others get nothing.
create function public.get_member_photo(p_photo_id uuid)
returns table (content_type text, data text)
language sql stable security definer set search_path = '' as $$
  select p.content_type, pg_catalog.translate(pg_catalog.encode(p.image, 'base64'), E'\n', '')
  from public.member_photos p
  join public.members m on m.id = p.member_id
  where p.photo_id = p_photo_id
    and (
      m.id = auth.uid()
      or exists (select 1 from public.members s
                 where s.id = auth.uid() and s.gym_id = p.gym_id and s.status = 'active'
                   and s.role in ('staff', 'admin'))
      or (m.status = 'active' and m.show_on_tv and m.nickname is not null
          and exists (select 1 from public.members d
                      where d.id = auth.uid() and d.gym_id = p.gym_id and d.status = 'active'
                        and d.role = 'display'))
    )
$$;

-- Live TV events, now with the photo: {name, founding, photo, today_count}. -----------
-- photo is only set together with a name (TV opt-in).
create function public.tv_notify(p_gym uuid, p_event text, p_name text, p_founding boolean, p_photo uuid)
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
                             'photo', case when p_name is not null then p_photo end,
                             'today_count', v_today),
          p_event, 'tv:' || p_gym::text;
exception when others then
  raise warning 'tv_notify failed: %', sqlerrm;
end;
$$;

create or replace function public.tv_notify(p_gym uuid, p_event text, p_name text, p_founding boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.tv_notify(p_gym, p_event, p_name, p_founding, null::uuid);
end;
$$;

-- Check-in: same as the founding migration, plus the photo for the TV banner. ---------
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
    p_member.founding_member,
    p_member.photo_id);

  return case when v_counted then 'counted' else 'already_counted' end;
end;
$$;

-- TV dashboard: same as the founding migration, plus each opted-in streaker's photo. ---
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
               'photo', m.photo_id,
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
  public.set_my_photo(text, text),
  public.get_member_photo(uuid),
  public.tv_notify(uuid, text, text, boolean, uuid)
  from public, anon, authenticated;
grant execute on function public.set_my_photo(text, text) to authenticated;
grant execute on function public.get_member_photo(uuid) to authenticated;
-- create or replace keeps the old grants; restate them for the ones replaced.
revoke all on function public.tv_notify(uuid, text, text, boolean) from public, anon, authenticated;
revoke all on function public.record_check_in(public.members, timestamptz, text, uuid, uuid, text)
  from public, anon, authenticated;
revoke all on function public.get_tv_dashboard() from public, anon;
grant execute on function public.get_tv_dashboard() to authenticated;
