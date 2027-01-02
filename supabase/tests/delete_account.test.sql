-- Deleting an account removes every row it owns, and nobody else's (#873).
--
-- The app deletes the auth.users row; everything else goes by foreign-key
-- cascade. Several triggers refuse to delete one half of a linked pair, and an
-- account cascade reaches those halves in an order Postgres picks — so a guard
-- that does not recognise the cascade makes the whole account undeletable.
--
-- Both accounts are filled the same way: a row in EVERY table that holds user
-- data (a new table fails this test until it is added here), plus the linked
-- shapes that carry such a guard.
--
-- Run: npm run test:db

\set ON_ERROR_STOP on

begin;

create function pg_temp.fill_account(p_email text) returns uuid
language plpgsql as $$
declare
  v_user   uuid := gen_random_uuid();
  v_today  date := public.business_today();
  v_goal   uuid;
  v_done   uuid;
  v_fund   uuid;
  v_dca    uuid;
  v_plan   uuid;
  v_exp    uuid;
  v_member uuid;
  v_saving uuid;
  v_debt   uuid;
  v_loan   uuid;
  v_month  uuid;
  v_dep    uuid;
  v_book   uuid := gen_random_uuid();
  v_merged uuid := gen_random_uuid();
  v_next   public.investment_transactions;
  v_move   jsonb;
  v_buy    uuid;
begin
  insert into auth.users (id, email) values (v_user, p_email);

  insert into public.user_settings (user_id, inflation_rate_pct) values (v_user, 4);
  insert into public.gold_price_settings (user_id, price_per_chi) values (v_user, 9000000);
  insert into public.net_worth_snapshots (user_id, snapshot_date, total_assets) values (v_user, v_today, 1000000);
  insert into public.nav_refresh_rate_limit (user_id) values (v_user);
  insert into public.gold_refresh_rate_limit (user_id) values (v_user);
  insert into public.report_render_rate_limit (user_id) values (v_user);

  insert into public.savings_goals (user_id, goal_name) values (v_user, 'House') returning goal_id into v_goal;
  insert into public.funds (user_id, name, code, fund_type, nav)
    values (v_user, 'Fund', 'DELF', 'equity', 20000) returning id into v_fund;
  insert into public.funds (user_id, name, code, fund_type, nav, is_dca, dca_monthly_amount_vnd, dca_goal_id)
    values (v_user, 'DCA fund', 'DELD', 'equity', 20000, true, 2000000, v_goal) returning id into v_dca;

  insert into public.fixed_expenses (user_id, expense_name, amount_vnd, category)
    values (v_user, 'Rent', 1000000, 'housing') returning expense_id into v_exp;
  insert into public.insurance_members (user_id, member_name, relationship, annual_payment_vnd)
    values (v_user, 'Me', 'self', 6000000) returning member_id into v_member;
  insert into public.insurance_savings (user_id, insurance_member_id, amount_saved_vnd) values (v_user, v_member, 500000);

  insert into public.debts (user_id, debt_name, kind, principal_vnd, interest_method, annual_rate_pct, term_months, monthly_payment_vnd, first_due_date)
    values (v_user, 'Laptop', 'installment', 12000000, 'none', 0, 12, 1000000, v_today) returning debt_id into v_debt;
  insert into public.debt_payments (debt_id, paid_date, amount_vnd) values (v_debt, v_today, 1000000);
  insert into public.loans_given (user_id, borrower_name, principal_vnd, term_months, total_due_vnd, lent_date)
    values (v_user, 'A friend', 5000000, 6, 5000000, v_today) returning loan_id into v_loan;
  insert into public.loan_receipts (loan_id, received_date, amount_vnd) values (v_loan, v_today, 1000000);
  insert into public.bonuses (user_id, name, amount_vnd, received_date, bonus_year) values (v_user, 'A bonus', 1000000, v_today, 2026);
  insert into public.bonus_year_totals (user_id, bonus_year, amount_vnd) values (v_user, 2020, 1000000);
  insert into public.bonus_tracking (user_id, start_year, opening_balance_vnd) values (v_user, 2020, 1000000);
  insert into public.bonus_uses (user_id, used_date, amount_vnd, category, label) values (v_user, v_today, 1500000, 'spending', 'A trip');
  insert into public.tax_settlements (user_id, tax_year, kind, amount_vnd, income_status) values (v_user, 2020, 'deduction', 1000, 'history');

  -- A month with a day ticked is locked against being removed.
  insert into public.savings_challenges (user_id, year, month, tier) values (v_user, 2026, 9, 1) returning challenge_id into v_month;
  insert into public.savings_challenge_days (challenge_id, day, amount_vnd) values (v_month, 1, 30000);

  insert into public.monthly_plans (user_id, month, year, salary_vnd)
    values (v_user, extract(month from v_today)::int, extract(year from v_today)::int, 30000000) returning id into v_plan;
  insert into public.fixed_expense_overrides (plan_id, fixed_expense_id, monthly_amount_override_vnd) values (v_plan, v_exp, 900000);
  insert into public.plan_other_expenses (plan_id, description, amount_vnd) values (v_plan, 'One-off', 500000);
  insert into public.plan_excluded_insurance_members (plan_id, member_id) values (v_plan, v_member);
  insert into public.plan_insurance_member_overrides (plan_id, member_id, monthly_amount_override_vnd) values (v_plan, v_member, 400000);

  -- A purchase and a partial sale of it.
  insert into public.investment_transactions (user_id, goal_id, fund_id, asset_type, transaction_type, investment_date, amount_vnd, units, unit_price)
    values (v_user, v_goal, v_fund, 'fund', 'investment', v_today - 100, 2000000, 100, 20000) returning transaction_id into v_buy;
  insert into public.investment_transactions (user_id, goal_id, fund_id, asset_type, transaction_type, parent_transaction_id, investment_date, amount_vnd, units_withdrawn, principal_withdrawn)
    values (v_user, v_goal, v_fund, 'fund', 'withdrawal', v_buy, v_today - 10, 420000, 20, 400000);

  -- A month's DCA parked in a deposit.
  perform public.seed_and_sync_plan_dca(v_plan);
  perform public.park_dca_in_deposit(
    p_plan_id => v_plan, p_fund_id => v_dca, p_amount_vnd => 2000000,
    p_interest_rate => 6, p_investment_date => v_today, p_expiry_date => v_today + 182);

  -- A renewed deposit, which leaves its closed cycle behind.
  insert into public.investment_transactions (user_id, goal_id, asset_type, transaction_type, investment_date, expiry_date, amount_vnd, interest_rate)
    values (v_user, v_goal, 'bank', 'investment', v_today - 182, v_today, 5000000, 6) returning transaction_id into v_dep;
  perform public.renew_term_deposit(v_dep, 5150000, 6, v_today + 182, v_today, 150000);

  -- A partly withdrawn deposit, and one settled early and held for a merge.
  insert into public.investment_transactions (user_id, goal_id, asset_type, transaction_type, investment_date, expiry_date, amount_vnd, interest_rate)
    values (v_user, v_goal, 'bank', 'investment', v_today - 60, v_today + 60, 8000000, 6) returning transaction_id into v_dep;
  insert into public.investment_transactions (user_id, goal_id, asset_type, transaction_type, parent_transaction_id, investment_date, amount_vnd, principal_withdrawn)
    values (v_user, v_goal, 'bank', 'withdrawal', v_dep, v_today, 1000000, 1000000);
  insert into public.investment_transactions (user_id, goal_id, asset_type, transaction_type, investment_date, expiry_date, amount_vnd, interest_rate)
    values (v_user, v_goal, 'bank', 'investment', v_today - 60, v_today + 5, 3000000, 6) returning transaction_id into v_dep;
  perform public.create_held_settlement(v_dep, 3020000, v_today, v_goal);

  -- A deposit moved into a fund at maturity. Correcting the purchase afterwards
  -- rewrites its row, which puts it behind the withdrawal that paid for it.
  insert into public.investment_transactions (user_id, goal_id, asset_type, transaction_type, investment_date, expiry_date, amount_vnd, interest_rate)
    values (v_user, v_goal, 'bank', 'investment', v_today - 182, v_today, 4000000, 6) returning transaction_id into v_dep;
  v_move := public.move_deposit_to_fund(v_dep, 4120000, v_fund, 206, 20000, v_today);
  update public.investment_transactions set units = 205, units_estimated = false
   where transaction_id = (v_move->>'purchase_id')::uuid;

  -- A book with a recurring saving on it, promised to a successor.
  insert into public.investment_transactions (transaction_id, user_id, goal_id, asset_type, transaction_type, investment_date, expiry_date, amount_vnd, interest_rate, deposit_group_id, top_up_lock_days)
    values (v_book, v_user, v_goal, 'bank', 'investment', v_today - 200, v_today + 15, 8000000, 4, v_book, 30);
  insert into public.recurring_savings (user_id, goal_id, name, amount_vnd, linked_deposit_tx_id)
    values (v_user, v_goal, 'Monthly', 1000000, v_book) returning saving_id into v_saving;
  insert into public.recurring_saving_overrides (plan_id, recurring_saving_id, monthly_amount_override_vnd) values (v_plan, v_saving, 800000);
  insert into public.recurring_amount_history (user_id, saving_id, until_month, amount_vnd) values (v_user, v_saving, '2026-01-01', 700000);
  insert into public.recurring_opening_balances (user_id, saving_id, goal_id, name, month, amount_vnd) values (v_user, v_saving, v_goal, 'Opening', '2026-02-01', 700000);
  insert into public.opening_balance_deposits (balance_id, transaction_id, user_id, amount_vnd)
    select id, v_book, v_user, 100000 from public.recurring_opening_balances where saving_id = v_saving;
  insert into public.recurring_off_periods (user_id, saving_id, kind, from_month) values (v_user, v_saving, 'paused', '2099-01-01');
  insert into public.recurring_saving_fulfillments (user_id, recurring_saving_id, ym, amount_vnd, deposit_tx_id)
    values (v_user, v_saving, '2026-01', 1000000, v_book);
  perform public.open_successor_book(v_book, 2000000, 4, v_today, v_today + 380, 30, null);

  -- A book already merged into the one after it.
  insert into public.investment_transactions (transaction_id, user_id, goal_id, asset_type, transaction_type, investment_date, expiry_date, amount_vnd, interest_rate, deposit_group_id, top_up_lock_days)
    values (v_merged, v_user, v_goal, 'bank', 'investment', v_today - 300, v_today - 3, 8000000, 4, v_merged, 30);
  v_next := public.open_successor_book(v_merged, 2000000, 4.5, v_today - 5, v_today + 300, 30, null);
  perform public.merge_book_into_successor(v_merged, 8300000, 4.5, v_today, array[v_merged], array[8000000::bigint], v_next.transaction_id);

  -- A finished goal, whose ledger is frozen.
  insert into public.savings_goals (user_id, goal_name) values (v_user, 'Holiday') returning goal_id into v_done;
  insert into public.investment_transactions (user_id, goal_id, asset_type, transaction_type, investment_date, amount_vnd)
    values (v_user, v_done, 'bank', 'investment', v_today - 100, 3000000) returning transaction_id into v_dep;
  perform public.finish_savings_goal(v_done,
    jsonb_build_array(jsonb_build_object('key', 'tx:' || v_dep, 'received', 3000000)),
    v_today, 3000000, public.savings_goal_ledger_fingerprint(v_done));

  return v_user;
end;
$$;

-- Rows per table. `banks` and `health_check` are the app's own, not a user's.
create function pg_temp.row_counts() returns table (tbl text, n bigint)
language plpgsql as $$
begin
  for tbl in
    select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and c.relname not in ('banks', 'health_check')
  loop
    execute format('select count(*) from public.%I', tbl) into n;
    return next;
  end loop;
end;
$$;

do $$
declare
  v_bad  text;
  v_keep uuid;
  v_gone uuid;
begin
  -- Counted as a difference, so rows already in a local database don't matter.
  create temp table before_any on commit drop as select * from pg_temp.row_counts();
  v_keep := pg_temp.fill_account('delete-account-other@test.invalid');
  set constraints all immediate;
  create temp table with_other on commit drop as select * from pg_temp.row_counts();
  v_gone := pg_temp.fill_account('delete-account@test.invalid');
  set constraints all immediate;

  select string_agg(tbl, ', ') into v_bad
    from with_other o join before_any b using (tbl) where o.n <= b.n;
  if v_bad is not null then
    raise exception 'fill_account leaves these tables empty, so nothing proves they are cleaned: %', v_bad;
  end if;

  delete from auth.users where id = v_gone;
  set constraints all immediate;

  select string_agg(format('%s (%s left, %s expected)', a.tbl, a.n, o.n), ', ') into v_bad
    from pg_temp.row_counts() a join with_other o using (tbl) where a.n <> o.n;
  if v_bad is not null then
    raise exception 'deleting an account must remove its rows and only its rows: %', v_bad;
  end if;

  if not exists (select 1 from auth.users where id = v_keep) then
    raise exception 'the other account must survive';
  end if;

  -- The app deletes the user through Supabase Auth. A check deferred to commit
  -- then runs as Auth's own role, which may not read these tables, so each one
  -- has to run as its owner. Asked of the catalog because this test runs as
  -- postgres, where the missing permission would not show.
  select string_agg(p.proname, ', ') into v_bad
    from pg_trigger t join pg_proc p on p.oid = t.tgfoid
    join pg_class c on c.oid = t.tgrelid
   where c.relnamespace = 'public'::regnamespace and not t.tgisinternal
     and t.tginitdeferred and not p.prosecdef;
  if v_bad is not null then
    raise exception 'a check that runs at commit must be security definer: %', v_bad;
  end if;

  raise notice 'delete account: ok';
end;
$$;

rollback;
