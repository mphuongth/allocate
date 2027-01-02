-- The service role can delete a bank deposit. It cannot read auth.users, and the
-- trigger that gives a deleted deposit's money back to the opening balance asked that
-- table whether the account still exists: every such delete was refused with
-- "permission denied for table users", with or without an opening balance. The E2E
-- helpers delete as the service role, so their cleanup left every deposit behind.
-- Run via `npm run test:db`.
begin;
do $$
declare
  v_user uuid := gen_random_uuid();
  v_goal uuid; v_s uuid; v_plan uuid; v_b uuid; v_plain uuid;
  v_tx public.investment_transactions; v_dep jsonb;
begin
  insert into auth.users (id, email) values (v_user, 'service-delete@test.invalid');
  insert into public.savings_goals (user_id, goal_name) values (v_user, 'Nhà') returning goal_id into v_goal;
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 11, 2026, 1) returning id into v_plan;
  insert into public.recurring_savings (user_id, name, goal_id, amount_vnd) values (v_user, 'TCB', v_goal, 5000000) returning saving_id into v_s;
  insert into public.recurring_opening_balances (user_id, saving_id, goal_id, name, month, amount_vnd)
    values (v_user, v_s, v_goal, 'TCB', '2026-11-01', 5000000) returning id into v_b;
  insert into public.investment_transactions (user_id, asset_type, transaction_type, amount_vnd, investment_date, interest_rate)
    values (v_user, 'bank', 'investment', 1000000, '2026-11-20', 5) returning transaction_id into v_plain;

  -- A deposit that stands for 3,000,000 of the month's 5,000,000.
  perform set_config('request.jwt.claims', json_build_object('sub', v_user)::text, true);
  set local role authenticated;
  v_dep := jsonb_build_object('user_id', v_user, 'goal_id', v_goal, 'transaction_type', 'investment', 'asset_type', 'bank',
    'investment_date', '2026-11-05', 'amount_vnd', 3000000, 'interest_rate', 5, 'expiry_date', '2027-11-05', 'plan_id', v_plan, 'plan_month', '2026-11-01', 'recurring_saving_id', v_s);
  v_tx := public.record_over_opening_balance(v_b, v_dep);
  reset role;
  if (select amount_vnd from public.recurring_opening_balances where id = v_b) <> 2000000 then raise exception 'the deposit did not take its part of the month'; end if;

  set local role service_role;
  -- On its own: nothing to give back.
  delete from public.investment_transactions where transaction_id = v_plain;
  -- Over an opening balance: the month gets its money back, as for the user.
  delete from public.investment_transactions where transaction_id = v_tx.transaction_id;
  reset role;

  if exists (select 1 from public.investment_transactions where user_id = v_user) then raise exception 'a deposit outlived its deletion'; end if;
  if exists (select 1 from public.opening_balance_deposits where user_id = v_user) then raise exception 'a link outlived its deposit'; end if;
  if (select amount_vnd from public.recurring_opening_balances where id = v_b) <> 5000000 then raise exception 'the month did not get its money back'; end if;

  -- A signed-in user cannot ask whether an account exists.
  if has_function_privilege('authenticated', 'public.account_exists(uuid)', 'execute')
     or has_function_privilege('anon', 'public.account_exists(uuid)', 'execute') then
    raise exception 'account_exists is open to users';
  end if;
end $$;
rollback;
