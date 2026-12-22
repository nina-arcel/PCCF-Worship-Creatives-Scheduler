-- Run in the Supabase SQL Editor as an administrator.
-- Replace the UUID (from Authentication > Users) and role placeholder.
-- Valid roles are 'member' and 'leader'. A coordinator must remain a leader.
update public.profiles
set access_role = 'REPLACE_WITH_MEMBER_OR_LEADER'::public.access_role
where id = 'REPLACE_WITH_USER_UUID'::uuid
returning id, access_role;
