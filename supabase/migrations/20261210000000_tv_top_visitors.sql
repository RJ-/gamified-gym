-- TV top visitors this week (before soft launch)
--
-- The TV now shows the top 5 visitors of the current week next to the top
-- streaks. The visit counts come from the check-in days get_tv_dashboard()
-- already returns, so the only change here is each opted-in member's total
-- XP (the sum of their xp_ledger rows, adjustments included). Still only
-- members who turned on "Show me on the TV" and have a nickname.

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
               'xp', (select coalesce(sum(x.amount), 0) from public.xp_ledger x where x.member_id = m.id),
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

-- create or replace keeps the old grants; restate them anyway.
revoke all on function public.get_tv_dashboard() from public, anon;
grant execute on function public.get_tv_dashboard() to authenticated;
