-- Run in the Supabase SQL Editor as an administrator.
-- Replace the UUID (from Authentication > Users) and group label placeholder.
-- Valid labels are 'youth_band'
-- and 'jam'. To clear the label, set group_label = null.
update public.profiles
set group_label = 'REPLACE_WITH_GROUP_LABEL'::public.group_label
where id = 'REPLACE_WITH_USER_UUID'::uuid
returning id, group_label;
