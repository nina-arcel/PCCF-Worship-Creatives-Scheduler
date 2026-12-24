alter table public.profiles
  add column has_signed_in boolean not null default false;

update public.profiles
set has_signed_in = exists (
  select 1
  from auth.users
  where auth.users.id = profiles.id
    and auth.users.last_sign_in_at is not null
);

create or replace function public.mark_profile_signed_in()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.last_sign_in_at is not null
     and old.last_sign_in_at is distinct from new.last_sign_in_at then
    update public.profiles
    set has_signed_in = true
    where id = new.id and not has_signed_in;
  end if;
  return new;
end;
$$;

create trigger auth_user_mark_profile_signed_in
after update of last_sign_in_at on auth.users
for each row execute function public.mark_profile_signed_in();

revoke all on function public.mark_profile_signed_in() from public, anon, authenticated;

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

  if current_profile.is_coordinator and member_access_role <> 'leader' then
    raise exception 'The coordinator must remain a leader' using errcode = '42501';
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

  update public.member_positions as existing
  set level = requested.level
  from jsonb_to_recordset(member_positions) as requested(
    position_id uuid,
    level public.position_level
  )
  where existing.member_id = target_member_id
    and existing.position_id = requested.position_id
    and existing.level is distinct from requested.level;

  insert into public.member_positions(member_id, position_id, level)
  select target_member_id, requested.position_id, requested.level
  from jsonb_to_recordset(member_positions) as requested(
    position_id uuid,
    level public.position_level
  )
  where not exists (
    select 1 from public.member_positions as existing
    where existing.member_id = target_member_id
      and existing.position_id = requested.position_id
  );

  return updated_profile;
end;
$$;

revoke all on function public.update_member_details(
  uuid, text, public.access_role, public.group_label, jsonb
) from public, anon;
grant execute on function public.update_member_details(
  uuid, text, public.access_role, public.group_label, jsonb
) to authenticated;
