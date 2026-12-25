-- Lets everyone change their own name and choose a profile icon. They can't
-- change anything else here, such as their access role or positions.
-- Requires 20261224070000_member_setup.sql. Safe to run more than once.
begin;

-- The app draws the icons, so only the name of one is kept. Null shows initials.
alter table public.profiles add column if not exists avatar_icon text;
alter table public.profiles drop constraint if exists avatar_icon_is_a_name;
alter table public.profiles add constraint avatar_icon_is_a_name
  check (avatar_icon ~ '^[a-z-]{1,30}$');

create or replace function public.update_my_profile(new_name text, new_icon text)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if char_length(btrim(coalesce(new_name, ''))) not between 1 and 120 then
    raise exception 'Full name is required and must be 120 characters or fewer';
  end if;
  update public.profiles
  set full_name = btrim(new_name), avatar_icon = new_icon
  where id = auth.uid();
  if not found then
    raise exception 'Your account could not be found';
  end if;
end;
$$;

revoke all on function public.update_my_profile(text, text) from public, anon;
grant execute on function public.update_my_profile(text, text) to authenticated;

commit;
