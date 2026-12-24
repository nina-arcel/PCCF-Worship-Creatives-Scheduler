-- A member can be assigned only after their availability for that date is saved
-- as Available: by them, by a leader on their behalf, or by accepting a request.
-- Existing assignments are not changed. Run after
-- 20261224010000_scheduling_workflows.sql. Safe to run more than once.
begin;

create or replace function public.assign_member(
  target_service_id uuid,
  target_position_id uuid,
  target_member_id uuid,
  reason text default null,
  replaces_assignment_id uuid default null,
  accepted_request_id uuid default null
)
returns public.assignments
language plpgsql security invoker
set search_path = public
as $$
declare
  created public.assignments;
  answer public.availability_status;
begin
  if not public.is_leader() then
    raise exception 'Leader access required' using errcode = '42501';
  end if;

  perform 1 from public.services
  join public.months on months.id = services.month_id
  where services.id = target_service_id and months.stage <> 'closed'
  for update of services;
  if not found then
    raise exception 'This month is closed or the service no longer exists';
  end if;

  if not exists (
    select 1 from public.member_positions
    where member_id = target_member_id and position_id = target_position_id
  ) then
    raise exception 'This member does not hold that position';
  end if;

  if accepted_request_id is not null then
    update public.slot_requests set status = 'completed'
    where id = accepted_request_id and status = 'accepted'
      and service_id = target_service_id and position_id = target_position_id
      and member_id = target_member_id
      and assignment_id is not distinct from replaces_assignment_id;
    if not found then
      raise exception 'This request is no longer waiting for confirmation';
    end if;
  end if;

  -- Accepting a request records Available, so this holds for requests too.
  select status into answer from public.leader_availability
  where member_id = target_member_id and service_id = target_service_id;
  if answer is null then
    raise exception 'This member has not submitted availability for this date yet';
  elsif answer <> 'available' then
    raise exception 'This member marked the date Not available. Send a request instead';
  end if;

  if replaces_assignment_id is not null then
    update public.assignments
    set status = 'replaced', replaced_by = target_member_id
    where id = replaces_assignment_id and status <> 'replaced'
      and service_id = target_service_id and position_id = target_position_id;
    if not found then
      raise exception 'That slot has already been filled';
    end if;
  end if;

  if exists (
    select 1 from public.assignments
    where service_id = target_service_id and position_id = target_position_id
      and member_id = target_member_id and status <> 'replaced'
  ) then
    raise exception 'This member is already in that position';
  end if;

  insert into public.assignments (service_id, position_id, member_id, status, override_reason)
  values (
    target_service_id, target_position_id, target_member_id,
    case when accepted_request_id is null then 'assigned' else 'confirmed' end::public.assignment_status,
    nullif(btrim(reason), '')
  )
  returning * into created;

  update public.slot_requests set status = 'cancelled'
  where status in ('pending', 'accepted')
    and (assignment_id = replaces_assignment_id
      or (service_id = target_service_id and position_id = target_position_id
        and member_id = target_member_id));

  return created;
end;
$$;

-- Adds created_at, which shows leaders who first answered after the deadline.
create or replace view public.leader_availability
with (security_barrier = true)
as
select availability.member_id, availability.service_id, services.month_id,
  availability.status, availability.note, availability.entered_by,
  availability.updated_at, availability.created_at
from public.availability
join public.services on services.id = availability.service_id
where (select public.is_leader());

commit;
