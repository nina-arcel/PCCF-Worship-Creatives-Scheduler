-- Names Wednesday services "Prayer Meeting". Run after
-- 20261224010000_scheduling_workflows.sql.
begin;

create or replace function public.open_month(
  target_year integer, target_month integer, deadline timestamptz
)
returns public.months
language plpgsql security invoker
set search_path = public
as $$
declare
  new_month public.months;
  first_day date := make_date(target_year, target_month, 1);
begin
  if not public.is_leader() then
    raise exception 'Leader access required' using errcode = '42501';
  end if;
  if exists (select 1 from public.months where year = target_year and month = target_month) then
    raise exception 'That month is already open';
  end if;

  insert into public.months (year, month, availability_deadline)
  values (target_year, target_month, deadline)
  returning * into new_month;

  insert into public.services (month_id, date, name)
  select new_month.id, days.day::date,
    case extract(dow from days.day) when 3 then 'Prayer Meeting' else 'Worship Service' end
  from generate_series(first_day, first_day + interval '1 month' - interval '1 day', interval '1 day') as days(day)
  where extract(dow from days.day) in (0, 3);

  return new_month;
end;
$$;

-- Wednesdays already created. Names a leader has customised are left alone.
update public.services
set name = 'Prayer Meeting'
where kind = 'service' and name = 'Worship Service' and extract(dow from date) = 3;

commit;
