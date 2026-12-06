-- Week 6: count failed scans during the staff trial.
--
-- The week 6 goal is "a full week with no failed scans". A scan the server
-- turns down (code not from this gym's TV, older than 24 hours, or a member
-- staff haven't approved yet) is logged in scan_failures, and /admin shows
-- the last 7 days. Problems on the phone itself (camera can't read the code)
-- never reach the server; staff note those as manual check-ins with the
-- reason "TV code not working".
--
-- Privacy: only active staff/admin of the gym can read it; rows older than 90
-- days are deleted as new ones come in; deleting an account deletes its rows.

create table public.scan_failures (
  id         bigint generated always as identity primary key,
  gym_id     uuid not null references public.gyms (id) on delete cascade,
  member_id  uuid not null references public.members (id) on delete cascade,
  outcome    text not null check (outcome in ('invalid_code', 'expired', 'not_active')),
  created_at timestamptz not null default now()
);

create index scan_failures_gym_time_idx on public.scan_failures (gym_id, created_at);

alter table public.scan_failures enable row level security;
revoke all on public.scan_failures from anon;
revoke insert, update, delete, truncate, references, trigger on public.scan_failures from authenticated;
grant select on public.scan_failures to authenticated;

create policy scan_failures_read_by_staff on public.scan_failures
  for select to authenticated using (gym_id = (select public.my_staff_gym_id()));

-- Wrap the week 3 check-in so every turned-down scan is logged. The old
-- function keeps its body under a new name and can't be called directly.
alter function public.check_in_with_code(text, uuid) rename to check_in_with_code_unlogged;
revoke all on function public.check_in_with_code_unlogged(text, uuid) from public, anon, authenticated;

create function public.check_in_with_code(p_code text, p_client_ref uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb := public.check_in_with_code_unlogged(p_code, p_client_ref);
  v_gym uuid;
begin
  if v_result ->> 'outcome' in ('invalid_code', 'expired', 'not_active') then
    select m.gym_id into v_gym from public.members m where m.id = auth.uid();
    if v_gym is not null then
      insert into public.scan_failures (gym_id, member_id, outcome)
      values (v_gym, auth.uid(), v_result ->> 'outcome');
      delete from public.scan_failures f
      where f.gym_id = v_gym and f.created_at < now() - interval '90 days';
    end if;
  end if;
  return v_result;
end;
$$;

revoke all on function public.check_in_with_code(text, uuid) from public, anon;
grant execute on function public.check_in_with_code(text, uuid) to authenticated;
