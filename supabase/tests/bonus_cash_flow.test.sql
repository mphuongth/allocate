-- Bonus money in and out (20270107000001): the balance is never below zero on any day,
-- a use lives and dies with the one row it paid for, and a year counts a bonus once.
-- Runs in a rolled-back transaction, through `npm run test:db`.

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
create function pg_temp.used(p_id uuid) returns bigint language sql as $$
  select coalesce(sum(amount_vnd), 0)::bigint from public.bonus_uses where transaction_id = p_id or payment_id = p_id $$;

do $$
declare
  v_owner  uuid := gen_random_uuid();
  v_other  uuid := gen_random_uuid();
  v_bonus  uuid;
  v_first  uuid;
  v_tx     uuid;
  v_part   uuid;
  v_moved  uuid;
  v_debt   uuid;
  v_pay    uuid;
  v_book   uuid;
  v_tranche uuid;
  v_n      bigint;
  v_row    jsonb;
begin
  insert into auth.users (id, email) values (v_owner, 'bonus-flow@test.invalid'), (v_other, 'bonus-flow-other@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  set local role authenticated;

  insert into public.bonuses (user_id, name, amount_vnd, received_date, bonus_year) values (v_owner, 'Old', 900, '2024-06-01', 2024);
  insert into public.bonuses (user_id, name, amount_vnd, received_date, bonus_year) values (v_owner, 'Tet', 100, '2025-01-15', 2024) returning bonus_id into v_first;
  insert into public.bonuses (user_id, name, amount_vnd, received_date, bonus_year) values (v_owner, 'June', 50, '2025-06-01', 2025) returning bonus_id into v_bonus;

  -- Nothing is followed yet, so there is nothing to use.
  perform pg_temp.refused(format('insert into public.bonus_uses (user_id, used_date, amount_vnd, category, label) values (%L, ''2025-02-01'', 10, ''spending'', ''x'')', v_owner), 'bonus_start');
  insert into public.bonus_tracking (user_id, start_year) values (v_owner, 2025);

  -- The 900 of 2024 are history. The Tet bonus is for 2024 but came in 2025, so it is there to use.
  perform pg_temp.refused(format('insert into public.bonus_uses (user_id, used_date, amount_vnd, category, label) values (%L, ''2025-02-01'', 101, ''spending'', ''x'')', v_owner), 'bonus_balance');
  perform pg_temp.refused(format('insert into public.bonus_uses (user_id, used_date, amount_vnd, category, label) values (%L, ''2025-01-14'', 1, ''spending'', ''x'')', v_owner), 'bonus_balance');
  perform pg_temp.refused(format('insert into public.bonus_uses (user_id, used_date, amount_vnd, category, label) values (%L, ''2024-12-31'', 1, ''spending'', ''x'')', v_owner), 'bonus_start');
  insert into public.bonus_uses (user_id, used_date, amount_vnd, category, label) values (v_owner, '2025-07-01', 120, 'spending', 'Trip');
  perform pg_temp.settle();
  -- 30 are left at the end, but 100 came in by February and 120 went in July: 30 is the most February can take.
  perform pg_temp.refused(format('insert into public.bonus_uses (user_id, used_date, amount_vnd, category, label) values (%L, ''2025-02-01'', 31, ''gift'', ''x'')', v_owner), 'bonus_balance');

  -- Correcting the past is judged on every later day, and deletes nothing by itself.
  perform pg_temp.refused(format('update public.bonuses set amount_vnd = 69 where bonus_id = %L', v_first), 'bonus_balance');
  perform pg_temp.refused(format('update public.bonuses set received_date = ''2025-08-01'' where bonus_id = %L', v_first), 'bonus_balance');
  perform pg_temp.refused(format('delete from public.bonuses where bonus_id = %L', v_bonus), 'bonus_balance');
  perform pg_temp.refused('update public.bonus_tracking set start_year = 2026', 'bonus_start');
  perform pg_temp.refused('delete from public.bonus_tracking', 'bonus_start');
  update public.bonus_tracking set opening_balance_vnd = 20; perform pg_temp.settle();
  delete from public.bonuses where bonus_id = v_first and false;
  update public.bonuses set amount_vnd = 50 where bonus_id = v_first; perform pg_temp.settle();
  update public.bonuses set amount_vnd = 100 where bonus_id = v_first;
  update public.bonus_tracking set opening_balance_vnd = 0;
  delete from public.bonus_uses;
  perform pg_temp.settle();

  -- ── a purchase made with it ──
  v_row := public.record_from_bonus('investment_transactions', jsonb_build_object('user_id', v_owner, 'asset_type', 'bank', 'transaction_type', 'investment', 'amount_vnd', 20, 'investment_date', '2025-03-01', 'interest_rate', 6, 'expiry_date', '2026-03-01'), 20);
  perform pg_temp.settle();
  v_tx := (v_row->>'transaction_id')::uuid;
  if (v_row->>'currency') is null or pg_temp.used(v_tx) <> 20 then raise exception 'the purchase and its use go in together'; end if;
  select count(*) into v_n from public.investment_transactions where user_id = v_owner;
  if v_n <> 1 then raise exception 'one purchase, one row'; end if;
  -- Too much of it: neither goes in.
  perform pg_temp.refused(format('select public.record_from_bonus(''investment_transactions'', %L, 500)', jsonb_build_object('user_id', v_owner, 'asset_type', 'bank', 'transaction_type', 'investment', 'amount_vnd', 500, 'investment_date', '2025-03-01')), 'bonus_balance');
  select count(*) into v_n from public.investment_transactions where user_id = v_owner;
  if v_n <> 1 then raise exception 'a refused use leaves no purchase'; end if;
  perform pg_temp.refused(format('select public.record_from_bonus(''investment_transactions'', %L, 11)', jsonb_build_object('user_id', v_owner, 'asset_type', 'bank', 'transaction_type', 'investment', 'amount_vnd', 10, 'investment_date', '2025-03-01')), 'bonus_part');
  perform pg_temp.refused(format('insert into public.bonus_uses (user_id, used_date, amount_vnd, category, transaction_id) values (%L, ''2025-03-01'', 1, ''savings'', %L)', v_owner, v_tx), 'bonus_part');

  -- 20 → 15 gives 5 back, once; up again, the extra is other money; the day goes along.
  update public.investment_transactions set amount_vnd = 15 where transaction_id = v_tx; perform pg_temp.settle();
  if pg_temp.used(v_tx) <> 15 then raise exception 'a smaller purchase gives the rest back'; end if;
  update public.investment_transactions set amount_vnd = 40, investment_date = '2025-04-01' where transaction_id = v_tx; perform pg_temp.settle();
  if pg_temp.used(v_tx) <> 15 then raise exception 'a bonus is not spent unasked'; end if;
  if (select used_date from public.bonus_uses where transaction_id = v_tx) <> '2025-04-01' then raise exception 'the use is on the day of the purchase'; end if;
  perform pg_temp.refused(format('update public.investment_transactions set investment_date = ''2025-01-10'' where transaction_id = %L', v_tx), 'bonus_balance');
  -- Paid partly: what the part would be is the user's to say.
  perform pg_temp.refused(format('update public.investment_transactions set amount_vnd = 14 where transaction_id = %L', v_tx), 'bonus_part');

  -- Going into its next term, the deposit keeps its use as it was.
  perform public.renew_term_deposit(v_tx, 12, 6, '2026-06-01', '2025-09-01', 1); perform pg_temp.settle();
  if pg_temp.used(v_tx) <> 15 or (select used_date from public.bonus_uses where transaction_id = v_tx) <> '2025-04-01' then raise exception 'a renewal is not a correction'; end if;
  if exists (select 1 from public.bonus_linkable() where source_id = v_tx) then raise exception 'a rolled deposit is not offered'; end if;
  delete from public.investment_transactions where transaction_id = v_tx or renewed_from_transaction_id = v_tx; perform pg_temp.settle();
  if exists (select 1 from public.bonus_uses) then raise exception 'deleting the purchase gives its part back'; end if;

  -- ── linking one already there ──
  insert into public.investment_transactions (user_id, asset_type, transaction_type, amount_vnd, investment_date, notes) values (v_owner, 'bank', 'investment', 30, '2025-05-01', 'Mine') returning transaction_id into v_part;
  select linked_vnd into v_n from public.bonus_linkable() where source_id = v_part and category = 'savings' and name = 'Mine' and amount_vnd = 30;
  if v_n is distinct from 0 then raise exception 'it is offered, with nothing linked yet'; end if;
  insert into public.bonus_uses (user_id, used_date, amount_vnd, category, transaction_id) values (v_owner, '2025-05-01', 20, 'savings', v_part); perform pg_temp.settle();
  perform pg_temp.refused(format('insert into public.bonus_uses (user_id, used_date, amount_vnd, category, transaction_id) values (%L, ''2025-05-01'', 11, ''savings'', %L)', v_owner, v_part), 'bonus_part');
  perform pg_temp.refused(format('insert into public.bonus_uses (user_id, used_date, amount_vnd, category, transaction_id) values (%L, ''2025-05-01'', 5, ''gold'', %L)', v_owner, v_part), 'bonus_source');
  -- Unlinking touches the purchase in nothing.
  delete from public.bonus_uses where transaction_id = v_part; perform pg_temp.settle();
  if (select amount_vnd from public.investment_transactions where transaction_id = v_part) <> 30 then raise exception 'the purchase stays'; end if;
  -- Money that came from another asset did not come from a bonus.
  insert into public.investment_transactions (user_id, asset_type, transaction_type, amount_vnd, investment_date, units, unit_price) values (v_owner, 'gold', 'investment', 100, '2025-05-02', 1, 100) returning transaction_id into v_tx;
  v_row := public.record_transfer(
    jsonb_build_object('asset_type', 'gold', 'parent_transaction_id', v_tx, 'investment_date', '2025-05-03', 'amount_vnd', 100, 'unit_price', 100, 'principal_withdrawn', 100, 'units_withdrawn', 1),
    jsonb_build_object('asset_type', 'bank', 'amount_vnd', 100));
  v_moved := (v_row->>'purchase_id')::uuid;
  if exists (select 1 from public.bonus_linkable() where source_id = v_moved) then raise exception 'a move is not offered'; end if;
  perform pg_temp.refused(format('insert into public.bonus_uses (user_id, used_date, amount_vnd, category, transaction_id) values (%L, ''2025-06-02'', 5, ''savings'', %L)', v_owner, v_moved), 'bonus_source');

  -- ── a book rolled into one deposit ──
  v_book := gen_random_uuid();
  insert into public.investment_transactions (transaction_id, user_id, asset_type, transaction_type, amount_vnd, investment_date, expiry_date, interest_rate, deposit_group_id) values (v_book, v_owner, 'bank', 'investment', 10, '2025-05-10', '2025-12-10', 5, v_book);
  insert into public.investment_transactions (user_id, asset_type, transaction_type, amount_vnd, investment_date, expiry_date, interest_rate, deposit_group_id) values (v_owner, 'bank', 'investment', 7, '2025-06-10', '2025-12-10', 5, v_book) returning transaction_id into v_tranche;
  insert into public.bonus_uses (user_id, used_date, amount_vnd, category, transaction_id) values (v_owner, '2025-06-10', 7, 'savings', v_tranche); perform pg_temp.settle();
  perform public.collapse_accumulating_book(v_book, 18, 5, '2026-12-10', '2025-12-10', array[v_book, v_tranche], array[1, 0]::bigint[]); perform pg_temp.settle();
  if pg_temp.used(v_book) <> 7 then raise exception 'a tranche rolled into the book was not handed back'; end if;

  -- ── a debt ──
  insert into public.debts (user_id, debt_name, kind, principal_vnd, interest_method, annual_rate_pct, term_months, monthly_payment_vnd, first_due_date)
    values (v_owner, 'Loan', 'loan', 1000, 'reducing', 12, 12, 89, '2025-02-01') returning debt_id into v_debt;
  v_row := public.record_from_bonus('debt_payments', jsonb_build_object('debt_id', v_debt, 'paid_date', '2025-06-20', 'amount_vnd', 10), 10); perform pg_temp.settle();
  v_pay := (v_row->>'payment_id')::uuid;
  if (select category from public.bonus_uses where payment_id = v_pay) <> 'debt' then raise exception 'the payment is the use'; end if;
  update public.debt_payments set amount_vnd = 8 where payment_id = v_pay; perform pg_temp.settle();
  if pg_temp.used(v_pay) <> 8 then raise exception 'a smaller payment gives the rest back'; end if;
  update public.debt_payments set amount_vnd = 12 where payment_id = v_pay; perform pg_temp.settle();
  perform pg_temp.refused(format('update public.debt_payments set amount_vnd = 7 where payment_id = %L', v_pay), 'bonus_part');

  -- ── someone else ──
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  if exists (select 1 from public.bonus_uses) or exists (select 1 from public.bonus_tracking) or exists (select 1 from public.bonus_linkable()) then raise exception 'nobody sees another user''s money'; end if;
  insert into public.bonus_tracking (user_id, start_year, opening_balance_vnd) values (v_other, 2025, 100);
  perform pg_temp.refused(format('insert into public.bonus_uses (user_id, used_date, amount_vnd, category, transaction_id) values (%L, ''2025-06-01'', 5, ''savings'', %L)', v_other, v_part), 'bonus_source');
  perform pg_temp.refused(format('insert into public.bonus_uses (user_id, used_date, amount_vnd, category, payment_id) values (%L, ''2025-06-20'', 1, ''debt'', %L)', v_other, v_pay), 'bonus_source');
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  delete from public.debts where debt_id = v_debt; perform pg_temp.settle();
  if pg_temp.used(v_pay) <> 0 then raise exception 'a debt deleted gives its payments'' part back'; end if;

  -- ── a year's total ──
  perform pg_temp.refused('select public.set_bonus_year_total(2024, 1500, null)', 'bonus_year: ');
  perform pg_temp.refused('select public.set_bonus_year_total(2024, 999, null, true)', 'bonus_year_total');
  perform public.set_bonus_year_total(2024, 1500, 'about', true); perform pg_temp.settle();
  if exists (select 1 from public.bonuses where bonus_year = 2024 and not in_year_total) or exists (select 1 from public.bonuses where bonus_year = 2025 and in_year_total) then raise exception 'the bonuses of that year, and only those, are in it'; end if;
  perform pg_temp.refused('update public.bonuses set amount_vnd = 2000 where name = ''Old''', 'bonus_year_total');
  perform public.set_bonus_year_total(2024, 1600, null); perform pg_temp.settle();
  update public.bonuses set bonus_year = 2025 where name = 'Old';
  if (select in_year_total from public.bonuses where name = 'Old') then raise exception 'there is no total there to be in'; end if;
  delete from public.bonus_year_totals where bonus_year = 2024;
  if exists (select 1 from public.bonuses where in_year_total) then raise exception 'without its total a year is its bonuses'; end if;

  reset role;
  delete from auth.users where id = v_owner; perform pg_temp.settle();
  if exists (select 1 from public.bonus_uses where user_id = v_owner) then raise exception 'nothing is left behind'; end if;
end $$;

rollback;
