-- Fee, tax and gold kind on a trade, and a sale that pays for another tracked
-- asset (20261231000001). Run as the user (role authenticated) in a rolled-back
-- transaction. Run via `npm run test:db`.

begin;

do $$
declare
  v_user  uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_today date := public.business_today();
  v_goal  uuid;
  v_goal2 uuid;
  v_a     uuid;
  v_b     uuid;
  v_ofund uuid;
  v_gold  uuid;
  v_res   jsonb;
  v_row   public.investment_transactions;
  v_wd    public.investment_transactions;
  v_count int;
  v_failed boolean;
begin
  insert into auth.users (id, email) values (v_user, 'trade@test.invalid'), (v_other, 'trade-other@test.invalid');
  insert into public.savings_goals (user_id, goal_name) values (v_user, 'Home') returning goal_id into v_goal;
  insert into public.savings_goals (user_id, goal_name) values (v_user, 'Retire') returning goal_id into v_goal2;
  insert into public.funds (user_id, name, code, fund_type, nav) values (v_user, 'A', 'TRA', 'equity', 10000) returning id into v_a;
  insert into public.funds (user_id, name, code, fund_type, nav) values (v_user, 'B', 'TRB', 'equity', 20000) returning id into v_b;
  insert into public.funds (user_id, name, code, fund_type, nav) values (v_other, 'C', 'TRC', 'equity', 20000) returning id into v_ofund;

  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  set local role authenticated;

  insert into public.investment_transactions (user_id, goal_id, asset_type, transaction_type, fund_id, investment_date, amount_vnd, units, unit_price, fee_vnd)
    values (v_user, v_goal, 'fund', 'investment', v_a, v_today, 10050000, 1000, 10000, 50000);
  insert into public.investment_transactions (user_id, goal_id, asset_type, transaction_type, investment_date, amount_vnd, units, unit_price, notes, gold_kind)
    values (v_user, v_goal, 'gold', 'investment', v_today, 50000000, 5, 10000000, 'SJC', 'ring') returning transaction_id into v_gold;

  -- A gold kind belongs to gold, a tax to a sale, and no cost is negative.
  v_failed := false;
  begin
    insert into public.investment_transactions (user_id, asset_type, transaction_type, fund_id, investment_date, amount_vnd, units, unit_price, gold_kind)
      values (v_user, 'fund', 'investment', v_a, v_today, 1000, 1, 1000, 'bar');
  exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: a fund took a gold kind'; end if;
  v_failed := false;
  begin
    insert into public.investment_transactions (user_id, asset_type, transaction_type, fund_id, investment_date, amount_vnd, units, unit_price, tax_vnd)
      values (v_user, 'fund', 'investment', v_a, v_today, 1000, 1, 1000, 1);
  exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: a purchase took a sale tax'; end if;
  v_failed := false;
  begin
    update public.investment_transactions set fee_vnd = -1 where transaction_id = v_gold;
  exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: a negative fee was stored'; end if;

  -- Half the fund moves to another fund in another goal.
  v_res := public.record_transfer(
    jsonb_build_object('goal_id', v_goal, 'asset_type', 'fund', 'fund_id', v_a, 'investment_date', v_today,
      'amount_vnd', 5494500, 'unit_price', 11000, 'principal_withdrawn', 5025000, 'units_withdrawn', 500, 'tax_vnd', 5500, 'units_estimated', true),
    jsonb_build_object('goal_id', v_goal2, 'asset_type', 'fund', 'fund_id', v_b, 'amount_vnd', 5494500, 'units', 274.72, 'unit_price', 20000));
  select * into v_wd  from public.investment_transactions where transaction_id = (v_res ->> 'transaction_id')::uuid;
  select * into v_row from public.investment_transactions where transaction_id = (v_res ->> 'purchase_id')::uuid;
  if v_wd.moved_to_fund_tx_id is distinct from v_row.transaction_id or v_wd.tax_vnd <> 5500 or not v_wd.units_estimated
     or v_row.goal_id <> v_goal2 or v_row.units <> 274.72 or v_row.investment_date <> v_today then
    raise exception 'FAIL: the pair was not written as asked: % / %', v_wd, v_row;
  end if;

  -- The withdrawal alone cannot go; the purchase takes it along.
  v_failed := false;
  begin
    delete from public.investment_transactions where transaction_id = v_wd.transaction_id;
  exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: half of a transfer was deleted'; end if;
  delete from public.investment_transactions where transaction_id = v_row.transaction_id;
  select count(*) into v_count from public.investment_transactions where transaction_id = v_wd.transaction_id;
  if v_count <> 0 then raise exception 'FAIL: the sale outlived the purchase it paid for'; end if;

  -- Refused, with nothing written: more than was received, more than is held,
  -- no quantity, someone else's fund.
  select count(*) into v_count from public.investment_transactions;
  v_failed := false;
  begin
    perform public.record_transfer(
      jsonb_build_object('goal_id', v_goal, 'asset_type', 'gold', 'parent_transaction_id', v_gold, 'investment_date', v_today, 'amount_vnd', 10000000, 'principal_withdrawn', 10000000, 'units_withdrawn', 1),
      jsonb_build_object('asset_type', 'fund', 'fund_id', v_b, 'amount_vnd', 10000001, 'units', 500, 'unit_price', 20000));
  exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: a transfer created money'; end if;
  v_failed := false;
  begin
    perform public.record_transfer(
      jsonb_build_object('goal_id', v_goal, 'asset_type', 'gold', 'parent_transaction_id', v_gold, 'investment_date', v_today, 'amount_vnd', 60000000, 'principal_withdrawn', 60000000, 'units_withdrawn', 6),
      jsonb_build_object('asset_type', 'fund', 'fund_id', v_b, 'amount_vnd', 10000000, 'units', 500, 'unit_price', 20000));
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: more gold moved than is held'; end if;
  v_failed := false;
  begin
    perform public.record_transfer(
      jsonb_build_object('goal_id', v_goal, 'asset_type', 'gold', 'parent_transaction_id', v_gold, 'investment_date', v_today, 'amount_vnd', 10000000, 'principal_withdrawn', 10000000, 'units_withdrawn', 1),
      jsonb_build_object('asset_type', 'fund', 'fund_id', v_b, 'amount_vnd', 10000000));
  exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: a fund was bought without units'; end if;
  v_failed := false;
  begin
    perform public.record_transfer(
      jsonb_build_object('goal_id', v_goal, 'asset_type', 'gold', 'parent_transaction_id', v_gold, 'investment_date', v_today, 'amount_vnd', 10000000, 'principal_withdrawn', 10000000, 'units_withdrawn', 1),
      jsonb_build_object('asset_type', 'fund', 'fund_id', v_ofund, 'amount_vnd', 10000000, 'units', 500, 'unit_price', 20000));
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: bought into another user''s fund'; end if;
  if (select count(*) from public.investment_transactions) <> v_count then raise exception 'FAIL: a refused transfer left a row'; end if;

  -- The link is still the functions' to write.
  v_failed := false;
  begin
    insert into public.investment_transactions (user_id, goal_id, asset_type, transaction_type, parent_transaction_id, investment_date, amount_vnd, principal_withdrawn, units_withdrawn, moved_to_fund_tx_id)
      values (v_user, v_goal, 'gold', 'withdrawal', v_gold, v_today, 10000000, 10000000, 1, v_gold);
  exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: the link was written by hand'; end if;

  reset role;
  raise notice 'trade_details: ok';
end $$;

rollback;
