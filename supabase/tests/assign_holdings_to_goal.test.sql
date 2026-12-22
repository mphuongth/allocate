-- assign_holdings_to_goal: every chosen holding moves, or none does (#863).
--
-- Run via `npm run test:db`.
begin;

do $$
declare
  v_user    uuid;
  v_other   uuid;
  v_goal    uuid;
  v_goal_b  uuid;
  v_done    uuid;
  v_theirs  uuid;
  v_fund    uuid;
  v_buy     uuid;
  v_sell    uuid;
  v_bank    uuid;
  v_gold    uuid;
  v_book    uuid := gen_random_uuid();
  v_tranche uuid;
  v_saving  uuid;
  v_foreign uuid;
  v_count   int;
begin
  insert into auth.users (id, email) values (gen_random_uuid(), 'assign-many@test.invalid') returning id into v_user;
  insert into auth.users (id, email) values (gen_random_uuid(), 'assign-many-other@test.invalid') returning id into v_other;
  insert into public.savings_goals (user_id, goal_name) values (v_user, 'House') returning goal_id into v_goal;
  insert into public.savings_goals (user_id, goal_name) values (v_user, 'Car') returning goal_id into v_goal_b;
  insert into public.savings_goals (user_id, goal_name, completed_at, completion_value, completion_percentage) values (v_user, 'Done', now(), 1, 100) returning goal_id into v_done;
  insert into public.savings_goals (user_id, goal_name) values (v_other, 'Theirs') returning goal_id into v_theirs;
  insert into public.funds (user_id, name, code, fund_type, nav)
  values (v_user, 'Many Fund', 'MNF', 'equity', 20000) returning id into v_fund;

  insert into public.investment_transactions
    (user_id, fund_id, asset_type, transaction_type, investment_date, amount_vnd, units, unit_price)
  values (v_user, v_fund, 'fund', 'investment', '2026-01-01', 2000000, 100, 20000) returning transaction_id into v_buy;
  insert into public.investment_transactions
    (user_id, fund_id, asset_type, transaction_type, investment_date, amount_vnd, principal_withdrawn, units_withdrawn)
  values (v_user, v_fund, 'fund', 'withdrawal', '2026-02-01', 600000, 600000, 30) returning transaction_id into v_sell;
  insert into public.investment_transactions
    (user_id, asset_type, transaction_type, investment_date, amount_vnd, interest_rate, expiry_date)
  values (v_user, 'bank', 'investment', '2026-01-01', 50000000, 6, '2027-01-01') returning transaction_id into v_bank;
  insert into public.investment_transactions
    (user_id, asset_type, transaction_type, investment_date, amount_vnd, units, unit_price)
  values (v_user, 'gold', 'investment', '2026-01-01', 9000000, 1, 9000000) returning transaction_id into v_gold;
  insert into public.investment_transactions
    (transaction_id, user_id, asset_type, transaction_type, investment_date, amount_vnd, interest_rate, expiry_date, deposit_group_id)
  values (v_book, v_user, 'bank', 'investment', '2026-01-01', 10000000, 5, '2027-01-01', v_book);
  insert into public.investment_transactions
    (user_id, asset_type, transaction_type, investment_date, amount_vnd, interest_rate, expiry_date, deposit_group_id)
  values (v_user, 'bank', 'investment', '2026-02-01', 5000000, 5, '2027-01-01', v_book) returning transaction_id into v_tranche;
  insert into public.investment_transactions
    (user_id, asset_type, transaction_type, investment_date, amount_vnd)
  values (v_other, 'bank', 'investment', '2026-01-01', 400000) returning transaction_id into v_foreign;
  -- A recurring saving pays into the book: assigning the book keeps the link, as
  -- assigning it on its own does.
  insert into public.recurring_savings (user_id, name, amount_vnd, effective_from, linked_deposit_tx_id)
  values (v_user, 'Monthly', 1000000, '2026-01-01', v_book) returning saving_id into v_saving;

  perform set_config('request.jwt.claims', json_build_object('sub', v_user::text)::text, true);

  -- One holding has already gone to another goal: nothing moves.
  update public.investment_transactions set goal_id = v_goal_b where transaction_id = v_gold;
  begin
    perform public.assign_holdings_to_goal(v_goal, array[v_fund], array[v_bank, v_gold, v_book]);
    raise exception 'TEST: a holding already in a goal must stop the whole assign';
  exception when no_data_found then null;
  end;
  select count(*) into v_count from public.investment_transactions where goal_id = v_goal;
  if v_count <> 0 then raise exception '% rows were left half assigned', v_count; end if;
  update public.investment_transactions set goal_id = null where transaction_id = v_gold;

  -- Someone else's holding, and someone else's goal.
  begin
    perform public.assign_holdings_to_goal(v_goal, '{}', array[v_bank, v_foreign]);
    raise exception 'TEST: a foreign holding must be refused';
  exception when no_data_found then null;
  end;
  begin
    perform public.assign_holdings_to_goal(v_theirs, '{}', array[v_bank]);
    raise exception 'TEST: a foreign goal must be refused';
  exception when insufficient_privilege then null;
  end;
  -- A finished goal takes nothing (enforce_goal_not_completed).
  begin
    perform public.assign_holdings_to_goal(v_done, '{}', array[v_bank]);
    raise exception 'TEST: a finished goal must be refused';
  exception when others then
    if sqlerrm not like 'completed goal: %' then raise; end if;
  end;
  if exists (select 1 from public.investment_transactions where transaction_id = v_bank and goal_id is not null) then
    raise exception 'a refused assign moved the deposit';
  end if;

  -- All of them: the fund with the sale drawn on it, and every tranche. As the
  -- signed-in role, so the grants and RLS are part of the test.
  perform set_config('role', 'authenticated', true);
  perform public.assign_holdings_to_goal(v_goal, array[v_fund], array[v_bank, v_gold, v_book]);
  perform set_config('role', 'postgres', true);
  select count(*) into v_count from public.investment_transactions
   where goal_id = v_goal and transaction_id in (v_buy, v_sell, v_bank, v_gold, v_book, v_tranche);
  if v_count <> 6 then raise exception 'expected all 6 rows in the goal, found %', v_count; end if;
  if not exists (select 1 from public.recurring_savings where saving_id = v_saving and linked_deposit_tx_id = v_book) then
    raise exception 'assigning a book must keep the recurring saving paying into it';
  end if;
end;
$$;

rollback;
