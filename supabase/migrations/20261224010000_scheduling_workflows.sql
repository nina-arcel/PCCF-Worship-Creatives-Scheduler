-- Scheduling workflows: removes the separate "coordinator" flag, lets members
-- see dates before assignments are published, and adds requests and rules.
-- Requires the three earlier migrations. Runs as one transaction, so if any
-- statement fails nothing is changed.
begin;

-- 1. Remove the coordinator flag. Any leader can publish. The Program
--    Coordinator serving position is unrelated and stays.
drop trigger if exists months_coordinator_publish on public.months;
drop function if exists public.enforce_coordinator_publish();
drop function if exists public.is_coordinator();
drop index if exists public.profiles_single_coordinator_idx;
alter table public.profiles drop constraint if exists coordinator_must_be_leader;
alter table public.profiles drop column if exists is_coordinator;

create or replace function public.update_member_details(
  target_member_id uuid,
  member_full_name text,
  member_access_role public.access_role,
  member_group_label public.group_label,
  member_positions jsonb
)
returns public.profiles
language plpgsql
security invoker
set search_path = public
as $$
declare
  current_profile public.profiles;
  updated_profile public.profiles;
begin
  select * into current_profile
  from public.profiles
  where id = target_member_id
  for update;

  if not found then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;

  if current_profile.id = auth.uid()
     and current_profile.access_role <> member_access_role then
    raise exception 'You cannot change your own access role' using errcode = '42501';
  end if;

  if member_positions is null or jsonb_typeof(member_positions) <> 'array' then
    raise exception 'Member positions must be an array' using errcode = '22023';
  end if;

  update public.profiles
  set full_name = member_full_name,
      access_role = member_access_role,
      group_label = member_group_label
  where id = target_member_id
  returning * into updated_profile;

  delete from public.member_positions as existing
  where existing.member_id = target_member_id
    and not exists (
      select 1
      from jsonb_to_recordset(member_positions) as requested(
        position_id uuid,
        level public.position_level
      )
      where requested.position_id = existing.position_id
    );

  insert into public.member_positions as existing (member_id, position_id, level)
  select target_member_id, requested.position_id, requested.level
  from jsonb_to_recordset(member_positions) as requested(
    position_id uuid,
    level public.position_level
  )
  on conflict (member_id, position_id) do update
  set level = excluded.level
  where existing.level is distinct from excluded.level;

  return updated_profile;
end;
$$;

-- 2. New columns.
alter table public.months
  add column availability_deadline timestamptz,
  add column dates_published boolean not null default false;
update public.months set dates_published = true where stage <> 'collecting';

-- Each day of a special event is its own row; event_group ties the days together.
alter table public.services add column event_group uuid;
update public.services set event_group = gen_random_uuid() where kind = 'event';
alter table public.services
  add constraint event_group_matches_kind check ((kind = 'event') = (event_group is not null));

-- section and role_tag drive the assignment rules, so renaming is safe.
alter table public.ministries
  add column section text not null default 'tech' check (section in ('band', 'singers', 'tech')),
  add column sort_order integer not null default 100;
update public.ministries set section = 'band', sort_order = 1 where name = 'Band';
update public.ministries set section = 'singers', sort_order = 2 where name = 'Singers';
update public.ministries set sort_order = 3 where name = 'Tech/Creatives';

alter table public.positions
  add column role_tag text check (role_tag in ('mixer', 'message', 'program_coordinator')),
  add column sort_order integer not null default 100;
update public.positions set role_tag = 'mixer' where name = 'Mixer';
update public.positions set role_tag = 'message' where name = 'Message (Canva)';
update public.positions set role_tag = 'program_coordinator' where name = 'Program Coordinator';
update public.positions set sort_order = ordered.place
from (values
  ('Guitar 1', 1), ('Guitar 2', 2), ('Bass', 3), ('Drums', 4), ('Keys', 5),
  ('Lead', 1), ('Sub-lead', 2), ('Back-up', 3),
  ('Program Coordinator', 1), ('Freeshow', 2), ('Canva Presenter', 3),
  ('Message (Canva)', 4), ('Lights', 5), ('Live', 6), ('Tech & Live Sound', 7),
  ('Tech', 8), ('Photo & Video', 9), ('Mixer', 10)
) as ordered(name, place)
where positions.name = ordered.name;

-- A replaced assignment stays as history, so only current ones must be unique.
alter table public.assignments add column override_reason text;
alter table public.assignments
  drop constraint if exists assignments_service_id_position_id_member_id_key;
create unique index assignments_current_idx
  on public.assignments (service_id, position_id, member_id) where status <> 'replaced';

-- 3. New tables.
create table public.event_practice_availability (
  member_id uuid not null references public.profiles(id) on delete cascade,
  event_group uuid not null,
  status public.availability_status not null,
  primary key (member_id, event_group)
);

create table public.assignment_rules (
  key text primary key,
  action text not null check (action in ('allow', 'warn', 'block'))
);
insert into public.assignment_rules (key, action) values
  ('instrument_mixer', 'allow'),
  ('singer_message_coordinator', 'allow'),
  ('other_two_roles', 'warn'),
  ('two_instruments', 'block'),
  ('two_singing_parts', 'block'),
  ('trainee_alone', 'warn');

create table public.slot_requests (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services(id) on delete cascade,
  position_id uuid not null references public.positions(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  assignment_id uuid references public.assignments(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'cancelled', 'completed')),
  volunteered boolean not null default false,
  override_reason text,
  created_at timestamptz not null default now()
);
create index slot_requests_member_idx on public.slot_requests (member_id, status);
create unique index slot_requests_open_idx
  on public.slot_requests (service_id, position_id, member_id)
  where status in ('pending', 'accepted');

create trigger event_practice_availability_audit
after insert or update or delete on public.event_practice_availability
for each row execute function public.log_change();
create trigger assignment_rules_audit
after insert or update or delete on public.assignment_rules
for each row execute function public.log_change();
create trigger slot_requests_audit
after insert or update or delete on public.slot_requests
for each row execute function public.log_change();

-- 4. Who can read what. Members see dates and practice times as soon as a
--    leader publishes the dates; closed months are for leaders only.
drop policy months_read on public.months;
create policy months_read on public.months for select to authenticated
using ((select public.is_leader()) or (dates_published and stage <> 'closed'));

drop policy services_read on public.services;
create policy services_read on public.services for select to authenticated
using (
  (select public.is_leader())
  or exists (
    select 1 from public.months
    where months.id = services.month_id
      and months.dates_published and months.stage <> 'closed'
  )
);

-- Members read other people's assignments through published_schedule, which
-- leaves out leaders' override reasons.
drop policy assignments_read on public.assignments;
create policy assignments_read on public.assignments for select to authenticated
using (
  (select public.is_leader())
  or (
    member_id = (select auth.uid())
    and exists (
      select 1 from public.services
      join public.months on months.id = services.month_id
      where services.id = assignments.service_id and months.stage = 'published'
    )
  )
);

-- Availability is written only through save_availability and the functions below.
drop policy availability_insert_own on public.availability;
drop policy availability_update_own on public.availability;
drop policy availability_leader_write on public.availability;
revoke all on public.availability from anon, authenticated;

alter table public.event_practice_availability enable row level security;
alter table public.assignment_rules enable row level security;
alter table public.slot_requests enable row level security;

create policy event_practice_read on public.event_practice_availability
for select to authenticated
using (member_id = (select auth.uid()) or (select public.is_leader()));
create policy assignment_rules_read on public.assignment_rules
for select to authenticated using ((select public.is_leader()));
create policy assignment_rules_update on public.assignment_rules
for update to authenticated
using ((select public.is_leader())) with check ((select public.is_leader()));
create policy slot_requests_read on public.slot_requests for select to authenticated
using (member_id = (select auth.uid()) or (select public.is_leader()));
create policy slot_requests_leader_write on public.slot_requests for all to authenticated
using ((select public.is_leader())) with check ((select public.is_leader()));

revoke all on public.event_practice_availability, public.assignment_rules,
  public.slot_requests from anon, authenticated;
grant select on public.event_practice_availability to authenticated;
grant select, update on public.assignment_rules to authenticated;
grant select, insert, update, delete on public.slot_requests to authenticated;

drop view public.member_availability;
create view public.member_availability
with (security_barrier = true)
as
select member_id, service_id, status, note, entered_by, updated_at
from public.availability
where member_id = (select auth.uid());

drop view public.leader_availability;
create view public.leader_availability
with (security_barrier = true)
as
select availability.member_id, availability.service_id, services.month_id,
  availability.status, availability.note, availability.entered_by,
  availability.updated_at
from public.availability
join public.services on services.id = availability.service_id
where (select public.is_leader());

drop view public.published_schedule;
create view public.published_schedule
with (security_barrier = true)
as
select assignments.id, assignments.service_id, services.month_id, services.date,
  services.name as service_name, services.kind, services.session, services.practice_at,
  assignments.position_id, positions.name as position_name, positions.role_tag,
  positions.sort_order as position_order,
  ministries.name as ministry_name, ministries.sort_order as ministry_order,
  assignments.member_id, profiles.full_name as member_name, assignments.status
from public.assignments
join public.services on services.id = assignments.service_id
join public.months on months.id = services.month_id
join public.positions on positions.id = assignments.position_id
join public.ministries on ministries.id = positions.ministry_id
join public.profiles on profiles.id = assignments.member_id
where assignments.status <> 'replaced'
  and (select auth.uid()) is not null
  and (months.stage = 'published'
    or (months.stage = 'closed' and (select public.is_leader())));

revoke all on public.member_availability, public.leader_availability,
  public.published_schedule from anon, authenticated;
grant select on public.member_availability, public.leader_availability,
  public.published_schedule to authenticated;

-- 5. Workflow functions. Messages raised with code P0001 are shown to users.

-- Creates a month with every Sunday and Wednesday in it.
create function public.open_month(
  target_year integer, target_month integer, deadline timestamptz
)
returns public.months
language plpgsql security invoker
set search_path = public
as $$
declare
  new_month public.months;
  first_day date := make_date(target_year, target_month, 1);
begin
  if not public.is_leader() then
    raise exception 'Leader access required' using errcode = '42501';
  end if;
  if exists (select 1 from public.months where year = target_year and month = target_month) then
    raise exception 'That month is already open';
  end if;

  insert into public.months (year, month, availability_deadline)
  values (target_year, target_month, deadline)
  returning * into new_month;

  insert into public.services (month_id, date, name)
  select new_month.id, days.day::date, 'Worship Service'
  from generate_series(first_day, first_day + interval '1 month' - interval '1 day', interval '1 day') as days(day)
  where extract(dow from days.day) in (0, 3);

  return new_month;
end;
$$;

-- Saves a member's answers for a month. Members save their own; leaders can
-- save for anyone, and entered_by records who did. An answer of no_response
-- (or a null option) clears the stored answer.
create function public.save_availability(
  target_member_id uuid,
  target_month_id uuid,
  answers jsonb,
  practice jsonb,
  event_practice jsonb
)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  target public.months;
begin
  if auth.uid() is null
     or (target_member_id <> auth.uid() and not public.is_leader()) then
    raise exception 'You can only save your own availability' using errcode = '42501';
  end if;

  select * into target from public.months where id = target_month_id;
  if not found or (not target.dates_published and not public.is_leader()) then
    raise exception 'That month is not open for availability';
  end if;
  if target.stage = 'closed' then
    raise exception 'This month is closed';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(answers) as answer(service_id uuid)
    where not exists (
      select 1 from public.services
      where services.id = answer.service_id and services.month_id = target_month_id
    )
  ) or exists (
    select 1 from jsonb_to_recordset(event_practice) as answer(event_group uuid)
    where not exists (
      select 1 from public.services
      where services.event_group = answer.event_group and services.month_id = target_month_id
    )
  ) or exists (
    select 1 from jsonb_to_recordset(practice) as answer(week_start date)
    where answer.week_start is null
      or extract(dow from answer.week_start) <> 6
      or answer.week_start not between
        make_date(target.year, target.month, 1) - 6
        and (make_date(target.year, target.month, 1) + interval '1 month' - interval '1 day')::date
  ) then
    raise exception 'The dates for this month have changed. Reload and try again';
  end if;

  delete from public.availability
  using jsonb_to_recordset(answers) as answer(service_id uuid, status public.availability_status)
  where availability.member_id = target_member_id
    and availability.service_id = answer.service_id
    and answer.status = 'no_response';

  insert into public.availability as existing (member_id, service_id, status, note, entered_by)
  select target_member_id, answer.service_id, answer.status,
    nullif(btrim(answer.note), ''), auth.uid()
  from jsonb_to_recordset(answers) as answer(
    service_id uuid, status public.availability_status, note text
  )
  where answer.status <> 'no_response'
  on conflict (member_id, service_id) do update
  set status = excluded.status, note = excluded.note,
      entered_by = excluded.entered_by, updated_at = now()
  where (existing.status, existing.note) is distinct from (excluded.status, excluded.note);

  -- Going unavailable after publishing opens the slot for a replacement.
  if target.stage = 'published' then
    update public.assignments
    set status = 'needs_replacement'
    from public.availability, public.services
    where assignments.member_id = target_member_id
      and assignments.status in ('assigned', 'confirmed')
      and availability.member_id = target_member_id
      and availability.service_id = assignments.service_id
      and availability.status = 'not_available'
      and services.id = assignments.service_id
      and services.date >= current_date
      and assignments.service_id in (
        select answer.service_id from jsonb_to_recordset(answers) as answer(service_id uuid)
      );
  end if;

  delete from public.practice_preferences
  using jsonb_to_recordset(practice) as answer(week_start date, option public.practice_option)
  where practice_preferences.member_id = target_member_id
    and practice_preferences.week_start = answer.week_start
    and answer.option is null;
  insert into public.practice_preferences as existing (member_id, week_start, option)
  select target_member_id, answer.week_start, answer.option
  from jsonb_to_recordset(practice) as answer(week_start date, option public.practice_option)
  where answer.option is not null
  on conflict (member_id, week_start) do update set option = excluded.option
  where existing.option is distinct from excluded.option;

  delete from public.event_practice_availability
  using jsonb_to_recordset(event_practice) as answer(event_group uuid, status public.availability_status)
  where event_practice_availability.member_id = target_member_id
    and event_practice_availability.event_group = answer.event_group
    and answer.status = 'no_response';
  insert into public.event_practice_availability as existing (member_id, event_group, status)
  select target_member_id, answer.event_group, answer.status
  from jsonb_to_recordset(event_practice) as answer(event_group uuid, status public.availability_status)
  where answer.status <> 'no_response'
  on conflict (member_id, event_group) do update set status = excluded.status
  where existing.status is distinct from excluded.status;
end;
$$;

create function public.confirm_assignment(target_assignment_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  update public.assignments
  set status = 'confirmed'
  from public.services, public.months
  where assignments.id = target_assignment_id
    and assignments.member_id = auth.uid()
    and assignments.status = 'assigned'
    and services.id = assignments.service_id
    and months.id = services.month_id
    and months.stage = 'published';
  if not found then
    raise exception 'This assignment can no longer be confirmed';
  end if;
end;
$$;

-- "Not available" on an assignment, by the member or by a leader for them.
create function public.decline_assignment(target_assignment_id uuid, reason text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  target public.assignments;
begin
  select assignments.* into target
  from public.assignments
  join public.services on services.id = assignments.service_id
  join public.months on months.id = services.month_id
  where assignments.id = target_assignment_id
    and (assignments.member_id = auth.uid() or public.is_leader())
    and assignments.status in ('assigned', 'confirmed')
    and months.stage = 'published'
  for update of assignments;
  if not found then
    raise exception 'This assignment can no longer be changed';
  end if;

  -- Not being available covers every role the member has in that service.
  update public.assignments
  set status = 'needs_replacement'
  where service_id = target.service_id and member_id = target.member_id
    and status in ('assigned', 'confirmed');

  insert into public.availability as existing (member_id, service_id, status, note, entered_by)
  values (target.member_id, target.service_id, 'not_available', nullif(btrim(reason), ''), auth.uid())
  on conflict (member_id, service_id) do update
  set status = excluded.status, note = coalesce(excluded.note, existing.note),
      entered_by = excluded.entered_by, updated_at = now();
end;
$$;

-- Assigns a member, optionally replacing an existing assignment or completing
-- a request the member accepted. The API checks the role-combination rules first.
create function public.assign_member(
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
  elsif exists (
    select 1 from public.leader_availability
    where member_id = target_member_id and service_id = target_service_id
      and status = 'not_available'
  ) then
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

-- A member answers a request. Filling an empty position takes effect at once;
-- replacing someone, or adding a second role or person, waits for a leader.
create function public.respond_to_request(target_request_id uuid, accept boolean)
returns text
language plpgsql security definer
set search_path = public
as $$
declare
  target public.slot_requests;
begin
  select * into target from public.slot_requests
  where id = target_request_id and member_id = auth.uid();
  if not found then
    raise exception 'This request is no longer open';
  end if;

  perform 1 from public.services
  join public.months on months.id = services.month_id
  where services.id = target.service_id and months.stage <> 'closed'
  for update of services;
  if not found then
    raise exception 'This month is closed';
  end if;

  update public.slot_requests
  set status = case when accept then 'accepted' else 'declined' end
  where id = target.id and status = 'pending';
  if not found then
    raise exception 'This request is no longer open';
  end if;
  if not accept then return 'declined'; end if;

  insert into public.availability as existing (member_id, service_id, status, entered_by)
  values (auth.uid(), target.service_id, 'available', auth.uid())
  on conflict (member_id, service_id) do update
  set status = 'available', note = null, entered_by = excluded.entered_by, updated_at = now()
  where existing.status <> 'available';

  if target.assignment_id is null and not exists (
    select 1 from public.assignments
    where service_id = target.service_id and status <> 'replaced'
      and (member_id = auth.uid() or position_id = target.position_id)
  ) then
    insert into public.assignments (service_id, position_id, member_id, status, override_reason)
    values (target.service_id, target.position_id, auth.uid(), 'confirmed', target.override_reason);
    update public.slot_requests set status = 'completed' where id = target.id;
    return 'completed';
  end if;
  return 'accepted';
end;
$$;

-- Slots needing a replacement that the signed-in member is qualified to fill.
create function public.open_slots()
returns table (
  assignment_id uuid, service_id uuid, position_id uuid, position_name text,
  date date, service_name text, session public.service_session
)
language sql stable security definer
set search_path = public
as $$
  select assignments.id, services.id, positions.id, positions.name,
    services.date, services.name, services.session
  from public.assignments
  join public.services on services.id = assignments.service_id
  join public.months on months.id = services.month_id
  join public.positions on positions.id = assignments.position_id
  join public.member_positions
    on member_positions.position_id = assignments.position_id
    and member_positions.member_id = auth.uid()
  where assignments.status = 'needs_replacement'
    and assignments.member_id <> auth.uid()
    and months.stage = 'published'
    and services.date >= current_date
    and not exists (
      select 1 from public.assignments as mine
      where mine.service_id = assignments.service_id
        and mine.position_id = assignments.position_id
        and mine.member_id = auth.uid() and mine.status <> 'replaced'
    )
    and not exists (
      select 1 from public.slot_requests
      where slot_requests.service_id = assignments.service_id
        and slot_requests.position_id = assignments.position_id
        and slot_requests.member_id = auth.uid()
        and slot_requests.status in ('pending', 'accepted')
    )
  order by services.date;
$$;

create function public.volunteer_for_slot(target_assignment_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  slot record;
begin
  select * into slot from public.open_slots() as slots
  where slots.assignment_id = target_assignment_id;
  if not found then
    raise exception 'This slot is no longer open';
  end if;
  insert into public.slot_requests (service_id, position_id, member_id, assignment_id, status, volunteered)
  values (slot.service_id, slot.position_id, auth.uid(), target_assignment_id, 'accepted', true);
  insert into public.availability as existing (member_id, service_id, status, entered_by)
  values (auth.uid(), slot.service_id, 'available', auth.uid())
  on conflict (member_id, service_id) do update
  set status = 'available', note = null, entered_by = excluded.entered_by, updated_at = now()
  where existing.status <> 'available';
end;
$$;

revoke all on function
  public.open_month(integer, integer, timestamptz),
  public.save_availability(uuid, uuid, jsonb, jsonb, jsonb),
  public.confirm_assignment(uuid),
  public.decline_assignment(uuid, text),
  public.assign_member(uuid, uuid, uuid, text, uuid, uuid),
  public.respond_to_request(uuid, boolean),
  public.open_slots(),
  public.volunteer_for_slot(uuid)
from public, anon;
grant execute on function
  public.open_month(integer, integer, timestamptz),
  public.save_availability(uuid, uuid, jsonb, jsonb, jsonb),
  public.confirm_assignment(uuid),
  public.decline_assignment(uuid, text),
  public.assign_member(uuid, uuid, uuid, text, uuid, uuid),
  public.respond_to_request(uuid, boolean),
  public.open_slots(),
  public.volunteer_for_slot(uuid)
to authenticated;

commit;
