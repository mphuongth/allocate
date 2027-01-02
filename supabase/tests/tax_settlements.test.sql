-- Tax settled through a salary (20270107000001): the salary itself is never rewritten,
-- and a settlement only counts in a month that has an income to hold it against.
-- Runs in a rolled-back transaction, through `npm run test:db`.

begin;

do $$
declare
  v_user uuid := gen_random_uuid();
  v_plan uuid;
  v_id   uuid;
  v_refund uuid;
  v_msg  text;
  v_bad  text;
begin
  insert into auth.users (id, email) values (v_user, 'tax-settled@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- No plan: it waits, and creates none.
  insert into public.tax_settlements (user_id, tax_year, kind, amount_vnd, pay_year, pay_month, income_status) values (v_user, 2026, 'deduction', 8, 2027, 3, 'pending') returning settlement_id into v_id;
  set constraints all immediate; set constraints all deferred;
  if exists (select 1 from public.monthly_plans where user_id = v_user) then raise exception 'no plan is made'; end if;

  foreach v_bad in array array[
    format('update public.tax_settlements set income_status = ''adjusted'' where settlement_id = %L', v_id),
    format('update public.tax_settlements set pay_year = null, pay_month = null where settlement_id = %L', v_id),
    format('insert into public.tax_settlements (user_id, tax_year, kind, amount_vnd, income_status) values (%L, 2026, ''deduction'', 0, ''history'')', v_user)] loop
    v_msg := null;
    begin execute v_bad; set constraints all immediate; exception when check_violation then v_msg := sqlerrm; end;
    set constraints all deferred;
    if v_msg is null then raise exception 'must be refused: %', v_bad; end if;
  end loop;

  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 3, 2027, 50) returning id into v_plan;
  perform public.set_plan_income(v_plan, 50, jsonb_build_object(v_id, 'adjusted'));
  set constraints all immediate; set constraints all deferred;
  if (select salary_vnd from public.monthly_plans where id = v_plan) <> 50 or (select income_status from public.tax_settlements where settlement_id = v_id) <> 'adjusted' then raise exception 'the salary stays as typed'; end if;

  -- Never an income below zero, whichever side it comes from.
  foreach v_bad in array array[
    format('update public.tax_settlements set amount_vnd = 51 where settlement_id = %L', v_id),
    format('update public.monthly_plans set salary_vnd = 7 where id = %L', v_plan)] loop
    v_msg := null;
    begin execute v_bad; set constraints all immediate; exception when check_violation then v_msg := sqlerrm; end;
    set constraints all deferred;
    if v_msg is null or v_msg not like 'tax_income_negative%' then raise exception 'must be refused: % (%)', v_bad, v_msg; end if;
  end loop;

  -- "The income holds it already" says what that income is; another settlement keeps its own effect.
  insert into public.tax_settlements (user_id, tax_year, kind, amount_vnd, pay_year, pay_month, income_status) values (v_user, 2026, 'refund', 3, 2027, 3, 'adjusted');
  if public.edit_settlement_with_income(v_id, jsonb_build_object('income_status', 'included', 'amount_vnd', 9, 'pay_year', 2027, 'pay_month', 3), 45) is distinct from v_id then raise exception 'the settlement is saved'; end if;
  set constraints all immediate; set constraints all deferred;
  if (select salary_vnd from public.monthly_plans where id = v_plan) <> 42 then raise exception '42 typed and 3 refunded make the 45 said'; end if;
  if (select (amount_vnd, income_status, tax_year, kind)::text from public.tax_settlements where settlement_id = v_id) <> '(9,included,2026,deduction)' then raise exception 'the rest of the row stays'; end if;
  if public.edit_settlement_with_income(gen_random_uuid(), '{"income_status":"included"}', 45) is not null then raise exception 'there is no such settlement'; end if;

  -- A refund the month needs to cover its tax stays there (20270110000001).
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 5, 2027, 5), (v_user, 6, 2027, 5);
  insert into public.tax_settlements (user_id, tax_year, kind, amount_vnd, pay_year, pay_month, income_status) values (v_user, 2025, 'deduction', 12, 2027, 5, 'adjusted');
  insert into public.tax_settlements (user_id, tax_year, kind, amount_vnd, pay_year, pay_month, income_status) values (v_user, 2025, 'refund', 8, 2027, 5, 'adjusted') returning settlement_id into v_refund;
  set constraints all immediate; set constraints all deferred;
  foreach v_bad in array array[
    format('delete from public.tax_settlements where settlement_id = %L', v_refund),
    format('update public.tax_settlements set pay_month = 6 where settlement_id = %L', v_refund),
    format('update public.tax_settlements set pay_year = null, pay_month = null, income_status = ''history'' where settlement_id = %L', v_refund)] loop
    v_msg := null;
    begin execute v_bad; set constraints all immediate; exception when check_violation then v_msg := sqlerrm; end;
    set constraints all deferred;
    if v_msg is null or v_msg not like 'tax_income_negative%' then raise exception 'must be refused: % (%)', v_bad, v_msg; end if;
  end loop;
  -- Both together, or the refund once the income covers the tax, can go.
  update public.monthly_plans set salary_vnd = 12 where user_id = v_user and month = 5;
  update public.tax_settlements set pay_month = 6 where settlement_id = v_refund;
  set constraints all immediate; set constraints all deferred;
  update public.tax_settlements set pay_month = 5 where settlement_id = v_refund;
  update public.monthly_plans set salary_vnd = 5 where user_id = v_user and month = 5;
  set constraints all immediate; set constraints all deferred;
  delete from public.tax_settlements where user_id = v_user and tax_year = 2025;
  set constraints all immediate; set constraints all deferred;
  -- A plan can still be deleted under both.
  insert into public.tax_settlements (user_id, tax_year, kind, amount_vnd, pay_year, pay_month, income_status) values (v_user, 2025, 'deduction', 12, 2027, 5, 'adjusted'), (v_user, 2025, 'refund', 8, 2027, 5, 'adjusted');
  set constraints all immediate; set constraints all deferred;
  delete from public.monthly_plans where user_id = v_user and month in (5, 6);
  set constraints all immediate; set constraints all deferred;
  delete from public.tax_settlements where user_id = v_user and (tax_year = 2025 or kind = 'refund');
  set constraints all immediate; set constraints all deferred;

  -- Another month starts over; a plan deleted leaves it waiting again.
  v_msg := null;
  begin update public.tax_settlements set pay_month = 4 where settlement_id = v_id; set constraints all immediate; exception when check_violation then v_msg := sqlerrm; end;
  set constraints all deferred;
  if v_msg is null then raise exception 'April has no income to take it from'; end if;
  delete from public.monthly_plans where id = v_plan;
  set constraints all immediate; set constraints all deferred;
  if (select income_status from public.tax_settlements where settlement_id = v_id) <> 'pending' then raise exception 'it waits again'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  if exists (select 1 from public.tax_settlements) then raise exception 'nobody sees another user''s tax'; end if;
end $$;

rollback;
