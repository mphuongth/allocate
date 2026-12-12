-- A new deposit can hold this month's recurring saving on top of other money
-- (follow-up to #342). create_deposit_folding_recurring writes the deposit and
-- the month's fulfillment together, the fulfillment tied to the deposit so that
-- deleting the deposit gives the month back. Run via `npm run test:db`.
begin;

do $$
declare
  v_user uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_goal uuid;
  v_goal2 uuid;
  v_other_goal uuid;
  v_saving uuid;
  v_other_saving uuid;
  v_other_deposit uuid := gen_random_uuid();
  v_dep public.investment_transactions;
  v_book public.investment_transactions;
  v_f public.recurring_saving_fulfillments;
begin
  insert into auth.users (id, email) values (v_user, 'fold-recurring@test.invalid');
  insert into auth.users (id, email) values (v_other, 'fold-recurring-other@test.invalid');
  insert into public.savings_goals (user_id, goal_name) values (v_user, 'Thuế và thầu') returning goal_id into v_goal;
  insert into public.savings_goals (user_id, goal_name) values (v_user, 'Nhà') returning goal_id into v_goal2;
  insert into public.savings_goals (user_id, goal_name) values (v_other, 'Other') returning goal_id into v_other_goal;
  insert into public.recurring_savings (user_id, name, goal_id, amount_vnd)
    values (v_user, 'Thuế thầu', v_goal, 3500000) returning saving_id into v_saving;
  insert into public.recurring_savings (user_id, name, goal_id, amount_vnd)
    values (v_other, 'Other', v_other_goal, 1000000) returning saving_id into v_other_saving;
  insert into public.investment_transactions (transaction_id, user_id, goal_id, asset_type, transaction_type, investment_date, amount_vnd)
    values (v_other_deposit, v_other, v_other_goal, 'bank', 'investment', '2026-12-01', 5000000);

  -- 1. The deposit and the fulfillment are written together.
  select * into v_dep from public.create_deposit_folding_recurring(
    v_saving, '2026-12', 3500000, v_goal, '2026-12-10', 103500000,
    5.2, '2027-06-10', 'Sổ 2', null, null, false, null);
  if v_dep.amount_vnd <> 103500000 or v_dep.goal_id <> v_goal or v_dep.asset_type <> 'bank'
     or v_dep.transaction_type <> 'investment' or v_dep.plan_id is not null
     or v_dep.deposit_group_id is not null or v_dep.interest_rate <> 5.2 then
    raise exception 'fold: unexpected deposit row %', row_to_json(v_dep);
  end if;
  select * into v_f from public.recurring_saving_fulfillments
   where recurring_saving_id = v_saving and ym = '2026-12';
  if not found or v_f.deposit_tx_id <> v_dep.transaction_id or v_f.amount_vnd <> 3500000
     or v_f.source <> 'deposit-fold' or v_f.user_id <> v_user then
    raise exception 'fold: unexpected fulfillment %', row_to_json(v_f);
  end if;

  -- 2. A month is folded once.
  begin
    perform public.create_deposit_folding_recurring(
      v_saving, '2026-12', 3500000, v_goal, '2026-12-11', 50000000,
      null, null, null, null, null, false, null);
    raise exception 'fold: a second fold of the same month must be refused';
  exception when sqlstate '23514' then null;
  end;

  -- 3. Only into the saving's own goal.
  begin
    perform public.create_deposit_folding_recurring(
      v_saving, '2027-01', 3500000, v_goal2, '2027-01-02', 50000000,
      null, null, null, null, null, false, null);
    raise exception 'fold: a deposit in another goal must be refused';
  exception when sqlstate '23514' then null;
  end;

  -- 4. The deposit must be able to hold the month.
  begin
    perform public.create_deposit_folding_recurring(
      v_saving, '2026-11', 3500000, v_goal, '2026-11-02', 3000000,
      null, null, null, null, null, false, null);
    raise exception 'fold: a fold larger than the deposit must be refused';
  exception when sqlstate '23514' then null;
  end;

  -- 5. The month is the deposit's month.
  begin
    perform public.create_deposit_folding_recurring(
      v_saving, '2026-11', 3500000, v_goal, '2026-10-30', 50000000,
      null, null, null, null, null, false, null);
    raise exception 'fold: a month other than the deposit date''s must be refused';
  exception when sqlstate '23514' then null;
  end;

  -- 6. Someone else's saving is not found.
  begin
    perform public.create_deposit_folding_recurring(
      gen_random_uuid(), '2026-11', 3500000, v_goal, '2026-11-02', 50000000,
      null, null, null, null, null, false, null);
    raise exception 'fold: an unknown saving must be refused';
  exception when sqlstate 'P0002' then null;
  end;

  -- 7. Deleting the deposit gives the month back.
  delete from public.investment_transactions where transaction_id = v_dep.transaction_id;
  if exists (select 1 from public.recurring_saving_fulfillments where recurring_saving_id = v_saving and ym = '2026-12') then
    raise exception 'fold: deleting the deposit must remove its fulfillment';
  end if;

  -- 8. A new accumulating book anchors on itself.
  select * into v_book from public.create_deposit_folding_recurring(
    v_saving, '2026-12', 3500000, v_goal, '2026-12-10', 20000000,
    5, '2027-12-10', 'Sổ tích luỹ', null, null, true, 30);
  if v_book.deposit_group_id is distinct from v_book.transaction_id or v_book.top_up_lock_days <> 30 then
    raise exception 'fold: an accumulating deposit must self-group %', row_to_json(v_book);
  end if;

  -- 9. A fulfillment cannot point at another user's deposit.
  begin
    insert into public.recurring_saving_fulfillments (user_id, recurring_saving_id, ym, amount_vnd, source, deposit_tx_id)
      values (v_user, v_saving, '2026-01', 1, 'deposit-fold', v_other_deposit);
    raise exception 'fold: a cross-owner deposit link must be refused';
  exception when sqlstate '23514' then null;
  end;
end;
$$;

rollback;
