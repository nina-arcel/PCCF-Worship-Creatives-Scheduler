-- Removes the Trainee and Mentor labels from every member's positions, and the
-- assignment rule that relied on them. Members keep all their positions.
-- Requires 20261224010000_scheduling_workflows.sql. Safe to run more than once.
-- The level column stays, always at its default, because the function that
-- saves member details still writes it.
begin;

update public.member_positions set level = 'regular' where level <> 'regular';
delete from public.assignment_rules where key = 'trainee_alone';

commit;
