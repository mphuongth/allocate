-- A month's income was checked where a settlement arrives, never where it leaves. A
-- refund deleted or moved away could leave behind more tax than that month's salary, and
-- the month read as an income below zero.
--
-- Only an adjusted refund can do that: taking a deduction away leaves more. Deferred like
-- the other check, so a refund and the tax it covers can go in one save, and a plan
-- deleted with its settlements is judged once all of it is done.

create or replace function public.check_settlement_left()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  perform public.check_month_income(old.user_id, old.pay_year, old.pay_month);
  return null;
end;
$function$;

create constraint trigger tax_settlements_left_moved after update on public.tax_settlements
  deferrable initially deferred for each row
  when (old.kind = 'refund' and old.income_status = 'adjusted' and (new.pay_year, new.pay_month) is distinct from (old.pay_year, old.pay_month))
  execute function public.check_settlement_left();
create constraint trigger tax_settlements_left_deleted after delete on public.tax_settlements
  deferrable initially deferred for each row
  when (old.kind = 'refund' and old.income_status = 'adjusted')
  execute function public.check_settlement_left();
