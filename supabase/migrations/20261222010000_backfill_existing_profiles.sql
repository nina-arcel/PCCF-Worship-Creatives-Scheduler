insert into public.profiles (id, full_name, email)
select
  users.id,
  coalesce(users.raw_user_meta_data ->> 'full_name', ''),
  users.email
from auth.users as users
where users.email is not null
on conflict (id) do nothing;
