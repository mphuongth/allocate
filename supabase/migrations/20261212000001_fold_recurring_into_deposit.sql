-- Fold this month's recurring saving into a NEW deposit (follow-up to #342).
--
-- A recurring saving is a plan rule; once its month arrives the overview
-- synthesizes the contribution unless something says it already sits in a real
-- deposit. Two things say so today: a deposit of exactly the planned amount
-- (month + goal + amount match), and a fulfillment row — written by the maturity
-- combine renewal and by a top-up of the saving's linked book.
--
-- Neither covers a new deposit that holds the month's saving ON TOP of other
-- money (a deposit split out of a settled one, plus this month's 3.5M): its
-- amount is not the planned amount, and no fulfillment is written, so the month
-- was counted twice — inside the deposit and again as the synthesized row.
--
-- create_deposit_folding_recurring writes the deposit and the month's
-- fulfillment in one transaction, the fulfillment pointing at the deposit
-- (deposit_tx_id, on delete cascade) so that deleting the deposit gives the
-- month back instead of leaving it silently "recorded" by nothing.
--
-- The deposit carries no plan_id: the Plan's "contributed" would otherwise
-- count its whole amount as this month's saving. The fulfillment's source,
-- 'deposit-fold', is not deposit-backed (lib/planning), so contributed counts
-- the folded amount once, from the fulfillment.
--
-- Covered by supabase/tests/fold_recurring_into_deposit.test.sql.

alter table public.recurring_saving_fulfillments
  add column if not exists deposit_tx_id uuid
    references public.investment_transactions(transaction_id) on delete cascade;

create index if not exists recurring_saving_fulfillments_deposit_tx_id_idx
  on public.recurring_saving_fulfillments (deposit_tx_id)
  where deposit_tx_id is not null;

-- The same ownership rule every other cross-table reference has (#525).
drop trigger if exists recurring_saving_fulfillments_deposit_fk_ownership on public.recurring_saving_fulfillments;
create trigger recurring_saving_fulfillments_deposit_fk_ownership
  before insert or update of deposit_tx_id, user_id on public.recurring_saving_fulfillments
  for each row execute function public.enforce_user_scoped_fk_ownership('deposit_tx_id', 'investment_transactions', 'transaction_id');

create or replace function public.create_deposit_folding_recurring(
  p_saving_id uuid,
  p_ym text,
  p_fold_amount bigint,
  p_goal_id uuid,
  p_investment_date date,
  p_amount_vnd bigint,
  p_interest_rate numeric,
  p_expiry_date date,
  p_notes text,
  p_bank_code text,
  p_target_fund_id uuid,
  p_accumulating boolean,
  p_top_up_lock_days integer
)
returns public.investment_transactions
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_saving public.recurring_savings;
  v_id uuid := gen_random_uuid();
  v_deposit public.investment_transactions;
begin
  -- Locked so two folds of the same month cannot both pass the check below
  -- (the unique (saving, ym) key is the backstop).
  select * into v_saving
    from public.recurring_savings
   where saving_id = p_saving_id
   for update;
  if not found then
    raise exception 'fold recurring: recurring saving not found'
      using errcode = 'no_data_found';
  end if;

  if v_saving.goal_id is null or v_saving.goal_id is distinct from p_goal_id then
    raise exception 'fold recurring: the deposit must be in the saving''s own goal'
      using errcode = 'check_violation';
  end if;
  if p_amount_vnd is null or p_amount_vnd <= 0 then
    raise exception 'fold recurring: amount must be positive'
      using errcode = 'check_violation';
  end if;
  if p_fold_amount is null or p_fold_amount <= 0 or p_fold_amount > p_amount_vnd then
    raise exception 'fold recurring: the deposit cannot hold % of the saving', p_fold_amount
      using errcode = 'check_violation';
  end if;
  if p_investment_date is null or p_investment_date > public.business_today() then
    raise exception 'fold recurring: investment date cannot be in the future'
      using errcode = 'check_violation';
  end if;
  if p_ym is distinct from to_char(p_investment_date, 'YYYY-MM') then
    raise exception 'fold recurring: % is not the month of the deposit (%)', p_ym, p_investment_date
      using errcode = 'check_violation';
  end if;
  if exists (
    select 1 from public.recurring_saving_fulfillments
     where recurring_saving_id = p_saving_id and ym = p_ym
  ) then
    raise exception 'fold recurring: % is already recorded for this saving', p_ym
      using errcode = 'check_violation';
  end if;

  insert into public.investment_transactions (
    transaction_id, user_id, goal_id, asset_type, transaction_type,
    investment_date, amount_vnd, interest_rate, expiry_date, notes, bank_code,
    target_fund_id, plan_id, affects_progress, deposit_group_id, top_up_lock_days
  ) values (
    v_id, v_saving.user_id, p_goal_id, 'bank', 'investment',
    p_investment_date, p_amount_vnd, p_interest_rate, p_expiry_date, p_notes, p_bank_code,
    case when coalesce(p_accumulating, false) then null else p_target_fund_id end,
    null, true,
    case when coalesce(p_accumulating, false) then v_id end,
    case when coalesce(p_accumulating, false) then p_top_up_lock_days end
  )
  returning * into v_deposit;

  insert into public.recurring_saving_fulfillments (
    user_id, recurring_saving_id, ym, amount_vnd, source, deposit_tx_id
  ) values (
    v_saving.user_id, p_saving_id, p_ym, p_fold_amount, 'deposit-fold', v_id
  );

  return v_deposit;
end;
$$;

revoke all on function public.create_deposit_folding_recurring(uuid, text, bigint, uuid, date, bigint, numeric, date, text, text, uuid, boolean, integer) from public, anon;
grant execute on function public.create_deposit_folding_recurring(uuid, text, bigint, uuid, date, bigint, numeric, date, text, text, uuid, boolean, integer) to authenticated, service_role;
