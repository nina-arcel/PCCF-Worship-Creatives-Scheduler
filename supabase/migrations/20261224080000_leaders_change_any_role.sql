-- Lets leaders change anyone's access role, including their own. The last leader
-- who has signed in can't be made a member, or nobody could manage the app.
-- Requires 20261224010000_scheduling_workflows.sql. Safe to run more than once.
begin;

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
  -- Leaders are locked first and in order, so two leaders can't demote each
  -- other at the same moment and leave none.
  if member_access_role <> 'leader' then
    perform 1 from public.profiles where access_role = 'leader' order by id for update;
  end if;

  select * into current_profile
  from public.profiles
  where id = target_member_id
  for update;

  if not found then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;

  if current_profile.access_role = 'leader' and member_access_role <> 'leader'
     and not exists (
       select 1 from public.profiles
       where access_role = 'leader' and has_signed_in and id <> target_member_id
     ) then
    raise exception 'The app needs at least one leader. Make someone else a leader first';
  end if;

  if member_positions is null or jsonb_typeof(member_positions) <> 'array' then
    raise exception 'Member positions must be an array' using errcode = '22023';
  end if;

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

  -- Last, because a leader who gives up the role loses the right to do the rest.
  update public.profiles
  set full_name = member_full_name,
      access_role = member_access_role,
      group_label = member_group_label
  where id = target_member_id
  returning * into updated_profile;

  if not found then
    raise exception 'Leader access required' using errcode = '42501';
  end if;
  return updated_profile;
end;
$$;

commit;
