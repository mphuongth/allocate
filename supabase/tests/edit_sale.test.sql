-- A sale and the purchases it paid for are corrected together (20270103000002).
-- Run as the user (role authenticated) in a rolled-back transaction. Run via
-- `npm run test:db`.

begin;

do $$
declare
  v_user  uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_today date := public.business_today();
  v_goal  uuid;
  v_a     uuid;
  v_b     uuid;
  v_gold  uuid;
  v_dep   uuid;
  v_w     uuid;
  v_p     uuid;
  v_w2    uuid;
  v_p2    uuid;
  v_res   jsonb;
  v_row   public.investment_transactions;
  v_buy   public.investment_transactions;
  v_sum   bigint;
  v_failed boolean;
begin
  insert into auth.users (id, email) values (v_user, 'edit-sale@test.invalid'), (v_other, 'edit-sale-other@test.invalid');
  insert into public.savings_goals (user_id, goal_name) values (v_user, 'Retire') returning goal_id into v_goal;
  insert into public.funds (user_id, name, code, fund_type, nav) values (v_user, 'A', 'ESA', 'equity', 10000) returning id into v_a;
  insert into public.funds (user_id, name, code, fund_type, nav) values (v_user, 'B', 'ESB', 'equity', 20000) returning id into v_b;

  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  set local role authenticated;

  -- 1 of 5 chỉ sold at 9,850,000, all of it into a deposit; then put right to 10,000,000.
  insert into public.investment_transactions (user_id, goal_id, asset_type, transaction_type, investment_date, amount_vnd, units, unit_price)
    values (v_user, v_goal, 'gold', 'investment', v_today, 42000000, 5, 8400000) returning transaction_id into v_gold;
  v_res := public.record_transfer(
    jsonb_build_object('goal_id', v_goal, 'asset_type', 'gold', 'parent_transaction_id', v_gold, 'investment_date', v_today, 'amount_vnd', 9850000, 'unit_price', 9850000, 'principal_withdrawn', 8400000, 'units_withdrawn', 1),
    jsonb_build_object('goal_id', v_goal, 'asset_type', 'bank', 'amount_vnd', 9850000, 'notes', 'Agribank'));
  v_w := (v_res ->> 'transaction_id')::uuid; v_p := (v_res ->> 'purchase_id')::uuid;
  perform public.edit_sale(jsonb_build_array(jsonb_build_object(
    'withdrawal', jsonb_build_object('transaction_id', v_w, 'amount_vnd', 10000000, 'unit_price', 10000000),
    'purchase', jsonb_build_object('transaction_id', v_p, 'amount_vnd', 10000000))));
  select * into v_row from public.investment_transactions where transaction_id = v_w;
  select * into v_buy from public.investment_transactions where transaction_id = v_p;
  if v_row.amount_vnd <> 10000000 or v_row.unit_price <> 10000000 or v_row.units_withdrawn <> 1 or v_row.principal_withdrawn <> 8400000
     or v_row.moved_to_fund_tx_id <> v_p or v_buy.amount_vnd <> 10000000 or v_buy.notes <> 'Agribank' then
    raise exception 'FAIL: the pair was not corrected together: % / %', v_row, v_buy;
  end if;

  -- One half refused, neither written: more sold than is held.
  v_failed := false;
  begin
    perform public.edit_sale(jsonb_build_array(jsonb_build_object(
      'withdrawal', jsonb_build_object('transaction_id', v_w, 'amount_vnd', 60000000, 'units_withdrawn', 6, 'principal_withdrawn', 42000000),
      'purchase', jsonb_build_object('transaction_id', v_p, 'amount_vnd', 60000000))));
  exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: 6 of 5 chỉ were sold'; end if;
  select amount_vnd into v_sum from public.investment_transactions where transaction_id = v_p;
  if v_sum <> 10000000 then raise exception 'FAIL: the purchase kept a refused edit'; end if;

  -- The purchase named must be the one it paid for.
  v_failed := false;
  begin
    perform public.edit_sale(jsonb_build_array(jsonb_build_object('withdrawal', jsonb_build_object('transaction_id', v_w, 'amount_vnd', 1), 'purchase', null)));
  exception when serialization_failure then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: a move was edited as if it were a plain sale'; end if;
  -- A purchase is not a sale.
  v_failed := false;
  begin
    perform public.edit_sale(jsonb_build_array(jsonb_build_object('withdrawal', jsonb_build_object('transaction_id', v_gold, 'amount_vnd', 1), 'purchase', null)));
  exception when no_data_found then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: a purchase was edited as a sale'; end if;
  v_failed := false;
  begin perform public.edit_sale('[]'); exception when check_violation then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: nothing was accepted as an edit'; end if;

  -- A deposit settled into two funds: the slices change places and still add up,
  -- whichever is named first.
  insert into public.investment_transactions (user_id, goal_id, asset_type, transaction_type, investment_date, amount_vnd, interest_rate, expiry_date)
    values (v_user, v_goal, 'bank', 'investment', v_today - 182, 9000000, 6, v_today) returning transaction_id into v_dep;
  v_res := public.move_deposit_to_funds(v_dep, jsonb_build_array(
    jsonb_build_object('fund_id', v_a, 'received_vnd', 3000000, 'units', 300, 'unit_price', 10000),
    jsonb_build_object('fund_id', v_b, 'received_vnd', 6300000, 'units', 315, 'unit_price', 20000)), v_today);
  v_w := (v_res -> 0 ->> 'withdrawal_id')::uuid; v_p := (v_res -> 0 ->> 'purchase_id')::uuid;
  v_w2 := (v_res -> 1 ->> 'withdrawal_id')::uuid; v_p2 := (v_res -> 1 ->> 'purchase_id')::uuid;
  perform public.edit_sale(jsonb_build_array(
    jsonb_build_object('withdrawal', jsonb_build_object('transaction_id', v_w, 'amount_vnd', 6000000, 'principal_withdrawn', 5806451),
      'purchase', jsonb_build_object('transaction_id', v_p, 'amount_vnd', 6000000, 'units', 600)),
    jsonb_build_object('withdrawal', jsonb_build_object('transaction_id', v_w2, 'amount_vnd', 3300000, 'principal_withdrawn', 3193549),
      'purchase', jsonb_build_object('transaction_id', v_p2, 'amount_vnd', 3300000, 'units', 165))));
  select sum(principal_withdrawn) into v_sum from public.investment_transactions where parent_transaction_id = v_dep;
  if v_sum <> 9000000 then raise exception 'FAIL: the deposit is no longer closed: %', v_sum; end if;
  select * into v_buy from public.investment_transactions where transaction_id = v_p;
  if v_buy.units <> 600 or v_buy.amount_vnd <> 6000000 or not v_buy.units_estimated then raise exception 'FAIL: the purchase was not updated: %', v_buy; end if;

  -- A fund sale keeps its cost when only its price is put right, though the fund was
  -- bought again since at another price.
  insert into public.investment_transactions (user_id, asset_type, transaction_type, fund_id, investment_date, amount_vnd, units, unit_price)
    values (v_user, 'fund', 'investment', v_a, v_today, 1000000, 100, 10000);
  insert into public.investment_transactions (user_id, asset_type, transaction_type, fund_id, investment_date, amount_vnd, principal_withdrawn, units_withdrawn)
    values (v_user, 'fund', 'withdrawal', v_a, v_today, 600000, 500000, 50) returning transaction_id into v_w;
  insert into public.investment_transactions (user_id, asset_type, transaction_type, fund_id, investment_date, amount_vnd, units, unit_price)
    values (v_user, 'fund', 'investment', v_a, v_today, 5000000, 100, 50000);
  perform public.edit_sale(jsonb_build_array(jsonb_build_object('withdrawal', jsonb_build_object('transaction_id', v_w, 'amount_vnd', 650000, 'unit_price', 13000, 'units_withdrawn', 50, 'principal_withdrawn', 500000), 'purchase', null)));
  select * into v_row from public.investment_transactions where transaction_id = v_w;
  if v_row.amount_vnd <> 650000 or v_row.principal_withdrawn <> 500000 then raise exception 'FAIL: the sale was not put right: %', v_row; end if;

  -- Undoing the move still takes both.
  delete from public.investment_transactions where transaction_id in (v_p, v_p2);
  if exists (select 1 from public.investment_transactions where parent_transaction_id = v_dep) then raise exception 'FAIL: a withdrawal outlived its purchase'; end if;

  -- Someone else's sale is not there.
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  v_failed := false;
  begin
    perform public.edit_sale(jsonb_build_array(jsonb_build_object('withdrawal', jsonb_build_object('transaction_id', v_w, 'amount_vnd', 1), 'purchase', null)));
  exception when no_data_found then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: another user edited the sale'; end if;

  reset role;
  raise notice 'edit_sale: PASS';
end $$;

rollback;
