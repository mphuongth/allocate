-- A deposit that records money already in the opening balance takes its month's
-- place: counted once, undone together. Run via `npm run test:db`.
begin;
do $$
declare
  v_user uuid := gen_random_uuid(); v_other uuid := gen_random_uuid();
  v_goal uuid; v_goal2 uuid; v_s uuid; v_plan uuid; v_b uuid; v_book uuid := gen_random_uuid();
  v_tx public.investment_transactions; v_dep jsonb; v_msg text; v_case record;
begin
  insert into auth.users (id, email) values (v_user, 'replace@test.invalid'), (v_other, 'replace2@test.invalid');
  insert into public.savings_goals (user_id, goal_name) values (v_user, 'Nhà') returning goal_id into v_goal;
  insert into public.savings_goals (user_id, goal_name) values (v_user, 'Xe') returning goal_id into v_goal2;
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 11, 2026, 1) returning id into v_plan;
  insert into public.recurring_savings (user_id, name, goal_id, amount_vnd) values (v_user, 'TCB', v_goal, 5000000) returning saving_id into v_s;
  insert into public.recurring_opening_balances (user_id, saving_id, goal_id, name, month, amount_vnd)
    values (v_user, v_s, v_goal, 'TCB', '2026-11-01', 5000000) returning id into v_b;

  perform set_config('request.jwt.claims', json_build_object('sub', v_user)::text, true);
  set local role authenticated;
  v_dep := jsonb_build_object('user_id', v_user, 'goal_id', v_goal, 'transaction_type', 'investment', 'asset_type', 'bank',
    'investment_date', '2026-11-05', 'amount_vnd', 5000000, 'interest_rate', 5, 'expiry_date', '2027-11-05', 'plan_id', v_plan, 'plan_month', '2026-11-01', 'recurring_saving_id', v_s);

  -- Refused whole: neither a deposit nor a change to the month is left.
  for v_case in select * from (values
    (v_dep || '{"amount_vnd": 4000000}', 'opening balance: too small'),
    (v_dep || jsonb_build_object('goal_id', v_goal2), 'opening balance: another goal'),
    (v_dep || '{"recurring_saving_id": null}', 'opening balance: another saving')) c(dep, why) loop
    begin
      perform public.record_over_opening_balance(v_b, v_case.dep);
      v_msg := 'accepted';
    exception when check_violation then v_msg := sqlerrm; end;
    if v_msg <> v_case.why then raise exception 'expected "%", got "%"', v_case.why, v_msg; end if;
  end loop;
  if (select count(*) from public.investment_transactions) <> 0
     or (select removed_at is not null from public.recurring_opening_balances where id = v_b) then raise exception 'a refusal left something'; end if;

  v_tx := public.record_over_opening_balance(v_b, v_dep);
  if v_tx.amount_vnd <> 5000000 or v_tx.plan_month <> '2026-11-01' or v_tx.expiry_date <> '2027-11-05'
     or not exists (select 1 from public.recurring_opening_balances where id = v_b and removed_at is not null and replaced_by_tx_id = v_tx.transaction_id) then
    raise exception 'not replaced: %', to_jsonb(v_tx);
  end if;
  -- Once only, and never back beside the deposit.
  begin
    perform public.record_over_opening_balance(v_b, v_dep);
    raise exception 'replaced twice';
  exception when no_data_found then null; end;
  begin
    update public.recurring_opening_balances set removed_at = null where id = v_b;
    raise exception 'counted twice';
  exception when check_violation then null; end;

  delete from public.investment_transactions where transaction_id = v_tx.transaction_id;
  if not exists (select 1 from public.recurring_opening_balances where id = v_b and removed_at is null and replaced_by_tx_id is null) then
    raise exception 'the month did not come back';
  end if;

  -- Into the book the saving is linked to.
  insert into public.investment_transactions (transaction_id, user_id, goal_id, asset_type, transaction_type, investment_date, amount_vnd, interest_rate, expiry_date, deposit_group_id)
    values (v_book, v_user, v_goal, 'bank', 'investment', '2026-10-01', 1000000, 5, '2028-10-01', v_book);
  update public.recurring_savings set linked_deposit_tx_id = v_book where saving_id = v_s;
  v_tx := public.record_over_opening_balance(v_b, null, jsonb_build_object('book_id', v_book, 'amount_vnd', 6000000, 'interest_rate', 5,
    'investment_date', '2026-11-05', 'saving_id', v_s, 'ym', '2026-11', 'plan_id', v_plan));
  if v_tx.deposit_group_id <> v_book or not exists (select 1 from public.recurring_opening_balances where id = v_b and replaced_by_tx_id = v_tx.transaction_id) then
    raise exception 'book top-up not tied to the month';
  end if;
  delete from public.investment_transactions where transaction_id = v_tx.transaction_id;
  if (select removed_at is not null from public.recurring_opening_balances where id = v_b) then raise exception 'the month did not come back from the book'; end if;

  -- Somebody else's month is not there at all.
  perform set_config('request.jwt.claims', json_build_object('sub', v_other)::text, true);
  begin
    perform public.record_over_opening_balance(v_b, v_dep);
    raise exception 'another user replaced it';
  exception when no_data_found then null; end;
  reset role;
  delete from auth.users where id = v_user;
end $$;
rollback;
