-- What a month plans to contribute and what went in are two numbers: recording
-- money never rewrites the plan. Run via `npm run test:db`.
begin;

do $$
declare
  v_user uuid := gen_random_uuid();
  v_goal uuid; v_goal2 uuid; v_plan uuid; v_next uuid; v_fund uuid; v_saving uuid; v_book uuid := gen_random_uuid();
  v_buy uuid; v_d1 uuid := gen_random_uuid(); v_d2 uuid := gen_random_uuid(); v_d3 uuid := gen_random_uuid();
  v_amt bigint; v_f public.recurring_saving_fulfillments; v_t public.investment_transactions;
begin
  insert into auth.users (id, email) values (v_user, 'planned-actual@test.invalid');
  insert into public.savings_goals (user_id, goal_name) values (v_user, 'Nhà') returning goal_id into v_goal;
  insert into public.savings_goals (user_id, goal_name) values (v_user, 'Xe') returning goal_id into v_goal2;
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 11, 2026, 58000000) returning id into v_plan;
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 12, 2026, 58000000) returning id into v_next;
  insert into public.funds (user_id, name, code, fund_type, nav, is_dca, dca_monthly_amount_vnd, dca_goal_id)
    values (v_user, 'VESAF', 'VESAF', 'equity', 30000, true, 3000000, v_goal) returning id into v_fund;

  -- 1. Seeding plans the month at the fund's amount.
  perform public.seed_and_sync_plan_dca(v_plan);
  select amount_vnd into v_amt from public.plan_dca_amounts where plan_id = v_plan and fund_id = v_fund;
  if v_amt is distinct from 3000000 then raise exception 'planned: expected 3000000, got %', v_amt; end if;
  select transaction_id into v_buy from public.investment_transactions where plan_id = v_plan and fund_id = v_fund;

  -- 2. Buying 2M of it leaves the plan at 3M, and next month too.
  update public.investment_transactions set amount_vnd = 2000000, units = 66.6, unit_price = 30000 where transaction_id = v_buy;
  perform public.seed_and_sync_plan_dca(v_plan);
  perform public.seed_and_sync_plan_dca(v_next);
  select amount_vnd into v_amt from public.plan_dca_amounts where plan_id = v_plan and fund_id = v_fund;
  if v_amt <> 3000000 then raise exception 'planned after a 2M buy: expected 3000000, got %', v_amt; end if;
  select amount_vnd into v_amt from public.plan_dca_amounts where plan_id = v_next and fund_id = v_fund;
  if v_amt <> 3000000 then raise exception 'next month: expected 3000000, got %', v_amt; end if;

  -- 3. The fund's amount changes: the bought month stays, the open one follows.
  update public.funds set dca_monthly_amount_vnd = 5000000 where id = v_fund;
  perform public.seed_and_sync_plan_dca(v_plan);
  perform public.seed_and_sync_plan_dca(v_next);
  select amount_vnd into v_amt from public.plan_dca_amounts where plan_id = v_plan and fund_id = v_fund;
  if v_amt <> 3000000 then raise exception 'a bought month moved with the fund: %', v_amt; end if;
  select amount_vnd into v_amt from public.investment_transactions where plan_id = v_next and fund_id = v_fund and units is null;
  if v_amt <> 5000000 then raise exception 'an open month did not follow the fund: %', v_amt; end if;

  -- 4. A month's own amount survives seeding and reaches the pending row.
  update public.plan_dca_amounts set amount_vnd = 4000000, is_override = true where plan_id = v_next and fund_id = v_fund;
  perform public.seed_and_sync_plan_dca(v_next);
  select amount_vnd into v_amt from public.investment_transactions where plan_id = v_next and fund_id = v_fund and units is null;
  if v_amt <> 4000000 then raise exception 'the month''s own amount was lost: %', v_amt; end if;
  if (select dca_monthly_amount_vnd from public.funds where id = v_fund) <> 5000000 then raise exception 'the fund''s amount moved'; end if;

  -- 5. A top-up, then the first purchase deleted: still planned, not seeded again.
  insert into public.investment_transactions (user_id, plan_id, goal_id, fund_id, asset_type, transaction_type, investment_date, amount_vnd, units, unit_price)
    values (v_user, v_plan, v_goal, v_fund, 'fund', 'investment', '2026-11-20', 1000000, 33.3, 30000);
  delete from public.investment_transactions where transaction_id = v_buy;
  perform public.seed_and_sync_plan_dca(v_plan);
  if (select count(*) from public.investment_transactions where plan_id = v_plan and fund_id = v_fund) <> 1 then
    raise exception 'a pending row came back beside the top-up';
  end if;
  select amount_vnd into v_amt from public.plan_dca_amounts where plan_id = v_plan and fund_id = v_fund;
  if v_amt <> 3000000 then raise exception 'planned after deleting a buy: %', v_amt; end if;

  -- 6. DCA turned off: the bought month keeps its plan, the open one drops it.
  update public.funds set is_dca = false, dca_monthly_amount_vnd = null, dca_goal_id = null where id = v_fund;
  perform public.seed_and_sync_plan_dca(v_plan);
  perform public.seed_and_sync_plan_dca(v_next);
  if not exists (select 1 from public.plan_dca_amounts where plan_id = v_plan) then raise exception 'a bought month lost its plan'; end if;
  if exists (select 1 from public.plan_dca_amounts where plan_id = v_next) then raise exception 'an open month kept a plan for a stopped DCA'; end if;

  -- 7. A recurring saving: two deposits pay into one month. The first files it
  --    and keeps what was planned.
  insert into public.recurring_savings (user_id, name, goal_id, amount_vnd) values (v_user, 'Quỹ xe', v_goal2, 3000000) returning saving_id into v_saving;
  insert into public.investment_transactions (transaction_id, user_id, plan_id, goal_id, asset_type, transaction_type, investment_date, amount_vnd, recurring_saving_id, created_at)
    values (v_d1, v_user, v_plan, v_goal2, 'bank', 'investment', '2026-11-05', 2000000, v_saving, now()),
           (v_d2, v_user, v_plan, v_goal2, 'bank', 'investment', '2026-11-06', 1000000, v_saving, now() + interval '1 second');
  select * into v_f from public.recurring_saving_fulfillments where recurring_saving_id = v_saving and ym = '2026-11';
  if v_f.deposit_tx_id is distinct from v_d1 or v_f.amount_vnd <> 2000000 then raise exception 'the first deposit did not file the month: %', row_to_json(v_f); end if;
  update public.recurring_savings set amount_vnd = 9000000 where saving_id = v_saving;
  select monthly_amount_override_vnd into v_amt from public.recurring_saving_overrides where plan_id = v_plan and recurring_saving_id = v_saving;
  if v_amt is distinct from 3000000 then raise exception 'the month did not keep its planned amount: %', v_amt; end if;

  -- 8. Deleting the first hands the month to the second; deleting both frees it.
  delete from public.investment_transactions where transaction_id = v_d1;
  select * into v_f from public.recurring_saving_fulfillments where recurring_saving_id = v_saving and ym = '2026-11';
  if v_f.deposit_tx_id is distinct from v_d2 then raise exception 'the month was not handed on: %', row_to_json(v_f); end if;
  update public.investment_transactions set recurring_saving_id = null where transaction_id = v_d2;
  if exists (select 1 from public.recurring_saving_fulfillments where recurring_saving_id = v_saving) then raise exception 'an unlinked deposit still files the month'; end if;

  -- 9. Two top-ups of the linked book both belong to the month.
  insert into public.investment_transactions (transaction_id, user_id, goal_id, asset_type, transaction_type, investment_date, expiry_date, interest_rate, amount_vnd, deposit_group_id)
    values (v_book, v_user, v_goal2, 'bank', 'investment', current_date - 60, current_date + 300, 5, 10000000, v_book);
  select * into v_t from public.record_recurring_book_topup(v_book, 2000000, 5, current_date - 1, v_saving, '2026-11', v_plan);
  select * into v_t from public.record_recurring_book_topup(v_book, 500000, 5, current_date - 1, v_saving, '2026-11', v_plan);
  if (select sum(amount_vnd) from public.investment_transactions where plan_id = v_plan and recurring_saving_id = v_saving) <> 2500000 then
    raise exception 'the top-ups are not both linked';
  end if;
  select * into v_f from public.recurring_saving_fulfillments where recurring_saving_id = v_saving and ym = '2026-11';
  if v_f.source <> 'recurring-topup' or v_f.amount_vnd <> 2000000 or v_f.deposit_tx_id is null then raise exception 'top-up month: %', row_to_json(v_f); end if;

  -- 10. Another user's saving cannot be named, and the owner can still go.
  begin
    insert into public.investment_transactions (user_id, asset_type, transaction_type, investment_date, amount_vnd, recurring_saving_id)
      values (gen_random_uuid(), 'bank', 'investment', '2026-11-05', 1, v_saving);
    raise exception 'foreign saving accepted';
  exception when check_violation or foreign_key_violation then null;
  end;

  raise notice 'planned_and_actual_contributions: OK';
end;
$$;

rollback;
