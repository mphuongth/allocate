-- A recurring plan that changes, pauses or ends from a month on leaves the months
-- before it as they were — planned already or not. Run via `npm run test:db`.
begin;

do $$
declare
  v_user uuid := gen_random_uuid();
  v_goal uuid; v_s uuid; v_fund uuid;
  v_nov uuid; v_dec uuid; v_jan uuid; v_oct uuid; v_feb uuid; v_mar uuid; v_apr uuid; v_sep uuid;
  v_n int;
begin
  insert into auth.users (id, email) values (v_user, 'periods@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_user)::text, true);
  insert into public.savings_goals (user_id, goal_name) values (v_user, 'Nhà') returning goal_id into v_goal;
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 11, 2026, 58000000) returning id into v_nov;
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 12, 2026, 58000000) returning id into v_dec;
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 1, 2027, 58000000) returning id into v_jan;
  insert into public.recurring_savings (user_id, name, goal_id, amount_vnd) values (v_user, 'TCB', v_goal, 5000000) returning saving_id into v_s;
  insert into public.funds (user_id, name, code, fund_type, nav, is_dca, dca_monthly_amount_vnd, dca_goal_id)
    values (v_user, 'VESAF', 'VESAF', 'equity', 30000, true, 3000000, v_goal) returning id into v_fund;

  -- 1. 5M becomes 6M from December. December has an amount of its own.
  insert into public.recurring_saving_overrides (plan_id, recurring_saving_id, monthly_amount_override_vnd) values (v_dec, v_s, 2334488);
  perform public.keep_amount_before(v_s, null, '2026-12-01', 6000000);
  update public.recurring_savings set amount_vnd = 6000000 where saving_id = v_s;
  if (select monthly_amount_override_vnd from public.recurring_saving_overrides where plan_id = v_nov and recurring_saving_id = v_s) <> 5000000 then raise exception 'November moved'; end if;
  if (select monthly_amount_override_vnd from public.recurring_saving_overrides where plan_id = v_dec and recurring_saving_id = v_s) <> 2334488 then raise exception 'December lost its own amount'; end if;
  if exists (select 1 from public.recurring_saving_overrides where plan_id = v_jan and recurring_saving_id = v_s) then raise exception 'January should follow the saving'; end if;

  -- 2. A past month planned only now takes the amount of that time, a later one the new.
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 10, 2026, 1) returning id into v_oct;
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 2, 2027, 1) returning id into v_feb;
  if (select monthly_amount_override_vnd from public.recurring_saving_overrides where plan_id = v_oct and recurring_saving_id = v_s) is distinct from 5000000 then raise exception 'October silently took the new amount'; end if;
  if exists (select 1 from public.recurring_saving_overrides where plan_id = v_feb and recurring_saving_id = v_s) then raise exception 'February should follow the saving'; end if;

  -- 3. Restoring a past month's default gives back that month's, not today's.
  update public.recurring_saving_overrides set monthly_amount_override_vnd = 1 where plan_id = v_nov and recurring_saving_id = v_s;
  delete from public.recurring_saving_overrides where plan_id = v_nov and recurring_saving_id = v_s;
  if (select monthly_amount_override_vnd from public.recurring_saving_overrides where plan_id = v_nov and recurring_saving_id = v_s) is distinct from 5000000 then raise exception 'restore: November is not at 5M'; end if;

  -- 4. Changing back from December undoes the rule; nothing is left to remember.
  perform public.keep_amount_before(v_s, null, '2026-12-01', 5000000);
  update public.recurring_savings set amount_vnd = 5000000 where saving_id = v_s;
  if exists (select 1 from public.recurring_amount_history where saving_id = v_s) then raise exception 'history left behind'; end if;

  -- 5. A change planned for February, then one from January: January is not stuck.
  perform public.keep_amount_before(v_s, null, '2027-02-01', 6000000);
  update public.recurring_savings set amount_vnd = 6000000 where saving_id = v_s;
  perform public.keep_amount_before(v_s, null, '2027-01-01', 7000000);
  update public.recurring_savings set amount_vnd = 7000000 where saving_id = v_s;
  if exists (select 1 from public.recurring_saving_overrides where plan_id = v_jan and recurring_saving_id = v_s) then raise exception 'January kept a pin that was not its own'; end if;
  if (select amount_vnd from public.recurring_amount_history where saving_id = v_s) <> 5000000 then raise exception 'before January should be 5M'; end if;

  -- 6. The DCA follows the same rule, through the seed.
  perform public.seed_and_sync_plan_dca(v_dec);
  perform public.keep_amount_before(null, v_fund, '2027-01-01', 4000000);
  update public.funds set dca_monthly_amount_vnd = 4000000 where id = v_fund;
  perform public.seed_and_sync_plan_dca(v_nov); perform public.seed_and_sync_plan_dca(v_dec); perform public.seed_and_sync_plan_dca(v_jan);
  if (select amount_vnd from public.plan_dca_amounts where plan_id = v_nov and fund_id = v_fund) <> 3000000 then raise exception 'DCA: November moved'; end if;
  if (select amount_vnd from public.plan_dca_amounts where plan_id = v_dec and fund_id = v_fund) <> 3000000 then raise exception 'DCA: December moved'; end if;
  if (select amount_vnd from public.plan_dca_amounts where plan_id = v_jan and fund_id = v_fund) <> 4000000 then raise exception 'DCA: January did not follow'; end if;
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 9, 2026, 1) returning id into v_sep;
  perform public.seed_and_sync_plan_dca(v_sep);
  if (select amount_vnd from public.plan_dca_amounts where plan_id = v_sep and fund_id = v_fund) <> 3000000 then raise exception 'DCA: September took the new amount'; end if;

  -- 7. Paused from January: skipped there and in a month planned later; February was skipped by hand.
  insert into public.recurring_saving_overrides (plan_id, recurring_saving_id, monthly_amount_override_vnd) values (v_feb, v_s, 0), (v_jan, v_s, 1500000);
  perform public.set_recurring_off(v_s, null, 'paused', '2027-01-01');
  perform public.set_recurring_off(null, v_fund, 'paused', '2027-01-01');
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 3, 2027, 1) returning id into v_mar;
  perform public.seed_and_sync_plan_dca(v_jan); perform public.seed_and_sync_plan_dca(v_mar);
  select count(*) into v_n from public.recurring_saving_overrides where recurring_saving_id = v_s and monthly_amount_override_vnd = 0 and plan_id in (v_jan, v_feb, v_mar);
  if v_n <> 3 then raise exception 'pause: % of 3 months skipped', v_n; end if;
  select count(*) into v_n from public.plan_dca_skips where fund_id = v_fund;
  if v_n <> 3 then raise exception 'pause: % of 3 DCA months skipped', v_n; end if;
  if exists (select 1 from public.investment_transactions where fund_id = v_fund and plan_id in (v_jan, v_mar)) then raise exception 'pause: a pending purchase is still there'; end if;
  if (select monthly_amount_override_vnd from public.recurring_saving_overrides where plan_id = v_dec and recurring_saving_id = v_s) <> 2334488 then raise exception 'pause: December changed'; end if;

  -- 8. Resumed from January: every month as it was, the one skipped by hand included.
  perform public.resume_recurring(v_s, null, '2027-01-01');
  if (select monthly_amount_override_vnd from public.recurring_saving_overrides where plan_id = v_jan and recurring_saving_id = v_s) <> 1500000 then raise exception 'resume: January lost its own amount'; end if;
  if (select monthly_amount_override_vnd from public.recurring_saving_overrides where plan_id = v_feb and recurring_saving_id = v_s) <> 0 then raise exception 'resume: a hand-made skip came back'; end if;
  if exists (select 1 from public.recurring_saving_overrides where plan_id = v_mar and recurring_saving_id = v_s) then raise exception 'resume: March still skipped'; end if;
  if exists (select 1 from public.recurring_off_periods where saving_id = v_s) then raise exception 'resume: an empty period stays'; end if;
  -- Resumed from March only: January and February stay out.
  perform public.resume_recurring(null, v_fund, '2027-03-01');
  select count(*) into v_n from public.plan_dca_skips where fund_id = v_fund and plan_id in (v_jan, v_feb);
  if v_n <> 2 or exists (select 1 from public.plan_dca_skips where fund_id = v_fund and plan_id = v_mar) then raise exception 'resume from March is wrong'; end if;

  -- 9. A month with money in it is never taken out.
  insert into public.investment_transactions (user_id, plan_id, goal_id, asset_type, transaction_type, investment_date, amount_vnd, interest_rate, recurring_saving_id)
    values (v_user, v_mar, v_goal, 'bank', 'investment', '2026-12-20', 1000000, 5, v_s);
  perform public.set_recurring_off(v_s, null, 'paused', '2027-03-01');
  if (select monthly_amount_override_vnd from public.recurring_saving_overrides where plan_id = v_mar and recurring_saving_id = v_s) <> 7000000 then raise exception 'pause: a recorded month was skipped'; end if;
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 4, 2027, 1) returning id into v_apr;
  if (select monthly_amount_override_vnd from public.recurring_saving_overrides where plan_id = v_apr and recurring_saving_id = v_s) <> 0 then raise exception 'pause: April is still planned'; end if;

  if (select last_month from public.last_recorded_months() where item_id = v_s) is distinct from date '2027-03-01' then raise exception 'last recorded month should be March, the period, not the day'; end if;
  if exists (select 1 from public.last_recorded_months() where item_id = v_fund) then raise exception 'a pending DCA is not a recorded month'; end if;

  -- 10. A DCA that starts in March is not planned before it; switched off, it forgets its rules.
  update public.funds set is_dca = false, dca_monthly_amount_vnd = null, dca_goal_id = null where id = v_fund;
  if exists (select 1 from public.recurring_off_periods where fund_id = v_fund) or exists (select 1 from public.recurring_amount_history where fund_id = v_fund)
     or exists (select 1 from public.plan_dca_skips where fund_id = v_fund) then raise exception 'a DCA switched off left its rules'; end if;
  update public.funds set is_dca = true, dca_monthly_amount_vnd = 2000000, dca_goal_id = v_goal where id = v_fund;
  perform public.set_recurring_off(null, v_fund, 'not_started', null, '2027-03-01');
  perform public.seed_and_sync_plan_dca(v_feb); perform public.seed_and_sync_plan_dca(v_mar);
  if exists (select 1 from public.investment_transactions where fund_id = v_fund and plan_id = v_feb) then raise exception 'not started: February is seeded'; end if;
  if not exists (select 1 from public.investment_transactions where fund_id = v_fund and plan_id = v_mar) then raise exception 'March is not seeded'; end if;

  -- 11. Deleting the saving, or the plan, trips over none of this.
  delete from public.monthly_plans where id = v_nov;
  delete from public.recurring_savings where saving_id = v_s;
end;
$$;

-- Another user's item is out of reach.
do $$
declare v_a uuid := gen_random_uuid(); v_b uuid := gen_random_uuid(); v_s uuid;
begin
  insert into auth.users (id, email) values (v_a, 'pa@test.invalid'), (v_b, 'pb@test.invalid');
  insert into public.recurring_savings (user_id, name, amount_vnd) values (v_a, 'A', 100) returning saving_id into v_s;
  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.set_recurring_off(v_s, null, 'paused', '2027-01-01');
    raise exception 'reached a foreign saving';
  exception when no_data_found then null;
  end;
  begin
    insert into public.recurring_amount_history (user_id, saving_id, until_month, amount_vnd) values (v_b, v_s, '2027-01-01', 1);
    raise exception 'wrote onto a foreign saving' using errcode = 'P0001';
  exception when insufficient_privilege then null;
  end;
  reset role;
end;
$$;

rollback;
