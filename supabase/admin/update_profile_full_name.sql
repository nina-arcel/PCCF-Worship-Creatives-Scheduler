-- Run in the Supabase SQL Editor as an administrator.
-- Replace both placeholders; get the UUID from Supabase Authentication > Users.
-- Double any apostrophes in the full name.
update public.profiles
set full_name = 'REPLACE_WITH_FULL_NAME'
where id = 'REPLACE_WITH_USER_UUID'::uuid
returning id, full_name;
