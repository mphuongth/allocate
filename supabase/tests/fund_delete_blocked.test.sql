-- A fund that still has transactions cannot be deleted (#819).
--
-- investment_transactions.fund_id used to be ON DELETE SET NULL, so deleting a
-- fund silently emptied the fund off every purchase: the holding left net worth
-- and re-adding the fund did not bring it back.
--
-- Run: npm run test:db

\set ON_ERROR_STOP on

begin;

do $$
declare
  v_user  uuid;
  v_held  uuid;
  v_empty uuid;
  v_buy   uuid;
begin
  insert into auth.users (id, email) values (gen_random_uuid(), 'fund-delete@test.invalid') returning id into v_user;
  insert into public.funds (user_id, name, code, fund_type, nav)
  values (v_user, 'Held Fund', 'FDHELD', 'equity', 20000) returning id into v_held;
  insert into public.funds (user_id, name, code, fund_type, nav)
  values (v_user, 'Empty Fund', 'FDEMPTY', 'equity', 20000) returning id into v_empty;
  insert into public.investment_transactions
    (user_id, fund_id, asset_type, transaction_type, investment_date, amount_vnd, units, unit_price)
  values (v_user, v_held, 'fund', 'investment', '2026-01-01', 2000000, 100, 20000)
  returning transaction_id into v_buy;

  begin
    delete from public.funds where id = v_held;
    raise exception 'a fund with transactions must not be deletable';
  exception when foreign_key_violation then null;
  end;

  if (select fund_id from public.investment_transactions where transaction_id = v_buy) is distinct from v_held then
    raise exception 'the refused delete must leave the purchase on its fund';
  end if;

  delete from public.funds where id = v_empty;
  if exists (select 1 from public.funds where id = v_empty) then
    raise exception 'a fund with no transactions must stay deletable';
  end if;

  -- The block must not reach the account cascade, which removes the funds and
  -- their transactions in an order Postgres picks.
  delete from auth.users where id = v_user;
  if exists (select 1 from public.funds where user_id = v_user)
     or exists (select 1 from public.investment_transactions where user_id = v_user) then
    raise exception 'deleting the account must remove its funds and transactions';
  end if;

  raise notice 'fund delete blocked while it has transactions: ok';
end;
$$;

rollback;
