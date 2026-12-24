-- Remembers that the missed-deadline email was sent, so it goes out only once.
-- Safe to run more than once. Run before deploying the email notifications.
alter table public.months add column if not exists deadline_notice_sent_at timestamptz;
