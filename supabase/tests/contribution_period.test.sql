-- A contribution counts for the month it was made in, unless the user names
-- another (20261230000003). Rolled back; run via `npm run test:db`.

begin;

do $$
declare
  v_user uuid := gen_random_uuid();
  v_goal uuid; v_fund uuid; v_nov uuid; v_dec uuid; v_oct uuid; v_saving uuid;
  v_tx uuid; v_dep uuid; v_dep2 uuid; v_n int; v_row public.investment_transactions;
begin
  insert into auth.users (id, email) values (v_user, 'period@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  insert into public.savings_goals (user_id, goal_name) values (v_user, 'Home') returning goal_id into v_goal;
  insert into public.funds (user_id, name, code, fund_type, nav, is_dca, dca_monthly_amount_vnd, dca_goal_id)
    values (v_user, 'VESAF', 'VESAF', 'equity', 20000, true, 3000000, v_goal) returning id into v_fund;
  insert into public.monthly_plans (user_id, year, month, salary_vnd) values (v_user, 2025, 11, 1) returning id into v_nov;
  insert into public.monthly_plans (user_id, year, month, salary_vnd) values (v_user, 2025, 12, 1) returning id into v_dec;
  perform public.seed_and_sync_plan_dca(v_dec);

  -- 1) the waiting line stays in its month
  select * into v_row from public.investment_transactions where plan_id = v_dec and is_dca_seeded;
  assert v_row.plan_month = '2025-12-01' and v_row.units is null, 'seeded for December';
  v_tx := v_row.transaction_id;

  -- 2) recorded with a November day: November's money, December waits again
  update public.investment_transactions
     set units = 5, unit_price = 20000, amount_vnd = 100000, investment_date = '2025-11-26', plan_month = '2025-11-01'
   where transaction_id = v_tx;
  select * into v_row from public.investment_transactions where transaction_id = v_tx;
  assert v_row.plan_id = v_nov and v_row.plan_month = '2025-11-01' and not v_row.is_dca_seeded, 'filed under November';
  perform public.seed_and_sync_plan_dca(v_dec);
  select count(*) into v_n from public.investment_transactions where plan_id = v_dec and is_dca_seeded and units is null;
  assert v_n = 1, 'December waits for its own purchase';
  assert (select amount_vnd from public.plan_dca_amounts where plan_id = v_dec) = 3000000, 'plan unchanged';

  -- 3) and back: one month at a time, never both
  update public.investment_transactions set investment_date = '2025-12-03', plan_month = '2025-12-01' where transaction_id = v_tx;
  select * into v_row from public.investment_transactions where transaction_id = v_tx;
  assert v_row.plan_id = v_dec and v_row.plan_month = '2025-12-01', 'back in December';

  -- 4) another month named by the user: the day may be anywhere
  update public.investment_transactions set investment_date = '2025-11-26', plan_month = '2025-12-01' where transaction_id = v_tx;
  select * into v_row from public.investment_transactions where transaction_id = v_tx;
  assert v_row.plan_id = v_dec and v_row.investment_date = '2025-11-26', 'counted for December by choice';
  update public.investment_transactions set amount_vnd = 200000, investment_date = '2025-11-20' where transaction_id = v_tx;
  select * into v_row from public.investment_transactions where transaction_id = v_tx;
  assert v_row.plan_id = v_dec, 'the choice outlives an edit of the day';

  -- 5) a month without a plan yet; the plan picks it up when it is made
  update public.investment_transactions set plan_month = '2025-10-01', investment_date = '2025-10-09' where transaction_id = v_tx;
  select * into v_row from public.investment_transactions where transaction_id = v_tx;
  assert v_row.plan_id is null and v_row.plan_month = '2025-10-01', 'October has no plan';
  insert into public.monthly_plans (user_id, year, month, salary_vnd) values (v_user, 2025, 10, 1) returning id into v_oct;
  select * into v_row from public.investment_transactions where transaction_id = v_tx;
  assert v_row.plan_id = v_oct, 'picked up by October';

  -- 6) an ordinary transaction is nobody's contribution, whatever its day
  insert into public.investment_transactions (user_id, asset_type, transaction_type, amount_vnd, investment_date)
    values (v_user, 'bank', 'investment', 5, '2025-12-01') returning transaction_id into v_dep;
  update public.investment_transactions set investment_date = '2025-11-01' where transaction_id = v_dep;
  assert (select plan_id is null and plan_month is null from public.investment_transactions where transaction_id = v_dep), 'left alone';

  -- 7) a recurring saving's deposits take the month's fulfillment along
  insert into public.recurring_savings (user_id, goal_id, name, amount_vnd, effective_from)
    values (v_user, v_goal, 'VCB', 1000000, '2025-01-01') returning saving_id into v_saving;
  insert into public.investment_transactions (user_id, goal_id, asset_type, transaction_type, amount_vnd, investment_date, plan_id, recurring_saving_id)
    values (v_user, v_goal, 'bank', 'investment', 400000, '2025-12-05', v_dec, v_saving) returning transaction_id into v_dep;
  insert into public.investment_transactions (user_id, goal_id, asset_type, transaction_type, amount_vnd, investment_date, plan_id, recurring_saving_id)
    values (v_user, v_goal, 'bank', 'investment', 600000, '2025-12-06', v_dec, v_saving) returning transaction_id into v_dep2;
  update public.investment_transactions set investment_date = '2025-11-05', plan_month = '2025-11-01' where transaction_id = v_dep;
  assert (select deposit_tx_id from public.recurring_saving_fulfillments where recurring_saving_id = v_saving and ym = '2025-12') = v_dep2, 'December filed by the other deposit';
  assert (select deposit_tx_id from public.recurring_saving_fulfillments where recurring_saving_id = v_saving and ym = '2025-11') = v_dep, 'November filed by the moved one';
  delete from public.investment_transactions where transaction_id = v_dep;
  assert not exists (select 1 from public.recurring_saving_fulfillments where recurring_saving_id = v_saving and ym = '2025-11'), 'deleted: November open again';

  -- 8) a renewal hands its month over: the live row counts for none
  update public.investment_transactions set plan_id = null, investment_date = '2026-01-05' where transaction_id = v_dep2;
  assert (select plan_month is null from public.investment_transactions where transaction_id = v_dep2), 'renewed: no month';
  assert exists (select 1 from public.recurring_saving_fulfillments where recurring_saving_id = v_saving and ym = '2025-12'), 'December stays filed';
end $$;

rollback;
