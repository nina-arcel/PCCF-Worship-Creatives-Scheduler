create extension if not exists pgcrypto;

create type public.access_role as enum ('member', 'leader');
create type public.group_label as enum ('youth_band', 'jam');
create type public.position_level as enum ('regular', 'trainee', 'mentor');
create type public.month_stage as enum ('collecting', 'scheduling', 'published', 'closed');
create type public.service_kind as enum ('service', 'event');
create type public.service_session as enum ('AM', 'PM');
create type public.availability_status as enum ('available', 'not_available', 'no_response');
create type public.practice_option as enum ('saturday', 'sunday', 'either', 'neither');
create type public.assignment_status as enum ('assigned', 'confirmed', 'needs_replacement', 'replaced');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null unique,
  access_role public.access_role not null default 'member',
  is_coordinator boolean not null default false,
  group_label public.group_label,
  created_at timestamptz not null default now(),
  constraint coordinator_must_be_leader check (not is_coordinator or access_role = 'leader')
);
create unique index profiles_single_coordinator_idx
  on public.profiles (is_coordinator) where is_coordinator;

create table public.ministries (
  id uuid primary key default gen_random_uuid(),
  name text not null unique
);

create table public.positions (
  id uuid primary key default gen_random_uuid(),
  ministry_id uuid not null references public.ministries(id) on delete cascade,
  name text not null,
  unique (ministry_id, name)
);

create table public.member_positions (
  member_id uuid not null references public.profiles(id) on delete cascade,
  position_id uuid not null references public.positions(id) on delete cascade,
  level public.position_level not null default 'regular',
  primary key (member_id, position_id)
);

create table public.months (
  id uuid primary key default gen_random_uuid(),
  year integer not null check (year between 2000 and 2200),
  month integer not null check (month between 1 and 12),
  stage public.month_stage not null default 'collecting',
  unique (year, month)
);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  month_id uuid not null references public.months(id) on delete cascade,
  date date not null,
  ends_on date,
  name text not null,
  kind public.service_kind not null default 'service',
  session public.service_session,
  practice_at timestamptz,
  constraint event_end_after_start check (ends_on is null or ends_on >= date),
  constraint normal_service_on_sunday_or_wednesday check (
    kind = 'event' or extract(dow from date) in (0, 3)
  )
);

create table public.availability (
  member_id uuid not null references public.profiles(id) on delete cascade,
  service_id uuid not null references public.services(id) on delete cascade,
  status public.availability_status not null default 'no_response',
  note text,
  entered_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (member_id, service_id)
);

create table public.practice_preferences (
  member_id uuid not null references public.profiles(id) on delete cascade,
  week_start date not null,
  option public.practice_option not null,
  primary key (member_id, week_start)
);

create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services(id) on delete cascade,
  position_id uuid not null references public.positions(id),
  member_id uuid not null references public.profiles(id),
  status public.assignment_status not null default 'assigned',
  replaced_by uuid references public.profiles(id),
  unique (service_id, position_id, member_id)
);

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  record jsonb not null,
  changed_at timestamptz not null default now()
);

create index services_month_date_idx on public.services(month_id, date);
create index assignments_service_idx on public.assignments(service_id);
create index availability_service_idx on public.availability(service_id);

create or replace function public.is_leader()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and access_role = 'leader'
  );
$$;

create or replace function public.is_coordinator()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid())
      and access_role = 'leader'
      and is_coordinator
  );
$$;

revoke all on function public.is_leader() from public, anon;
revoke all on function public.is_coordinator() from public, anon;
grant execute on function public.is_leader() to authenticated;
grant execute on function public.is_coordinator() to authenticated;

create or replace function public.enforce_coordinator_publish()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if new.stage = 'published'
     and (tg_op = 'INSERT' or old.stage is distinct from new.stage)
     and not public.is_coordinator() then
    raise exception 'Only the month coordinator can publish a month'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger months_coordinator_publish
before insert or update on public.months
for each row execute function public.enforce_coordinator_publish();

create or replace function public.log_change()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  changed_record jsonb;
begin
  if tg_op = 'DELETE' then
    changed_record := to_jsonb(old);
  else
    changed_record := to_jsonb(new);
  end if;

  insert into public.audit_log(actor_id, action, record)
  values (auth.uid(), tg_op, jsonb_build_object('table', tg_table_name, 'data', changed_record));

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.create_profile_for_user()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.profiles(id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), new.email);
  return new;
end;
$$;

create trigger auth_user_profile
after insert on auth.users
for each row execute function public.create_profile_for_user();

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles', 'ministries', 'positions', 'member_positions', 'months',
    'services', 'availability', 'practice_preferences', 'assignments'
  ] loop
    execute format(
      'create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.log_change()',
      table_name, table_name
    );
  end loop;
end;
$$;

alter table public.profiles enable row level security;
alter table public.ministries enable row level security;
alter table public.positions enable row level security;
alter table public.member_positions enable row level security;
alter table public.months enable row level security;
alter table public.services enable row level security;
alter table public.availability enable row level security;
alter table public.practice_preferences enable row level security;
alter table public.assignments enable row level security;
alter table public.audit_log enable row level security;

create policy profiles_read on public.profiles for select to authenticated
using (id = (select auth.uid()) or (select public.is_leader()));
create policy profiles_leader_write on public.profiles for all to authenticated
using ((select public.is_leader())) with check ((select public.is_leader()));

create policy ministries_read on public.ministries for select to authenticated using (true);
create policy ministries_leader_write on public.ministries for all to authenticated
using ((select public.is_leader())) with check ((select public.is_leader()));
create policy positions_read on public.positions for select to authenticated using (true);
create policy positions_leader_write on public.positions for all to authenticated
using ((select public.is_leader())) with check ((select public.is_leader()));

create policy member_positions_read on public.member_positions for select to authenticated
using (member_id = (select auth.uid()) or (select public.is_leader()));
create policy member_positions_leader_write on public.member_positions for all to authenticated
using ((select public.is_leader())) with check ((select public.is_leader()));

create policy months_read on public.months for select to authenticated
using (stage = 'published' or (select public.is_leader()));
create policy months_leader_write on public.months for all to authenticated
using ((select public.is_leader())) with check ((select public.is_leader()));

create policy services_read on public.services for select to authenticated
using (
  (select public.is_leader())
  or exists (
    select 1 from public.months
    where months.id = services.month_id and months.stage = 'published'
  )
);
create policy services_leader_write on public.services for all to authenticated
using ((select public.is_leader())) with check ((select public.is_leader()));

create policy availability_read on public.availability for select to authenticated
using (member_id = (select auth.uid()) or (select public.is_leader()));
create policy availability_insert_own on public.availability for insert to authenticated
with check (
  member_id = (select auth.uid())
  and entered_by = (select auth.uid())
  and exists (
    select 1 from public.services
    join public.months on months.id = services.month_id
    where services.id = availability.service_id and months.stage = 'collecting'
  )
);
create policy availability_update_own on public.availability for update to authenticated
using (
  member_id = (select auth.uid())
  and exists (
    select 1 from public.services
    join public.months on months.id = services.month_id
    where services.id = availability.service_id and months.stage = 'collecting'
  )
)
with check (
  member_id = (select auth.uid())
  and entered_by = (select auth.uid())
  and exists (
    select 1 from public.services
    join public.months on months.id = services.month_id
    where services.id = availability.service_id and months.stage = 'collecting'
  )
);
create policy availability_leader_write on public.availability for all to authenticated
using ((select public.is_leader())) with check ((select public.is_leader()));

create policy practice_preferences_read on public.practice_preferences for select to authenticated
using (member_id = (select auth.uid()) or (select public.is_leader()));
create policy practice_preferences_own_write on public.practice_preferences for all to authenticated
using (member_id = (select auth.uid()) or (select public.is_leader()))
with check (member_id = (select auth.uid()) or (select public.is_leader()));

create policy assignments_read on public.assignments for select to authenticated
using (
  (select public.is_leader())
  or (
    exists (
      select 1 from public.services
      join public.months on months.id = services.month_id
      where services.id = assignments.service_id and months.stage = 'published'
    )
  )
);
create policy assignments_leader_write on public.assignments for all to authenticated
using ((select public.is_leader())) with check ((select public.is_leader()));

create policy audit_log_leader_read on public.audit_log for select to authenticated
using ((select public.is_leader()));

create view public.member_availability
with (security_barrier = true)
as
select member_id, service_id, status, entered_by, created_at, updated_at
from public.availability
where member_id = (select auth.uid());

create view public.leader_availability
with (security_barrier = true)
as
select member_id, service_id, status, note, entered_by, created_at, updated_at
from public.availability
where (select public.is_leader());

create view public.published_schedule
with (security_barrier = true)
as
select assignments.id, assignments.service_id, services.month_id, services.date,
  services.ends_on, services.name as service_name, services.kind, services.session,
  assignments.position_id, positions.name as position_name, assignments.member_id,
  profiles.full_name as member_name, assignments.status, assignments.replaced_by
from public.assignments
join public.services on services.id = assignments.service_id
join public.months on months.id = services.month_id
join public.positions on positions.id = assignments.position_id
join public.profiles on profiles.id = assignments.member_id
where months.stage = 'published';

grant select on public.member_availability, public.leader_availability,
  public.published_schedule to authenticated;
grant select on public.profiles, public.ministries, public.positions, public.member_positions,
  public.months, public.services, public.practice_preferences, public.assignments to authenticated;
grant insert, update, delete on public.profiles, public.ministries, public.positions,
  public.member_positions, public.months, public.services, public.practice_preferences,
  public.assignments to authenticated;
grant insert, update, delete on public.availability to authenticated;
grant select on public.audit_log to authenticated;
revoke all on public.availability from authenticated;
grant insert, update, delete on public.availability to authenticated;

insert into public.ministries (name) values
  ('Band'), ('Singers'), ('Tech/Creatives')
on conflict (name) do nothing;

insert into public.positions (ministry_id, name)
select ministries.id, positions.name
from (values
  ('Band', 'Guitar 1'),
  ('Band', 'Guitar 2'),
  ('Band', 'Bass'),
  ('Band', 'Drums'),
  ('Band', 'Keys'),
  ('Singers', 'Lead'),
  ('Singers', 'Sub-lead'),
  ('Singers', 'Back-up'),
  ('Tech/Creatives', 'Tech'),
  ('Tech/Creatives', 'Tech & Live Sound'),
  ('Tech/Creatives', 'Live'),
  ('Tech/Creatives', 'Lights'),
  ('Tech/Creatives', 'Freeshow'),
  ('Tech/Creatives', 'Canva Presenter'),
  ('Tech/Creatives', 'Message (Canva)'),
  ('Tech/Creatives', 'Program Coordinator'),
  ('Tech/Creatives', 'Mixer'),
  ('Tech/Creatives', 'Photo & Video')
) as positions(ministry_name, name)
join public.ministries on ministries.name = positions.ministry_name
on conflict (ministry_id, name) do nothing;
