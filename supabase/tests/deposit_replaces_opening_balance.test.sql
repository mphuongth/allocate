-- A deposit that records money already in the opening balance takes that much of its
-- month's place: counted once, corrected together, undone together. Run via `npm run test:db`.
begin;
do $$
declare
  v_user uuid := gen_random_uuid(); v_other uuid := gen_random_uuid();
  v_goal uuid; v_goal2 uuid; v_s uuid; v_plan uuid; v_b uuid; v_book uuid := gen_random_uuid();
  v_tx public.investment_transactions; v_two public.investment_transactions; v_dep jsonb; v_msg text; v_case record; v_loose uuid;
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
    (v_dep || jsonb_build_object('goal_id', v_goal2), 'opening balance: another goal'),
    (v_dep || '{"recurring_saving_id": null}', 'opening balance: another saving')) c(dep, why) loop
    begin
      perform public.record_over_opening_balance(v_b, v_case.dep);
      v_msg := 'accepted';
    exception when check_violation then v_msg := sqlerrm; end;
    if v_msg <> v_case.why then raise exception 'expected "%", got "%"', v_case.why, v_msg; end if;
  end loop;
  if (select count(*) from public.investment_transactions) <> 0
     or (select amount_vnd from public.recurring_opening_balances where id = v_b) <> 5000000 then raise exception 'a refusal left something'; end if;

  -- Corrected again and again: what is left and what is recorded always make up the month.
  v_tx := public.record_over_opening_balance(v_b, v_dep || '{"amount_vnd": 6000000}');
  if v_tx.plan_month <> '2026-11-01' or v_tx.expiry_date <> '2027-11-05' then raise exception 'not recorded: %', to_jsonb(v_tx); end if;
  for v_case in select * from (values (6000000, 5000000), (3000000, 3000000), (4000000, 4000000), (2000000, 2000000), (7000000, 2000000), (7000000, 5000000), (5000000, 5000000)) c(amount, part) loop
    if v_case.amount <> 6000000 then
      v_tx := public.edit_over_opening_balance(v_b, v_tx.transaction_id, v_case.part, jsonb_build_object('amount_vnd', v_case.amount, 'notes', 'sửa', 'goal_id', v_goal2));
    end if;
    if v_tx.amount_vnd <> v_case.amount or v_tx.goal_id <> v_goal
       or (select amount_vnd from public.recurring_opening_balances where id = v_b and removed_at is null) <> 5000000 - v_case.part
       or (select amount_vnd from public.opening_balance_deposits where balance_id = v_b and transaction_id = v_tx.transaction_id) <> v_case.part then
      raise exception 'wrong after %: %', v_case, (select to_jsonb(b) from public.recurring_opening_balances b where id = v_b);
    end if;
  end loop;

  -- More than the month ever held, or than the deposit: neither side changes.
  for v_case in select * from (values (6000000, 5500000, 'opening balance: not enough left'), (3000000, 4000000, 'opening balance: more than the deposit')) c(amount, part, why) loop
    begin
      perform public.edit_over_opening_balance(v_b, v_tx.transaction_id, v_case.part, jsonb_build_object('amount_vnd', v_case.amount));
      v_msg := 'accepted';
    exception when check_violation then v_msg := sqlerrm; end;
    if v_msg <> v_case.why or (select amount_vnd from public.investment_transactions where transaction_id = v_tx.transaction_id) <> 5000000 then raise exception 'edit past the month: %', v_msg; end if;
  end loop;

  -- Nothing left to record a second time.
  begin
    perform public.record_over_opening_balance(v_b, v_dep);
    raise exception 'recorded twice';
  exception when no_data_found then null; end;
  -- Neither side is written on its own, and the deposit stays the month's.
  begin
    update public.recurring_opening_balances set amount_vnd = 1 where id = v_b;
    raise exception 'balance written directly';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.opening_balance_deposits where balance_id = v_b;
    raise exception 'link removed directly';
  exception when insufficient_privilege then null; end;
  for v_case in select * from (values ('goal_id = ' || quote_literal(v_goal2)), ('goal_id = null'), ('asset_type = ''stock''')) c(change) loop
    begin
      execute format('update public.investment_transactions set %s where transaction_id = %L', v_case.change, v_tx.transaction_id);
      v_msg := 'accepted';
    exception when check_violation then v_msg := sqlerrm; end;
    if v_msg <> 'opening balance: linked' then raise exception '% was %', v_case.change, v_msg; end if;
  end loop;

  -- A withdrawal keeps the deposit from going below it, and from being deleted.
  perform public.edit_over_opening_balance(v_b, v_tx.transaction_id, 3000000, '{"amount_vnd": 3000000}');
  insert into public.investment_transactions (user_id, goal_id, asset_type, transaction_type, investment_date, amount_vnd, principal_withdrawn, parent_transaction_id)
    values (v_user, v_goal, 'bank', 'withdrawal', '2026-12-01', 1000000, 1000000, v_tx.transaction_id) returning transaction_id into v_loose;
  begin
    perform public.edit_over_opening_balance(v_b, v_tx.transaction_id, 500000, '{"amount_vnd": 500000}');
    set constraints all immediate;
    v_msg := 'accepted';
  exception when others then v_msg := sqlerrm; end;
  if v_msg not like '%withdrawal invariant:%' then raise exception 'below the withdrawal: %', v_msg; end if;
  begin
    delete from public.investment_transactions where transaction_id = v_tx.transaction_id;
    set constraints all immediate;
    v_msg := 'accepted';
  exception when others then v_msg := sqlerrm; end;
  if v_msg = 'accepted' or (select amount_vnd from public.recurring_opening_balances where id = v_b) <> 2000000 then raise exception 'deleted under a withdrawal: %', v_msg; end if;
  delete from public.investment_transactions where transaction_id = v_loose;

  -- A second deposit takes the rest; each gives back only its own.
  v_two := public.record_over_opening_balance(v_b, v_dep || '{"amount_vnd": 2500000}');
  if (select amount_vnd from public.recurring_opening_balances where id = v_b) <> 0 then raise exception 'the rest was not taken'; end if;
  delete from public.investment_transactions where transaction_id = v_tx.transaction_id;
  if (select amount_vnd from public.recurring_opening_balances where id = v_b) <> 3000000 then raise exception 'gave back the wrong part'; end if;
  -- What the user took out themselves does not come back with it.
  update public.recurring_opening_balances set removed_at = now() where id = v_b;
  delete from public.investment_transactions where transaction_id = v_two.transaction_id;
  if not exists (select 1 from public.recurring_opening_balances where id = v_b and removed_at is null and amount_vnd = 2000000)
     or exists (select 1 from public.opening_balance_deposits) then raise exception 'money taken out came back, or a link was left'; end if;

  -- Into the book the saving is linked to, and out of it when the book is closed into one deposit.
  insert into public.investment_transactions (transaction_id, user_id, goal_id, asset_type, transaction_type, investment_date, amount_vnd, interest_rate, expiry_date, deposit_group_id)
    values (v_book, v_user, v_goal, 'bank', 'investment', '2026-10-01', 1000000, 5, '2028-10-01', v_book);
  update public.recurring_savings set linked_deposit_tx_id = v_book where saving_id = v_s;
  v_tx := public.record_over_opening_balance(v_b, null, jsonb_build_object('book_id', v_book, 'amount_vnd', 6000000, 'interest_rate', 5,
    'investment_date', '2026-11-05', 'saving_id', v_s, 'ym', '2026-11', 'plan_id', v_plan));
  if v_tx.deposit_group_id <> v_book or (select amount_vnd from public.recurring_opening_balances where id = v_b) <> 0 then raise exception 'book top-up not tied to the month'; end if;
  v_tx := public.edit_over_opening_balance(v_b, v_tx.transaction_id, 1500000, null, '{"set_amount": true, "amount_vnd": 1500000, "set_expiry": false, "set_rate": false, "set_investment": false, "set_notes": false, "set_bank": false}');
  if v_tx.amount_vnd <> 1500000 or v_tx.expiry_date <> '2028-10-01' or (select amount_vnd from public.recurring_opening_balances where id = v_b) <> 500000 then raise exception 'book tranche not corrected'; end if;
  perform public.collapse_accumulating_book(v_book, 2600000, 5, '2029-10-01', '2026-12-01',
    array[v_book, v_tx.transaction_id], array[50000, 50000]::bigint[]);
  if (select transaction_id from public.opening_balance_deposits where balance_id = v_b) is distinct from v_book
     or (select amount_vnd from public.recurring_opening_balances where id = v_b) <> 500000 then raise exception 'the closed book lost the month'; end if;
  begin
    perform public.edit_over_opening_balance(v_b, v_book, 100000, '{"amount_vnd": 100000}');
    v_msg := 'accepted';
  exception when check_violation then v_msg := sqlerrm; end;
  if v_msg <> 'opening balance: linked' then raise exception 'a renewed amount was edited: %', v_msg; end if;

  -- Somebody else's month is not there at all.
  perform set_config('request.jwt.claims', json_build_object('sub', v_other)::text, true);
  begin
    perform public.record_over_opening_balance(v_b, v_dep);
    raise exception 'another user replaced it';
  exception when no_data_found then null; end;
  if exists (select 1 from public.opening_balance_deposits) then raise exception 'another user can read it'; end if;

  -- A deleted goal lets go of both; the deposit can then be filed again.
  perform set_config('request.jwt.claims', json_build_object('sub', v_user)::text, true);
  insert into public.recurring_savings (user_id, name, goal_id, amount_vnd) values (v_user, 'VCB', v_goal2, 5000000) returning saving_id into v_s;
  reset role;
  insert into public.recurring_opening_balances (user_id, saving_id, goal_id, name, month, amount_vnd)
    values (v_user, v_s, v_goal2, 'VCB', '2026-10-01', 5000000) returning id into v_b;
  set local role authenticated;
  v_tx := public.record_over_opening_balance(v_b, v_dep || jsonb_build_object('goal_id', v_goal2, 'recurring_saving_id', v_s, 'plan_id', null, 'plan_month', null));
  perform public.delete_savings_goal(v_goal2);
  if (select goal_id from public.investment_transactions where transaction_id = v_tx.transaction_id) is not null then raise exception 'the goal did not let go'; end if;
  update public.investment_transactions set goal_id = v_goal where transaction_id = v_tx.transaction_id;
  if (select goal_id from public.recurring_opening_balances where id = v_b) is distinct from v_goal then raise exception 'the month did not follow its deposit'; end if;
  reset role;
  delete from auth.users where id = v_user;
  if exists (select 1 from public.opening_balance_deposits) then raise exception 'a link outlived its user'; end if;
end $$;
rollback;
