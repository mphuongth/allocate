-- Tax filed under a bonus (20270108000001): what the bonus comes to after tax never goes
-- below zero, now or in a month ahead; the balance, the year's total and the month's
-- income do not move. Runs in a rolled-back transaction, through `npm run test:db`.

begin;

create function pg_temp.refused(p_sql text, p_prefix text) returns void language plpgsql as $$
declare v_msg text;
begin
  begin
    execute p_sql;
    set constraints all immediate;
  exception when others then v_msg := sqlerrm;
  end;
  set constraints all deferred;
  if v_msg is null then raise exception 'must be refused: %', p_sql; end if;
  if v_msg not like p_prefix || '%' then raise exception 'refused for another reason: % (%)', v_msg, p_sql; end if;
end $$;
create function pg_temp.settle() returns void language plpgsql as $$
begin set constraints all immediate; set constraints all deferred; end $$;
-- A settlement `p_ahead` months from this one in Vietnam; null: the month is not remembered.
create function pg_temp.tax(p_user uuid, p_bonus uuid, p_kind text, p_amount bigint, p_ahead integer) returns uuid language plpgsql as $$
declare v_id uuid; v_day date := (now() at time zone 'Asia/Ho_Chi_Minh')::date + make_interval(months => p_ahead);
begin
  insert into public.tax_settlements (user_id, bonus_id, tax_year, kind, amount_vnd, pay_year, pay_month, income_status)
  values (p_user, p_bonus, 2026, p_kind, p_amount, extract(year from v_day), extract(month from v_day), 'history') returning settlement_id into v_id;
  return v_id;
end $$;

do $$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_bonus uuid;
  v_past  uuid;
  v_theirs uuid;
  v_back  uuid;
  v_ahead uuid;
  v_plan  uuid;
  v_held  uuid;
begin
  insert into auth.users (id, email) values (v_owner, 'bonus-net@test.invalid'), (v_other, 'bonus-net-other@test.invalid');
  insert into public.bonuses (user_id, name, amount_vnd, received_date, bonus_year) values (v_other, 'Theirs', 99, '2026-01-10', 2026) returning bonus_id into v_theirs;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  set local role authenticated;

  insert into public.bonuses (user_id, name, amount_vnd, received_date, bonus_year) values (v_owner, 'Tet', 60, '2026-01-10', 2026) returning bonus_id into v_bonus;
  if (select tax_done from public.bonuses where bonus_id = v_bonus) then raise exception 'a new bonus is not settled'; end if;

  -- 60 received, 15 and 10 taken, 10 given back: 45, and as much more may be taken.
  perform pg_temp.tax(v_owner, v_bonus, 'deduction', 15, -5);
  v_past := pg_temp.tax(v_owner, v_bonus, 'deduction', 10, null);
  v_back := pg_temp.tax(v_owner, v_bonus, 'refund', 10, 0);
  perform pg_temp.settle();
  perform pg_temp.refused(format('select pg_temp.tax(%L, %L, ''deduction'', 46, -1)', v_owner, v_bonus), 'bonus_net');

  -- Nobody saves anything when a month begins, so a month ahead is judged now, and a
  -- refund still to come covers nothing today.
  perform pg_temp.refused(format('select pg_temp.tax(%L, %L, ''deduction'', 46, 2)', v_owner, v_bonus), 'bonus_net');
  v_ahead := pg_temp.tax(v_owner, v_bonus, 'refund', 20, 2);
  perform pg_temp.settle();
  perform pg_temp.refused(format('select pg_temp.tax(%L, %L, ''deduction'', 46, -1)', v_owner, v_bonus), 'bonus_net');
  perform pg_temp.tax(v_owner, v_bonus, 'deduction', 65, 3);
  perform pg_temp.settle();
  perform pg_temp.refused(format('delete from public.tax_settlements where settlement_id = %L', v_ahead), 'bonus_net');
  perform pg_temp.refused(format('update public.tax_settlements set bonus_id = null where settlement_id = %L', v_ahead), 'bonus_net');
  perform pg_temp.refused(format('update public.bonuses set amount_vnd = 59 where bonus_id = %L', v_bonus), 'bonus_net');
  delete from public.tax_settlements where bonus_id = v_bonus and amount_vnd in (65, 20);
  perform pg_temp.settle();

  -- Not somebody else's bonus, nor one that is not there.
  perform pg_temp.refused(format('update public.tax_settlements set bonus_id = %L where settlement_id = %L', v_theirs, v_past), '%tax_settlements_bonus_fkey');
  perform pg_temp.refused(format('update public.tax_settlements set bonus_id = %L where settlement_id = %L', gen_random_uuid(), v_past), '%tax_settlements_bonus_fkey');

  -- The balance knows nothing of tax: all 60 can be used.
  insert into public.bonus_tracking (user_id, start_year) values (v_owner, 2026);
  insert into public.bonus_uses (user_id, used_date, amount_vnd, category, label) values (v_owner, '2026-02-01', 60, 'spending', 'Trip');
  perform pg_temp.settle();
  delete from public.bonus_uses where user_id = v_owner;

  -- A typed total is after tax: 45 hold a bonus of 60 that comes to 45, and not one of 46.
  perform pg_temp.refused('select public.set_bonus_year_total(2026, 44, null, true)', 'bonus_year_total');
  perform public.set_bonus_year_total(2026, 45, null, true);
  perform pg_temp.settle();
  perform pg_temp.refused(format('update public.bonuses set amount_vnd = 61 where bonus_id = %L', v_bonus), 'bonus_year_total');
  -- Tax is never stopped by the total, and what was saved before stays editable.
  perform pg_temp.tax(v_owner, v_bonus, 'refund', 5, 0);
  perform pg_temp.settle();
  update public.bonuses set amount_vnd = 60, bonus_year = 2026, in_year_total = true, tax_done = true where bonus_id = v_bonus;
  update public.bonus_year_totals set amount_vnd = 45, note = 'x' where user_id = v_owner;
  perform pg_temp.settle();
  if (select amount_vnd from public.bonus_year_totals where user_id = v_owner) <> 45 then raise exception 'the typed total stays'; end if;

  -- The edit that also states the month's income keeps the link, or changes it.
  insert into public.monthly_plans (user_id, month, year, salary_vnd) values (v_owner, 3, 2026, 50) returning id into v_plan;
  insert into public.tax_settlements (user_id, bonus_id, tax_year, kind, amount_vnd, pay_year, pay_month, income_status) values (v_owner, v_bonus, 2026, 'deduction', 8, 2026, 3, 'adjusted') returning settlement_id into v_held;
  perform public.edit_settlement_with_income(v_held, '{"income_status":"included"}', 42);
  if (select bonus_id from public.tax_settlements where settlement_id = v_held) is distinct from v_bonus then raise exception 'the link stays'; end if;
  perform public.edit_settlement_with_income(v_held, '{"income_status":"included","bonus_id":null}', 42);
  if (select bonus_id from public.tax_settlements where settlement_id = v_held) is not null then raise exception 'the link goes'; end if;
  update public.tax_settlements set bonus_id = v_bonus, income_status = 'adjusted' where settlement_id = v_held;
  perform pg_temp.settle();

  -- Without the bonus its tax is still there, and so is the month's income.
  delete from public.bonuses where bonus_id = v_bonus;
  perform pg_temp.settle();
  if (select count(*) from public.tax_settlements where user_id = v_owner and bonus_id is null) <> 5 then raise exception 'the five settlements stay, in no bonus'; end if;
  if (select (amount_vnd, income_status, pay_year, pay_month)::text from public.tax_settlements where settlement_id = v_held) <> '(8,adjusted,2026,3)' then raise exception 'and as they were'; end if;
  if (select salary_vnd from public.monthly_plans where id = v_plan) <> 42 then raise exception 'the income is untouched'; end if;

  -- In no bonus, nothing limits it.
  perform pg_temp.tax(v_owner, null, 'deduction', 1000, 0);
  perform pg_temp.settle();
end $$;

-- A user can still be deleted with all of it.
reset role;
delete from auth.users where email = 'bonus-net@test.invalid';
set constraints all immediate;

do $$ begin raise notice 'bonus_net: OK'; end $$;
rollback;
