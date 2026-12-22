-- A fund that still has transactions can no longer be deleted (#819).
--
-- investment_transactions.fund_id was ON DELETE SET NULL. Deleting a fund the
-- user still held cleared the fund off every purchase and sale: the holding
-- vanished from net worth without a warning, and adding the fund back under the
-- same code did not reconnect the rows.
--
-- The refusal lives in the foreign key rather than in the route, so a purchase
-- recorded while the delete is in flight is covered as well: the key's own row
-- lock serializes the two.
--
-- NO ACTION, not RESTRICT. Deleting an account cascades from auth.users to funds
-- and to investment_transactions in an order Postgres picks. RESTRICT is checked
-- as each fund goes and would refuse the account whenever funds went first;
-- NO ACTION is checked once the statement has finished, when both are gone.
--
-- Rows an earlier delete already left without a fund are untouched: a null
-- fund_id satisfies the key.
--
-- target_fund_id keeps ON DELETE SET NULL. It is a plan for where a deposit goes
-- at maturity, not a holding.

-- Found by column rather than by name: the key was first added by hand on the
-- live database (see 20260609000001), so its name there is not guaranteed.
do $$
declare
  v_name text;
begin
  for v_name in
    select c.conname
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.conrelid = 'public.investment_transactions'::regclass
       and c.confrelid = 'public.funds'::regclass
       and c.contype = 'f'
       and cardinality(c.conkey) = 1
       and a.attname = 'fund_id'
  loop
    execute format('alter table public.investment_transactions drop constraint %I', v_name);
  end loop;
end;
$$;

alter table public.investment_transactions
  add constraint investment_transactions_fund_id_fkey
  foreign key (fund_id) references public.funds(id) on delete no action;
