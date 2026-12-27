-- What a trade cost, what kind of gold it was, and where the money went.
--
-- A recorded trade kept one sum of money. The fee and tax a confirmation slip
-- lists had nowhere to go, so a sale could not be read back against it. A sale's
-- own price goes in unit_price, which withdrawals left empty until now.
--
-- fee_vnd   on a purchase: already inside amount_vnd (what was paid in all).
--           on a sale: already taken off amount_vnd (what arrived).
-- tax_vnd   on a sale: already taken off amount_vnd.
-- gold_kind bar / ring / other. The brand stays in notes; one says nothing about
--           the other, so rows recorded before this keep it empty.
alter table public.investment_transactions
  add column if not exists fee_vnd   bigint,
  add column if not exists tax_vnd   bigint,
  add column if not exists gold_kind text;

alter table public.investment_transactions
  drop constraint if exists investment_transactions_trade_costs,
  add constraint investment_transactions_trade_costs check (
    coalesce(fee_vnd, 0) >= 0
    and (tax_vnd is null or (tax_vnd >= 0 and transaction_type = 'withdrawal'))
  ),
  drop constraint if exists investment_transactions_gold_kind,
  add constraint investment_transactions_gold_kind check (
    gold_kind is null or (asset_type = 'gold' and gold_kind in ('bar', 'ring', 'other'))
  );

comment on column public.investment_transactions.fee_vnd is 'Fee on the confirmation: inside amount_vnd on a purchase, already taken off it on a sale.';
comment on column public.investment_transactions.tax_vnd is 'Tax withheld from a sale, already taken off amount_vnd.';
comment on column public.investment_transactions.gold_kind is 'bar, ring or other. Not derived from the brand (notes).';

create or replace view public.active_investment_transactions
  with (security_invoker = true) as
  select * from public.investment_transactions
  where renewed_from_transaction_id is null;

-- A sale can wait for its matched NAV like a purchase does.
alter table public.investment_transactions
  drop constraint if exists investment_transactions_units_estimated_shape,
  add constraint investment_transactions_units_estimated_shape check (
    not units_estimated
    or (asset_type = 'fund' and (
      (transaction_type = 'investment' and units is not null)
      or (transaction_type = 'withdrawal' and units_withdrawn is not null)
    ))
  );
comment on column public.investment_transactions.units_estimated is 'On a fund trade: priced at the NAV known when it was recorded, not the NAV the order filled at. Cleared when the user corrects it.';

-- The link from a withdrawal to the purchase its money paid for was a matured
-- deposit's only. Any sale or withdrawal can pay for another tracked asset.
alter table public.investment_transactions
  drop constraint if exists investment_transactions_moved_to_fund_shape,
  add constraint investment_transactions_moved_to_fund_shape check (
    moved_to_fund_tx_id is null
    or (transaction_type = 'withdrawal' and not held_for_merge
        and moved_to_fund_tx_id is distinct from transaction_id)
  );
comment on column public.investment_transactions.moved_to_fund_tx_id is 'On a withdrawal: the purchase of another tracked asset its money paid for (move_deposit_to_fund, record_transfer). Deleting the purchase takes the withdrawal with it.';

-- A sale and the purchase it paid for, both or neither. The rows are written as
-- the caller, so every rule and policy on the table applies to each of them.
create or replace function public.record_transfer(p_withdrawal jsonb, p_purchase jsonb)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_user     uuid := auth.uid();
  v_out      public.investment_transactions;
  v_in       public.investment_transactions;
  v_purchase uuid;
  v_wd       uuid;
begin
  if v_user is null then
    raise exception 'transfer: not signed in' using errcode = 'insufficient_privilege';
  end if;
  v_out := jsonb_populate_record(null::public.investment_transactions, p_withdrawal);
  v_in  := jsonb_populate_record(null::public.investment_transactions, p_purchase);

  if v_in.amount_vnd is null or v_in.amount_vnd <= 0 or v_in.amount_vnd > v_out.amount_vnd then
    raise exception 'transfer: the purchase must cost no more than the money received'
      using errcode = 'check_violation';
  end if;
  if v_in.asset_type in ('fund', 'gold') and coalesce(v_in.units, 0) <= 0 then
    raise exception 'transfer: the purchase needs its quantity' using errcode = 'check_violation';
  end if;

  insert into public.investment_transactions (
    user_id, goal_id, asset_type, transaction_type, fund_id, investment_date,
    amount_vnd, units, unit_price, units_estimated, fee_vnd, gold_kind,
    interest_rate, expiry_date, bank_code, notes
  ) values (
    v_user, v_in.goal_id, v_in.asset_type, 'investment', v_in.fund_id, v_out.investment_date,
    v_in.amount_vnd, v_in.units, v_in.unit_price, coalesce(v_in.units_estimated, false), v_in.fee_vnd, v_in.gold_kind,
    v_in.interest_rate, v_in.expiry_date, v_in.bank_code, v_in.notes
  )
  returning transaction_id into v_purchase;

  perform set_config('app.deposit_move_write', '1', true);
  insert into public.investment_transactions (
    user_id, goal_id, asset_type, transaction_type, fund_id, parent_transaction_id, investment_date,
    amount_vnd, unit_price, principal_withdrawn, units_withdrawn, units_estimated,
    fee_vnd, tax_vnd, notes, affects_progress, moved_to_fund_tx_id
  ) values (
    v_user, v_out.goal_id, v_out.asset_type, 'withdrawal', v_out.fund_id, v_out.parent_transaction_id, v_out.investment_date,
    v_out.amount_vnd, v_out.unit_price, v_out.principal_withdrawn, v_out.units_withdrawn, coalesce(v_out.units_estimated, false),
    v_out.fee_vnd, v_out.tax_vnd, v_out.notes, true, v_purchase
  )
  returning transaction_id into v_wd;
  perform set_config('app.deposit_move_write', '', true);

  return jsonb_build_object('transaction_id', v_wd, 'purchase_id', v_purchase);
end;
$$;

revoke all on function public.record_transfer(jsonb, jsonb) from public, anon;
grant execute on function public.record_transfer(jsonb, jsonb) to authenticated;
