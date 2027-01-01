-- A settlement can say which bonus its tax is of, so that what each bonus came to after
-- tax can be worked out: received, less what was taken, plus what came back. That
-- figure is never stored: lib/taxSettlements shows it, and it is checked here. The bonus
-- balance and the month's income go on as before.

alter table public.bonuses add column if not exists tax_done boolean not null default false;
comment on column public.bonuses.tax_done is 'The user says nothing more will be taken or refunded for it. No figure follows from it.';
comment on column public.bonuses.tax_at_receipt is 'What was answered before tax_done took its place. No longer shown.';
update public.bonuses set tax_done = true where tax_at_receipt = 'withheld';

-- Both columns in the key: a settlement can only be filed under a bonus of its own user.
alter table public.bonuses add constraint bonuses_id_user_key unique (bonus_id, user_id);
alter table public.tax_settlements
  add column if not exists bonus_id uuid,
  add constraint tax_settlements_bonus_fkey foreign key (bonus_id, user_id) references public.bonuses (bonus_id, user_id) on delete set null (bonus_id);
create index if not exists tax_settlements_bonus_idx on public.tax_settlements (bonus_id) where bonus_id is not null;
comment on table public.tax_settlements is
  'Income tax settled for a year, taken from or paid with a salary. It can come from any income, so it is part of a bonus only when the user says so.';
comment on column public.tax_settlements.bonus_id is
  'The bonus it is the tax of. Its amount then counts in that bonus''s year, whenever it was paid. Null: in none.';

-- What a bonus came to after the tax paid so far. Null when there is no such bonus.
create or replace function public.bonus_net(p_bonus uuid)
 returns bigint language sql stable set search_path to ''
as $function$
  select b.amount_vnd + coalesce((select sum(case s.kind when 'refund' then s.amount_vnd else -s.amount_vnd end) from public.tax_settlements s
    where s.bonus_id = b.bonus_id and (s.pay_year is null or make_date(s.pay_year, s.pay_month, 1) <= (now() at time zone 'Asia/Ho_Chi_Minh')::date)), 0)::bigint
    from public.bonuses b where b.bonus_id = p_bonus
$function$;
revoke all on function public.bonus_net(uuid) from public, anon, authenticated;

-- Never below zero: not today, and not in a month ahead, since nothing is saved when
-- that month begins and the figure would go below on its own.
create or replace function public.assert_bonus_net(p_bonus uuid)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare
  v_user uuid;
  v_low  bigint;
begin
  select user_id, public.bonus_net(p_bonus) into v_user, v_low from public.bonuses where bonus_id = p_bonus;
  if v_user is null then return; end if;
  -- Two saves at once would each miss the other's row.
  perform pg_advisory_xact_lock(hashtextextended('bonus:' || v_user::text, 0));
  select public.bonus_net(p_bonus) + least(0, min(m.so_far)) into v_low from (
    select sum(sum(case kind when 'refund' then amount_vnd else -amount_vnd end)) over (order by pay_year, pay_month) as so_far
      from public.tax_settlements
     where bonus_id = p_bonus and make_date(pay_year, pay_month, 1) > (now() at time zone 'Asia/Ho_Chi_Minh')::date
     group by pay_year, pay_month) m;
  if v_low < 0 then
    raise exception 'bonus_net: % below zero', -v_low using errcode = 'check_violation';
  end if;
end;
$function$;
revoke all on function public.assert_bonus_net(uuid) from public, anon, authenticated;

create or replace function public.check_bonus_net()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if tg_op <> 'INSERT' then perform public.assert_bonus_net(old.bonus_id); end if;
  if tg_op <> 'DELETE' and (tg_op = 'INSERT' or new.bonus_id is distinct from old.bonus_id) then perform public.assert_bonus_net(new.bonus_id); end if;
  return null;
end;
$function$;
create constraint trigger tax_settlements_bonus_net after insert or delete or update of bonus_id, kind, amount_vnd, pay_year, pay_month on public.tax_settlements
  deferrable initially deferred for each row execute function public.check_bonus_net();
create constraint trigger bonuses_net after update of amount_vnd on public.bonuses
  deferrable initially deferred for each row when (new.amount_vnd < old.amount_vnd) execute function public.check_bonus_net();

-- ── a year's total is what came in after tax ─────────────────────────────────

-- Compared only when the total or a bonus in it is changed. Tax comes years later, and
-- writing down what really happened is never stopped by a remembered sum.
create or replace function public.check_bonus_year_total()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare
  v_user uuid := coalesce(new.user_id, old.user_id);
begin
  if exists (select 1 from public.bonuses b join public.bonus_year_totals t on t.user_id = b.user_id and t.bonus_year = b.bonus_year
              where b.user_id = v_user and b.in_year_total and b.bonus_year = new.bonus_year
              group by t.bonus_year, t.amount_vnd having sum(public.bonus_net(b.bonus_id)) > t.amount_vnd) then
    raise exception 'bonus_year_total: smaller than the bonuses in it' using errcode = 'check_violation';
  end if;
  return null;
end;
$function$;
drop trigger bonuses_year_total on public.bonuses;
create constraint trigger bonuses_year_total after insert on public.bonuses
  deferrable initially deferred for each row when (new.in_year_total) execute function public.check_bonus_year_total();
-- The form sends every field, so an edit counts as one only when a figure is another.
create constraint trigger bonuses_year_total_edit after update on public.bonuses
  deferrable initially deferred for each row
  when (new.in_year_total and (new.amount_vnd, new.bonus_year, new.in_year_total) is distinct from (old.amount_vnd, old.bonus_year, old.in_year_total))
  execute function public.check_bonus_year_total();
drop trigger bonus_year_totals_hold on public.bonus_year_totals;
create constraint trigger bonus_year_totals_hold after update on public.bonus_year_totals
  deferrable initially deferred for each row when (new.amount_vnd is distinct from old.amount_vnd) execute function public.check_bonus_year_total();

-- ── the edit that also states the month's income ─────────────────────────────

create or replace function public.edit_settlement_with_income(p_id uuid, p_row jsonb, p_income_vnd bigint)
 returns uuid language plpgsql set search_path to ''
as $function$
declare
  v_new    public.tax_settlements;
  v_others bigint;
begin
  select * into v_new from public.tax_settlements where settlement_id = p_id and user_id = auth.uid() for update;
  if not found then return null; end if;
  v_new := jsonb_populate_record(v_new, p_row);
  update public.tax_settlements set tax_year = v_new.tax_year, kind = v_new.kind, amount_vnd = v_new.amount_vnd, pay_year = v_new.pay_year,
    pay_month = v_new.pay_month, income_status = v_new.income_status, note = v_new.note, bonus_id = v_new.bonus_id, updated_at = now() where settlement_id = p_id and user_id = auth.uid();
  select coalesce(sum(case kind when 'refund' then amount_vnd else -amount_vnd end), 0) into v_others from public.tax_settlements
   where user_id = auth.uid() and pay_year = v_new.pay_year and pay_month = v_new.pay_month and income_status = 'adjusted';
  if p_income_vnd - v_others <= 0 then raise exception 'tax_income_negative: no income left' using errcode = 'check_violation'; end if;
  update public.monthly_plans set salary_vnd = p_income_vnd - v_others, updated_at = now()
   where user_id = auth.uid() and year = v_new.pay_year and month = v_new.pay_month;
  if not found then raise exception 'tax_income: the month has no plan' using errcode = 'check_violation'; end if;
  return p_id;
end;
$function$;
