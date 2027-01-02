-- A settlement taken off a month's income can turn out to be in it already, and the
-- other way round. Going back used the income that holds the tax as the one to take it
-- from, so the same tax was taken twice. What the income was before is now kept with the
-- settlement: lib/taxSettlements (incomeBefore) uses it only while the month's income is
-- still the one that was confirmed then, and the user confirms it in any case.

alter table public.tax_settlements add column if not exists income_before_vnd bigint check (income_before_vnd >= 0);
comment on column public.tax_settlements.income_before_vnd is
  'monthly_plans.salary_vnd it was last taken off, kept while the income holds it (income_status included). Null: never was, or another month since.';

-- Runs before the plan is written, in both functions below: the salary read is the old one.
create or replace function public.keep_income_before()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if new.income_status <> 'included' or (new.pay_year, new.pay_month) is distinct from (old.pay_year, old.pay_month) then
    new.income_before_vnd := null;
  elsif old.income_status = 'adjusted' then
    select salary_vnd into new.income_before_vnd from public.monthly_plans where user_id = new.user_id and year = new.pay_year and month = new.pay_month;
  end if;
  return new;
end;
$function$;
create trigger tax_settlements_income_before before update on public.tax_settlements
  for each row execute function public.keep_income_before();

comment on function public.edit_settlement_with_income(uuid, jsonb, bigint) is
  'Saves a settlement together with what its month comes to after the save, every settlement counted: the salary is worked back from it, whether this one is taken off or held already.';

-- As in 20270107000001, with the settlements written first.
create or replace function public.set_plan_income(p_plan_id uuid, p_salary_vnd bigint, p_statuses jsonb)
 returns public.monthly_plans language plpgsql set search_path to ''
as $function$
declare
  v_plan public.monthly_plans;
begin
  select * into v_plan from public.monthly_plans where id = p_plan_id and user_id = auth.uid() for update;
  if not found then raise exception 'tax_income: plan not found' using errcode = 'no_data_found'; end if;
  if exists (select 1 from jsonb_each_text(p_statuses) s where s.value not in ('adjusted', 'included')) then
    raise exception 'tax_income: unknown answer' using errcode = 'check_violation';
  end if;
  update public.tax_settlements t set income_status = s.value, updated_at = now()
    from jsonb_each_text(p_statuses) s
   where t.settlement_id = s.key::uuid and t.user_id = v_plan.user_id and t.pay_year = v_plan.year and t.pay_month = v_plan.month
     and t.income_status is distinct from s.value;
  update public.monthly_plans set salary_vnd = p_salary_vnd, updated_at = now() where id = p_plan_id and user_id = auth.uid() returning * into v_plan;
  return v_plan;
end;
$function$;
