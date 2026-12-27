-- Past months counted without a deposit are frozen at what they counted for, and
-- neither the plan nor a later deposit moves them. Run via `npm run test:db`.
begin;

do $$
declare
  v_user uuid := gen_random_uuid(); v_other uuid := gen_random_uuid();
  v_goal uuid; v_s uuid; v_t uuid; v_new uuid; v_tx uuid;
  v_sep uuid; v_oct uuid; v_nov uuid; v_n int; v_sum bigint;
begin
  insert into auth.users (id, email) values (v_user, 'opening@test.invalid'), (v_other, 'opening2@test.invalid');
  insert into public.savings_goals (user_id, goal_name) values (v_user, 'Nhà') returning goal_id into v_goal;
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 9, 2026, 1) returning id into v_sep;
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 10, 2026, 1) returning id into v_oct;
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 11, 2026, 1) returning id into v_nov;
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 12, 2026, 1);
  -- 5M a month up to November; October planned at 4M; September skipped.
  insert into public.recurring_savings (user_id, name, goal_id, amount_vnd, auto_counted_through)
    values (v_user, 'TCB', v_goal, 5000000, '2026-11-01') returning saving_id into v_s;
  insert into public.recurring_saving_overrides (plan_id, recurring_saving_id, monthly_amount_override_vnd)
    values (v_oct, v_s, 4000000), (v_sep, v_s, 0);
  -- The same goal and amount: one deposit settles October for it, a fulfillment November.
  insert into public.recurring_savings (user_id, name, goal_id, amount_vnd, auto_counted_through)
    values (v_user, 'VCB', v_goal, 3000000, '2026-11-01') returning saving_id into v_t;
  insert into public.investment_transactions (user_id, goal_id, asset_type, transaction_type, investment_date, amount_vnd)
    values (v_user, v_goal, 'bank', 'investment', '2026-10-09', 3000000);
  insert into public.recurring_saving_fulfillments (user_id, recurring_saving_id, ym, amount_vnd, source)
    values (v_user, v_t, '2026-11', 3000000, 'maturity-combine');
  -- One made under the new rule counts only what is recorded.
  insert into public.recurring_savings (user_id, name, goal_id, amount_vnd) values (v_user, 'Mới', v_goal, 9000000) returning saving_id into v_new;

  perform public.freeze_recurring_opening_balances();
  if (select array_agg(name || ' ' || to_char(month, 'MM') || ' ' || amount_vnd order by name, month) from public.recurring_opening_balances where user_id = v_user)
     is distinct from array['TCB 10 4000000', 'TCB 11 5000000', 'VCB 09 3000000'] then
    raise exception 'frozen: %', (select array_agg(name || ' ' || to_char(month, 'MM') || ' ' || amount_vnd order by name, month) from public.recurring_opening_balances where user_id = v_user);
  end if;
  if public.freeze_recurring_opening_balances() <> 0 then raise exception 'freezing twice added rows'; end if;

  -- Neither the plan nor a deposit moves them.
  perform set_config('request.jwt.claims', json_build_object('sub', v_user)::text, true);
  set local role authenticated;
  insert into public.investment_transactions (user_id, goal_id, asset_type, transaction_type, investment_date, amount_vnd, plan_id, recurring_saving_id)
    values (v_user, v_goal, 'bank', 'investment', '2026-11-27', 1000000, v_nov, v_s) returning transaction_id into v_tx;
  update public.recurring_savings set amount_vnd = 8000000 where saving_id = v_s;
  delete from public.recurring_saving_overrides where recurring_saving_id = v_s;
  delete from public.monthly_plans where id = v_sep;
  delete from public.recurring_savings where saving_id = v_t;
  select count(*), sum(amount_vnd) into v_n, v_sum from public.recurring_opening_balances;
  if v_n <> 3 or v_sum <> 12000000 then raise exception 'history moved: % rows, %', v_n, v_sum; end if;

  -- Taken out and put back; nothing else about it can be changed, nor one be made up.
  update public.recurring_opening_balances set removed_at = now() where month = '2026-11-01';
  update public.recurring_opening_balances set removed_at = null where month = '2026-11-01';
  begin
    update public.recurring_opening_balances set amount_vnd = 1;
    raise exception 'amount was writable';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.recurring_opening_balances (user_id, name, month, amount_vnd) values (v_user, 'x', '2026-01-01', 1);
    raise exception 'a balance could be made up';
  exception when insufficient_privilege then null; end;

  delete from public.recurring_opening_balances;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'a balance could be deleted'; end if;

  -- Someone else sees and moves nothing.
  perform set_config('request.jwt.claims', json_build_object('sub', v_other)::text, true);
  if exists (select 1 from public.recurring_opening_balances) then raise exception 'visible to another user'; end if;
  update public.recurring_opening_balances set removed_at = now();
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'another user took % out', v_n; end if;
  reset role;

  delete from public.savings_goals where goal_id = v_goal;
  if (select count(*) from public.recurring_opening_balances where user_id = v_user and goal_id is null) <> 3 then raise exception 'the money went with the goal'; end if;
end $$;

rollback;
