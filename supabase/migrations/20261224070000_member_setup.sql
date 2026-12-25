-- Lets an invited member enter their full name and choose their positions once,
-- while setting up their account. After that, only leaders can change them.
-- They can never change their access role here.
-- Run before deploying the new invitation page. Safe to run more than once.
begin;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'setup_completed_at'
  ) then
    alter table public.profiles add column setup_completed_at timestamptz;
    -- People already using the app don't need to set up their account again.
    update public.profiles set setup_completed_at = now() where has_signed_in;
  end if;
end;
$$;

create or replace function public.finish_my_setup(new_name text, chosen_positions uuid[])
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  perform 1 from public.profiles
  where id = auth.uid() and setup_completed_at is null
  for update;
  if not found then
    raise exception 'Your account is already set up. Ask a leader to change your name or positions';
  end if;
  if char_length(btrim(coalesce(new_name, ''))) not between 1 and 120 then
    raise exception 'Full name is required and must be 120 characters or fewer';
  end if;

  delete from public.member_positions
  where member_id = auth.uid() and position_id <> all (coalesce(chosen_positions, '{}'));
  insert into public.member_positions (member_id, position_id)
  select distinct auth.uid(), chosen from unnest(chosen_positions) as chosen
  on conflict do nothing;

  update public.profiles
  set full_name = btrim(new_name), setup_completed_at = now()
  where id = auth.uid();
end;
$$;

revoke all on function public.finish_my_setup(text, uuid[]) from public, anon;
grant execute on function public.finish_my_setup(text, uuid[]) to authenticated;

-- An earlier draft of this script; it had no one-time limit.
drop function if exists public.set_my_name(text);

commit;
