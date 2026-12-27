-- A recorded sale and the purchases its money paid for, corrected together.
--
-- record_transfer and move_deposit_to_funds write the two halves of a move as one.
-- Correcting them was two separate updates: a sale put right from 9,850,000 to
-- 10,000,000 left the deposit it paid for at 9,850,000, and nothing said where the
-- 150,000 went. This writes every row the edit touches, or none.
--
-- What the figures must be is worked out in lib/saleEdit and checked by the route;
-- what a holding can bear is still checked by the table's own triggers. Here: the
-- rows are the caller's (security invoker, RLS), and each purchase named is the one
-- its withdrawal paid for.
--
-- p_legs: [{ "withdrawal": {transaction_id, amount_vnd, principal_withdrawn, ...},
--            "purchase": null | {transaction_id, amount_vnd, ...} }, ...]
-- A key left out keeps its column.
create or replace function public.edit_sale(p_legs jsonb)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_leg jsonb;
  v_old public.investment_transactions;
  v_new public.investment_transactions;
begin
  if jsonb_typeof(p_legs) is distinct from 'array' or jsonb_array_length(p_legs) = 0 then
    raise exception 'edit sale: name at least one withdrawal' using errcode = 'check_violation';
  end if;

  -- The slices of one settled deposit add up to what it held. The ones that shrink
  -- go first, or a slice that grows would briefly take more than is left.
  for v_leg in
    select l.value
      from jsonb_array_elements(p_legs) l
      left join public.investment_transactions t
        on t.transaction_id = (l.value -> 'withdrawal' ->> 'transaction_id')::uuid
     order by coalesce((l.value -> 'withdrawal' ->> 'principal_withdrawn')::numeric, t.principal_withdrawn) - t.principal_withdrawn,
              t.transaction_id
  loop
    select * into v_old
      from public.investment_transactions
     where transaction_id = (v_leg -> 'withdrawal' ->> 'transaction_id')::uuid
       and transaction_type = 'withdrawal'
       and not held_for_merge
       and consumed_by_inv_id is null
       for update;
    if not found then
      raise exception 'edit sale: the withdrawal was not found' using errcode = 'no_data_found';
    end if;
    if v_old.moved_to_fund_tx_id is distinct from (v_leg -> 'purchase' ->> 'transaction_id')::uuid then
      raise exception 'edit sale: the move changed since it was opened' using errcode = 'serialization_failure';
    end if;

    v_new := jsonb_populate_record(v_old, v_leg -> 'withdrawal');
    update public.investment_transactions set
      amount_vnd = v_new.amount_vnd, unit_price = v_new.unit_price, fee_vnd = v_new.fee_vnd, tax_vnd = v_new.tax_vnd,
      investment_date = v_new.investment_date, notes = v_new.notes, affects_progress = v_new.affects_progress,
      units_estimated = v_new.units_estimated, updated_at = now()
     where transaction_id = v_old.transaction_id;
    -- Apart, because writing them measures the sale against its holding again, and a
    -- fund bought again since has another average cost: a sale whose quantity stays
    -- must keep the cost it took.
    if (v_new.principal_withdrawn, v_new.units_withdrawn) is distinct from (v_old.principal_withdrawn, v_old.units_withdrawn) then
      update public.investment_transactions set
        principal_withdrawn = v_new.principal_withdrawn, units_withdrawn = v_new.units_withdrawn
       where transaction_id = v_old.transaction_id;
    end if;

    if v_old.moved_to_fund_tx_id is not null and (v_leg -> 'purchase') ? 'amount_vnd' then
      select * into v_old from public.investment_transactions
       where transaction_id = v_old.moved_to_fund_tx_id for update;
      if not found then
        raise exception 'edit sale: the purchase was not found' using errcode = 'no_data_found';
      end if;
      v_new := jsonb_populate_record(v_old, v_leg -> 'purchase');
      update public.investment_transactions set
        amount_vnd = v_new.amount_vnd, units = v_new.units, unit_price = v_new.unit_price,
        investment_date = v_new.investment_date, plan_month = v_new.plan_month,
        units_estimated = v_new.units_estimated, updated_at = now()
       where transaction_id = v_old.transaction_id;
    end if;
  end loop;
end;
$$;

revoke all on function public.edit_sale(jsonb) from public, anon;
grant execute on function public.edit_sale(jsonb) to authenticated;
