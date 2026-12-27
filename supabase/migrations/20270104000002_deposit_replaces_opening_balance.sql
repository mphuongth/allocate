-- A month can be recorded as a deposit while its money already stands in the opening
-- balance (20270102000001). Taking the month out afterwards was a second step, on
-- another screen: until then, or if it was forgotten, the same money counted twice.
--
-- record_over_opening_balance writes the deposit and takes the month out in one
-- transaction. The month remembers the deposit that stands for it, and comes back when
-- that deposit is deleted. Runs as the caller: every rule on both tables applies.
--
-- Covered by supabase/tests/deposit_replaces_opening_balance.test.sql.

alter table public.recurring_opening_balances
  add column if not exists replaced_by_tx_id uuid references public.investment_transactions(transaction_id) on delete set null;
create index if not exists recurring_opening_balances_replaced_by_idx
  on public.recurring_opening_balances (replaced_by_tx_id) where replaced_by_tx_id is not null;
comment on column public.recurring_opening_balances.replaced_by_tx_id is
  'The deposit that records this month''s money. While it stands the month stays out (removed_at); deleting it puts the month back.';

-- Back in with the deposit still there, the money would count twice.
alter table public.recurring_opening_balances drop constraint if exists recurring_opening_balances_counted_once;
alter table public.recurring_opening_balances add constraint recurring_opening_balances_counted_once
  check (replaced_by_tx_id is null or removed_at is not null);

create or replace function public.protect_recurring_opening_balance()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon')
     and (to_jsonb(new) - 'removed_at' - 'replaced_by_tx_id') is distinct from (to_jsonb(old) - 'removed_at' - 'replaced_by_tx_id') then
    raise exception 'an opening balance can only be taken out or put back' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

drop trigger if exists recurring_opening_balances_replaced_by_ownership on public.recurring_opening_balances;
create trigger recurring_opening_balances_replaced_by_ownership
  before insert or update of replaced_by_tx_id, user_id on public.recurring_opening_balances
  for each row execute function public.enforce_user_scoped_fk_ownership('replaced_by_tx_id', 'investment_transactions', 'transaction_id');

create or replace function public.restore_opening_balance()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  update public.recurring_opening_balances
     set removed_at = null, replaced_by_tx_id = null
   where replaced_by_tx_id = old.transaction_id;
  return old;
end;
$$;
drop trigger if exists investment_transactions_restore_opening_balance on public.investment_transactions;
create trigger investment_transactions_restore_opening_balance
  before delete on public.investment_transactions
  for each row when (old.asset_type = 'bank' and old.transaction_type = 'investment')
  execute function public.restore_opening_balance();

-- p_deposit: a new row of investment_transactions. p_topup: the arguments of
-- record_recurring_book_topup, for a saving that pays into its linked book.
create or replace function public.record_over_opening_balance(p_balance_id uuid, p_deposit jsonb default null, p_topup jsonb default null)
returns public.investment_transactions
language plpgsql security invoker set search_path = '' as $$
declare
  v_balance public.recurring_opening_balances;
  v_row     public.investment_transactions;
  v_new     public.investment_transactions;
begin
  if (p_deposit is null) = (p_topup is null) then
    raise exception 'opening balance: one deposit is needed' using errcode = 'check_violation';
  end if;
  select * into v_balance from public.recurring_opening_balances
   where id = p_balance_id and user_id = auth.uid() and removed_at is null
   for update;
  if not found then
    raise exception 'opening balance: gone' using errcode = 'no_data_found';
  end if;

  if p_topup is not null then
    if v_balance.saving_id is distinct from (p_topup->>'saving_id')::uuid then
      raise exception 'opening balance: another saving' using errcode = 'check_violation';
    end if;
    v_new := public.record_recurring_book_topup(
      (p_topup->>'book_id')::uuid, (p_topup->>'amount_vnd')::bigint, (p_topup->>'interest_rate')::numeric,
      (p_topup->>'investment_date')::date, (p_topup->>'saving_id')::uuid, p_topup->>'ym', (p_topup->>'plan_id')::uuid);
  else
    v_row := jsonb_populate_record(null::public.investment_transactions, p_deposit);
    if v_row.asset_type is distinct from 'bank' or v_row.transaction_type is distinct from 'investment'
       or v_row.recurring_saving_id is distinct from v_balance.saving_id then
      raise exception 'opening balance: another saving' using errcode = 'check_violation';
    end if;
    insert into public.investment_transactions (
      transaction_id, user_id, goal_id, transaction_type, asset_type, investment_date, amount_vnd,
      interest_rate, notes, plan_id, plan_month, expiry_date, deposit_group_id, bank_code,
      top_up_lock_days, target_fund_id, recurring_saving_id
    ) values (
      coalesce(v_row.transaction_id, gen_random_uuid()), auth.uid(), v_row.goal_id, 'investment', 'bank', v_row.investment_date, v_row.amount_vnd,
      v_row.interest_rate, v_row.notes, v_row.plan_id, v_row.plan_month, v_row.expiry_date, v_row.deposit_group_id, v_row.bank_code,
      v_row.top_up_lock_days, v_row.target_fund_id, v_row.recurring_saving_id
    ) returning * into v_new;
  end if;

  -- Less than the month holds would make the rest disappear; another goal would move
  -- the money there unasked.
  if v_new.amount_vnd < v_balance.amount_vnd then
    raise exception 'opening balance: too small' using errcode = 'check_violation';
  end if;
  if v_new.goal_id is distinct from v_balance.goal_id then
    raise exception 'opening balance: another goal' using errcode = 'check_violation';
  end if;

  update public.recurring_opening_balances
     set removed_at = now(), replaced_by_tx_id = v_new.transaction_id
   where id = p_balance_id;
  return v_new;
end;
$$;
revoke all on function public.record_over_opening_balance(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.record_over_opening_balance(uuid, jsonb, jsonb) to authenticated;
