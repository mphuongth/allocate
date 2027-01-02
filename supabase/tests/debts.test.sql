-- Debts and installment payments (20261208000001).
--
-- A debt is a loan or an installment purchase: principal, a way of charging
-- interest, a term, the agreed monthly payment and the first due date. Each
-- payment the user records is a row in debt_payments; what is still owed is
-- derived from those rows in lib/debts, never stored, so the two can't drift.
--
-- What the database has to hold, because the route can't for rows that exist:
--
--   1. The shape of a debt is sane: positive principal and payment, a term of
--      1..600 months, a known kind and interest method, a rate in 0..100.
--   2. The rate agrees with the method. 'none' means 0 %, and the two interest
--      methods mean a positive rate — a 'reducing' loan at 0 % is a 'none' loan
--      described two ways, and the math downstream would pick one at random.
--   3. A payment is a positive amount on a real debt, and it goes with its debt.
--   4. Each user sees and writes only their own debts and payments — checked as
--      `authenticated`, the role a browser request actually runs as.
--
-- Runs against the local stack in a rolled-back transaction. Run via
-- `npm run test:db`.

begin;

do $$
declare
  v_owner    uuid := gen_random_uuid();
  v_intruder uuid := gen_random_uuid();
  v_loan     uuid;
  v_phone    uuid;
  v_seen     int;
  v_failed   boolean;
begin
  insert into auth.users (id, email) values (v_owner, 'debt-owner@test.invalid');
  insert into auth.users (id, email) values (v_intruder, 'debt-intruder@test.invalid');

  -- ── A bank loan at a reducing-balance rate, and a 0 % phone ────────────────
  insert into public.debts (user_id, debt_name, kind, lender, principal_vnd, interest_method,
                            annual_rate_pct, term_months, monthly_payment_vnd, first_due_date)
  values (v_owner, 'Vay mua xe', 'loan', 'VCB', 300000000, 'reducing', 9.5, 36, 9610000, '2026-12-15')
  returning debt_id into v_loan;

  insert into public.debts (user_id, debt_name, kind, principal_vnd, interest_method,
                            term_months, monthly_payment_vnd, first_due_date)
  values (v_owner, 'iPhone', 'installment', 24000000, 'none', 12, 2000000, '2027-01-05')
  returning debt_id into v_phone;

  if (select annual_rate_pct from public.debts where debt_id = v_phone) <> 0 then
    raise exception 'a debt with no rate given must default to 0 %%';
  end if;

  -- ── The shape of a debt ────────────────────────────────────────────────────
  v_failed := false;
  begin
    insert into public.debts (user_id, debt_name, kind, principal_vnd, interest_method,
                              term_months, monthly_payment_vnd, first_due_date)
    values (v_owner, 'x', 'loan', 0, 'none', 12, 1000, '2027-01-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a zero principal must be refused'; end if;

  v_failed := false;
  begin
    insert into public.debts (user_id, debt_name, kind, principal_vnd, interest_method,
                              term_months, monthly_payment_vnd, first_due_date)
    values (v_owner, 'x', 'loan', 1000, 'none', 12, 0, '2027-01-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a zero monthly payment must be refused'; end if;

  v_failed := false;
  begin
    insert into public.debts (user_id, debt_name, kind, principal_vnd, interest_method,
                              term_months, monthly_payment_vnd, first_due_date)
    values (v_owner, 'x', 'loan', 1000, 'none', 0, 1000, '2027-01-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a zero-month term must be refused'; end if;

  v_failed := false;
  begin
    insert into public.debts (user_id, debt_name, kind, principal_vnd, interest_method,
                              term_months, monthly_payment_vnd, first_due_date)
    values (v_owner, 'x', 'loan', 1000, 'none', 601, 1000, '2027-01-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a term over 600 months must be refused'; end if;

  v_failed := false;
  begin
    insert into public.debts (user_id, debt_name, kind, principal_vnd, interest_method,
                              term_months, monthly_payment_vnd, first_due_date)
    values (v_owner, 'x', 'mortgage', 1000, 'none', 12, 1000, '2027-01-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'an unknown kind must be refused'; end if;

  v_failed := false;
  begin
    insert into public.debts (user_id, debt_name, kind, principal_vnd, interest_method,
                              annual_rate_pct, term_months, monthly_payment_vnd, first_due_date)
    values (v_owner, 'x', 'loan', 1000, 'compound', 5, 12, 1000, '2027-01-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'an unknown interest method must be refused'; end if;

  v_failed := false;
  begin
    insert into public.debts (user_id, debt_name, kind, principal_vnd, interest_method,
                              term_months, monthly_payment_vnd, first_due_date)
    values (v_owner, '   ', 'loan', 1000, 'none', 12, 1000, '2027-01-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a blank name must be refused'; end if;

  -- ── The rate agrees with the method ────────────────────────────────────────
  v_failed := false;
  begin
    insert into public.debts (user_id, debt_name, kind, principal_vnd, interest_method,
                              annual_rate_pct, term_months, monthly_payment_vnd, first_due_date)
    values (v_owner, 'x', 'loan', 1000, 'none', 5, 12, 1000, '2027-01-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a no-interest debt with a rate must be refused'; end if;

  v_failed := false;
  begin
    insert into public.debts (user_id, debt_name, kind, principal_vnd, interest_method,
                              annual_rate_pct, term_months, monthly_payment_vnd, first_due_date)
    values (v_owner, 'x', 'loan', 1000, 'reducing', 0, 12, 1000, '2027-01-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a reducing-balance debt at 0 %% must be refused'; end if;

  v_failed := false;
  begin
    insert into public.debts (user_id, debt_name, kind, principal_vnd, interest_method,
                              annual_rate_pct, term_months, monthly_payment_vnd, first_due_date)
    values (v_owner, 'x', 'loan', 1000, 'flat', 0, 12, 1000, '2027-01-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a flat-rate debt at 0 %% must be refused'; end if;

  v_failed := false;
  begin
    insert into public.debts (user_id, debt_name, kind, principal_vnd, interest_method,
                              annual_rate_pct, term_months, monthly_payment_vnd, first_due_date)
    values (v_owner, 'x', 'loan', 1000, 'flat', 101, 12, 1000, '2027-01-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a rate over 100 %% must be refused'; end if;

  -- ── Payments ───────────────────────────────────────────────────────────────
  insert into public.debt_payments (debt_id, paid_date, amount_vnd) values (v_loan, '2026-12-15', 9610000);

  v_failed := false;
  begin
    insert into public.debt_payments (debt_id, paid_date, amount_vnd) values (v_loan, '2027-01-15', 0);
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a zero payment must be refused'; end if;

  v_failed := false;
  begin
    insert into public.debt_payments (debt_id, paid_date, amount_vnd) values (gen_random_uuid(), '2027-01-15', 1000);
  exception when foreign_key_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a payment on a debt that does not exist must be refused'; end if;

  -- ── Each user sees and writes only their own ───────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner::text)::text, true);
  begin
    set local role authenticated;

    insert into public.debt_payments (debt_id, paid_date, amount_vnd) values (v_phone, '2027-01-05', 2000000);
    update public.debt_payments set amount_vnd = 2100000 where debt_id = v_phone;
    update public.debts set monthly_payment_vnd = 2100000 where debt_id = v_phone;

    select count(*) into v_seen from public.debt_payments where debt_id in (v_loan, v_phone);
    if v_seen <> 2 then
      raise exception 'the owner must see both payments, saw %', v_seen;
    end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);

  perform set_config('request.jwt.claims', json_build_object('sub', v_intruder::text)::text, true);
  begin
    set local role authenticated;

    select count(*) into v_seen from public.debts where user_id = v_owner;
    if v_seen <> 0 then
      raise exception 'a foreign debt must not be readable, saw % row(s)', v_seen;
    end if;
    select count(*) into v_seen from public.debt_payments where debt_id = v_loan;
    if v_seen <> 0 then
      raise exception 'a foreign debt''s payments must not be readable, saw % row(s)', v_seen;
    end if;

    -- Writing a payment onto someone else's debt is refused by RLS.
    v_failed := false;
    begin
      insert into public.debt_payments (debt_id, paid_date, amount_vnd) values (v_loan, '2027-01-15', 1);
    exception when insufficient_privilege then v_failed := true;
    end;
    if not v_failed then raise exception 'a payment on a foreign debt must be refused'; end if;

    -- ...as is creating a debt in someone else's name.
    v_failed := false;
    begin
      insert into public.debts (user_id, debt_name, kind, principal_vnd, interest_method,
                                term_months, monthly_payment_vnd, first_due_date)
      values (v_owner, 'x', 'loan', 1000, 'none', 12, 1000, '2027-01-01');
    exception when insufficient_privilege then v_failed := true;
    end;
    if not v_failed then raise exception 'a debt in someone else''s name must be refused'; end if;

    -- Updates and deletes of foreign rows silently touch nothing.
    update public.debts set principal_vnd = 1 where debt_id = v_loan;
    delete from public.debt_payments where debt_id = v_loan;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);

  if (select principal_vnd from public.debts where debt_id = v_loan) <> 300000000 then
    raise exception 'a foreign update must not change the debt';
  end if;
  if not exists (select 1 from public.debt_payments where debt_id = v_loan) then
    raise exception 'a foreign delete must not remove the payment';
  end if;

  -- ── What a payment is (20270103000001) ─────────────────────────────────────
  if not exists (select 1 from public.debt_payments where debt_id = v_loan and kind is null and not closes_period) then
    raise exception 'a payment recorded without a kind must keep none';
  end if;
  insert into public.debt_payments (debt_id, paid_date, amount_vnd, kind, interest_vnd, closes_period)
    values (v_loan, '2027-03-15', 1000000, 'installment', 1000000, true);
  declare
    v_bad text;
  begin
    foreach v_bad in array array[
      $q$'fee', null, false$q$, $q$'installment', 1000001, false$q$, $q$'installment', -1, false$q$,
      $q$'extra_principal', null, true$q$, $q$null, null, true$q$]
    loop
      v_failed := false;
      begin
        execute format('insert into public.debt_payments (debt_id, paid_date, amount_vnd, kind, interest_vnd, closes_period) values (%L, ''2027-03-16'', 1000000, %s)', v_loan, v_bad);
      exception when check_violation then v_failed := true;
      end;
      if not v_failed then raise exception 'a payment of shape % must be refused', v_bad; end if;
    end loop;
  end;

  -- ── A payment goes with its debt ───────────────────────────────────────────
  delete from public.debts where debt_id = v_loan;
  if exists (select 1 from public.debt_payments where debt_id = v_loan) then
    raise exception 'deleting a debt must delete its payments';
  end if;

  -- ── And the account takes its debts with it ────────────────────────────────
  delete from auth.users where id = v_owner;
  if exists (select 1 from public.debts where user_id = v_owner) then
    raise exception 'deleting the account must delete its debts';
  end if;

  raise notice 'debts: ok';
end $$;

rollback;
