-- One settlement changes its month's income once, however often the user goes between
-- "take it off" and "it is in there already" (20270109000001).
-- Runs in a rolled-back transaction, through `npm run test:db`.

begin;

do $$
declare
  v_user  uuid := gen_random_uuid();
  v_plan  uuid;
  v_a     uuid;
  v_kind  text;
  v_from  bigint;
  v_lives bigint;
begin
  insert into auth.users (id, email) values (v_user, 'settlement-base@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_user, 1, 2027, 58) returning id into v_plan;

  foreach v_kind in array array['deduction', 'refund'] loop
    insert into public.tax_settlements (user_id, tax_year, kind, amount_vnd, pay_year, pay_month, income_status) values (v_user, 2026, v_kind, 6, 2027, 1, 'adjusted') returning settlement_id into v_a;
    v_lives := case v_kind when 'refund' then 64 else 52 end;
    for i in 1..3 loop
      perform public.edit_settlement_with_income(v_a, '{"income_status":"included"}', v_lives);
      set constraints all immediate; set constraints all deferred;
      select income_before_vnd into v_from from public.tax_settlements where settlement_id = v_a;
      if v_from is distinct from 58 then raise exception 'the income it was taken off is kept: %', v_from; end if;
      if (select salary_vnd from public.monthly_plans where id = v_plan) <> v_lives then raise exception 'the month holds it'; end if;
      perform public.edit_settlement_with_income(v_a, '{"income_status":"adjusted"}', v_lives);
      set constraints all immediate; set constraints all deferred;
      if (select salary_vnd from public.monthly_plans where id = v_plan) <> 58 then raise exception 'and is taken off the same income again'; end if;
      if (select income_before_vnd from public.tax_settlements where settlement_id = v_a) is not null then raise exception 'nothing to keep while it is taken off'; end if;
    end loop;
    if (select count(*) from public.tax_settlements where user_id = v_user) <> 1 then raise exception 'one row all along'; end if;
    delete from public.tax_settlements where settlement_id = v_a;
  end loop;

  -- Another settlement of the month is counted once throughout: 58 - 6 + 2.
  insert into public.tax_settlements (user_id, tax_year, kind, amount_vnd, pay_year, pay_month, income_status) values (v_user, 2026, 'refund', 2, 2027, 1, 'adjusted');
  insert into public.tax_settlements (user_id, tax_year, kind, amount_vnd, pay_year, pay_month, income_status) values (v_user, 2026, 'deduction', 6, 2027, 1, 'adjusted') returning settlement_id into v_a;
  perform public.edit_settlement_with_income(v_a, '{"income_status":"included"}', 54);
  if (select (salary_vnd, (select income_before_vnd from public.tax_settlements where settlement_id = v_a))::text from public.monthly_plans where id = v_plan) <> '(52,58)' then raise exception 'only its own part is taken in'; end if;
  perform public.edit_settlement_with_income(v_a, '{"income_status":"adjusted","amount_vnd":5}', 55);
  if (select salary_vnd from public.monthly_plans where id = v_plan) <> 58 then raise exception '58 - 5 + 2 make 55'; end if;

  -- The income form of the plan keeps it too.
  perform public.set_plan_income(v_plan, 53, jsonb_build_object(v_a, 'included'));
  if (select (salary_vnd, (select income_before_vnd from public.tax_settlements where settlement_id = v_a))::text from public.monthly_plans where id = v_plan) <> '(53,58)' then raise exception 'kept by the income form'; end if;
  -- A month without an income forgets it.
  delete from public.monthly_plans where id = v_plan;
  if (select (income_status, income_before_vnd)::text from public.tax_settlements where settlement_id = v_a) <> '(pending,)' then raise exception 'it waits again, with nothing kept'; end if;
  set constraints all immediate;
end $$;

do $$ begin raise notice 'settlement_base: OK'; end $$;
rollback;
