-- Lets leaders delete a member. Their account, email, positions and upcoming
-- answers are removed. Upcoming published roles become "needs replacement", and
-- past schedules keep the person's name only: a profile without an email is a
-- deleted member. Requires 20261224080000_leaders_change_any_role.sql.
-- Safe to run more than once.
begin;

alter table public.profiles alter column email drop not null;
-- The trigger below takes over from this link, which would erase past schedules.
alter table public.profiles drop constraint if exists profiles_id_fkey;

-- Also runs when someone is deleted from the Supabase dashboard.
create or replace function public.remove_deleted_user()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'Asia/Manila')::date;
begin
  update public.assignments set status = 'needs_replacement'
  from public.services, public.months
  where assignments.member_id = old.id and assignments.status in ('assigned', 'confirmed')
    and services.id = assignments.service_id and services.date >= today
    and months.id = services.month_id and months.stage = 'published';

  delete from public.assignments
  using public.services, public.months
  where assignments.member_id = old.id and assignments.status <> 'replaced'
    and services.id = assignments.service_id and services.date >= today
    and months.id = services.month_id and months.stage in ('collecting', 'scheduling');

  delete from public.slot_requests
  where member_id = old.id and status in ('pending', 'accepted');
  delete from public.member_positions where member_id = old.id;
  delete from public.availability
  using public.services
  where availability.member_id = old.id
    and services.id = availability.service_id and services.date >= today;
  delete from public.practice_preferences
  where member_id = old.id and week_start >= today;
  delete from public.event_practice_availability
  where member_id = old.id and event_group in (
    select event_group from public.services where date >= today and event_group is not null
  );

  begin
    delete from public.profiles where id = old.id;
  exception when foreign_key_violation then
    -- Still named in a schedule, or entered someone else's answers.
    update public.profiles
    set email = null, access_role = 'member', group_label = null, has_signed_in = false
    where id = old.id;
  end;
  return old;
end;
$$;
revoke all on function public.remove_deleted_user() from public, anon, authenticated;

drop trigger if exists auth_user_removed on auth.users;
create trigger auth_user_removed
after delete on auth.users
for each row execute function public.remove_deleted_user();

-- Returns the upcoming published services that now need a replacement.
create or replace function public.delete_member(target_member_id uuid)
returns uuid[]
language plpgsql security definer
set search_path = public
as $$
declare
  affected uuid[];
begin
  -- Locked in order, so two leaders can't delete each other at the same moment.
  perform 1 from public.profiles
  where access_role = 'leader' or id = target_member_id
  order by id for update;
  if not public.is_leader() then
    raise exception 'Leader access required' using errcode = '42501';
  end if;
  if target_member_id = auth.uid() then
    raise exception 'You can''t delete your own account. Ask another leader to do it';
  end if;

  select coalesce(array_agg(distinct services.id), '{}') into affected
  from public.assignments
  join public.services on services.id = assignments.service_id
  join public.months on months.id = services.month_id
  where assignments.member_id = target_member_id
    and assignments.status in ('assigned', 'confirmed')
    and months.stage = 'published'
    and services.date >= (now() at time zone 'Asia/Manila')::date;

  delete from auth.users where id = target_member_id;
  if not found then
    raise exception 'This member was already deleted';
  end if;
  return affected;
end;
$$;
revoke all on function public.delete_member(uuid) from public, anon;
grant execute on function public.delete_member(uuid) to authenticated;

commit;
