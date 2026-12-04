-- Week 4: the weekly target bonus (+150 XP), granted every Monday 00:05 Manila.
--
-- Same rule as weeklyBonusesDue() in src/lib/rules/xp.ts:
--   * +150 XP for every FINISHED week (Monday to Sunday, Manila time) in which
--     the member had at least weekly_target counted, non-voided check-ins
--     (target kept between 2 and 4)
--   * the current week never gets a bonus until it is over
--   * already-granted weeks are skipped by the unique (member_id, kind, ref)
--     index, so running the job twice, or late, grants nothing extra; a missed
--     Monday is caught up the next time it runs
-- Closure weeks don't matter here: a week the member met anyway still earns.

create function public.grant_weekly_bonuses() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_this_week date := pg_catalog.date_trunc('week', (now() at time zone 'Asia/Manila'))::date;
  v_count integer;
begin
  insert into public.xp_ledger (gym_id, member_id, amount, kind, ref)
  select m.gym_id, m.id, 150, 'weekly_bonus', w.week_start::text
  from (
    select c.member_id,
           pg_catalog.date_trunc('week', c.day_key::timestamp)::date as week_start,
           count(distinct c.day_key) as sessions
    from public.check_ins c
    where c.counted and c.voided_at is null
    group by 1, 2
  ) w
  join public.members m on m.id = w.member_id
  where w.week_start < v_this_week
    and m.role <> 'display'
    and w.sessions >= least(4, greatest(2, m.weekly_target))
  on conflict (member_id, kind, ref) where kind <> 'adjustment' do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Only the scheduler (and the SQL editor) runs it.
revoke all on function public.grant_weekly_bonuses() from public, anon, authenticated;

-- Schedule: Monday 00:05 Manila = Sunday 16:05 UTC (pg_cron runs in UTC).
-- On Supabase this turns on the Cron extension. Plain Postgres without
-- pg_cron (CI) skips it.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    execute $q$ select cron.schedule('weekly-bonus', '5 16 * * 0', 'select public.grant_weekly_bonuses()') $q$;
  else
    raise notice 'pg_cron not available: weekly-bonus job not scheduled';
  end if;
end $$;
