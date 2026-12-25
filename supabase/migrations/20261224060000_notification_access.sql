-- Lets the server's service role read what notification emails need, and record
-- that a missed-deadline email was sent. Some Supabase projects don't grant this
-- automatically. Members and visitors get no new access. Safe to run more than once.
begin;

grant usage on schema public to service_role;
grant select on public.profiles, public.positions, public.months, public.services,
  public.availability, public.assignments to service_role;
grant update (deadline_notice_sent_at) on public.months to service_role;

commit;
