-- Loans given and their receipts (20261213000001, 20261229000002).
--
-- What the database has to hold, because the route can't for rows that exist:
--
--   1. The shape of a loan is sane: a borrower, positive principal, a rate in
--      0..100, a term of 1..600 months.
--   2. The total to get back is at least the principal — the principal share of
--      every receipt is principal / total, which must not exceed 1.
--   3. A receipt is a positive amount on a real loan, and it goes with its loan.
--   4. Each user sees and writes only their own loans and receipts — checked as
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
  v_family   uuid;
  v_seen     int;
  v_failed   boolean;
begin
  insert into auth.users (id, email) values (v_owner, 'lender-owner@test.invalid');
  insert into auth.users (id, email) values (v_intruder, 'lender-intruder@test.invalid');

  -- ── 100m to a friend at 10 %, and an interest-free loan to family ──────────
  insert into public.loans_given (user_id, borrower_name, principal_vnd, annual_rate_pct,
                                  term_months, total_due_vnd, lent_date)
  values (v_owner, 'Nam', 100000000, 10, 12, 110000000, '2026-12-13')
  returning loan_id into v_loan;

  insert into public.loans_given (user_id, borrower_name, principal_vnd, term_months, total_due_vnd, lent_date)
  values (v_owner, 'Em gái', 20000000, 6, 20000000, '2026-12-01')
  returning loan_id into v_family;

  if (select annual_rate_pct from public.loans_given where loan_id = v_family) <> 0 then
    raise exception 'a loan with no rate given must default to 0 %%';
  end if;

  -- ── The shape of a loan ────────────────────────────────────────────────────
  v_failed := false;
  begin
    insert into public.loans_given (user_id, borrower_name, principal_vnd, term_months, total_due_vnd, lent_date)
    values (v_owner, '   ', 1000, 12, 1000, '2026-12-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a blank borrower must be refused'; end if;

  v_failed := false;
  begin
    insert into public.loans_given (user_id, borrower_name, principal_vnd, term_months, total_due_vnd, lent_date)
    values (v_owner, 'x', 0, 12, 0, '2026-12-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a zero principal must be refused'; end if;

  v_failed := false;
  begin
    insert into public.loans_given (user_id, borrower_name, principal_vnd, annual_rate_pct, term_months, total_due_vnd, lent_date)
    values (v_owner, 'x', 1000, 101, 12, 2000, '2026-12-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a rate over 100 %% must be refused'; end if;

  v_failed := false;
  begin
    insert into public.loans_given (user_id, borrower_name, principal_vnd, annual_rate_pct, term_months, total_due_vnd, lent_date)
    values (v_owner, 'x', 1000, -1, 12, 1000, '2026-12-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a negative rate must be refused'; end if;

  v_failed := false;
  begin
    insert into public.loans_given (user_id, borrower_name, principal_vnd, term_months, total_due_vnd, lent_date)
    values (v_owner, 'x', 1000, 0, 1000, '2026-12-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a zero-month term must be refused'; end if;

  v_failed := false;
  begin
    insert into public.loans_given (user_id, borrower_name, principal_vnd, term_months, total_due_vnd, lent_date)
    values (v_owner, 'x', 1000, 601, 1000, '2026-12-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a term over 600 months must be refused'; end if;

  -- ── The total covers the principal ─────────────────────────────────────────
  v_failed := false;
  begin
    insert into public.loans_given (user_id, borrower_name, principal_vnd, term_months, total_due_vnd, lent_date)
    values (v_owner, 'x', 1000, 12, 999, '2026-12-01');
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a total below the principal must be refused'; end if;

  -- ── Receipts ───────────────────────────────────────────────────────────────
  insert into public.loan_receipts (loan_id, received_date, amount_vnd) values (v_loan, '2027-01-10', 11000000);

  v_failed := false;
  begin
    insert into public.loan_receipts (loan_id, received_date, amount_vnd) values (v_loan, '2027-01-11', 0);
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a zero receipt must be refused'; end if;

  v_failed := false;
  begin
    insert into public.loan_receipts (loan_id, received_date, amount_vnd) values (gen_random_uuid(), '2027-01-11', 1000);
  exception when foreign_key_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'a receipt on a loan that does not exist must be refused'; end if;

  -- The principal part is fixed with the receipt and can't exceed it (20261229000002).
  v_failed := false;
  begin
    insert into public.loan_receipts (loan_id, received_date, amount_vnd, principal_vnd) values (v_loan, '2027-01-11', 1000, 1001);
  exception when check_violation then v_failed := true;
  end;
  if not v_failed then raise exception 'principal above the receipt must be refused'; end if;
  update public.loan_receipts set principal_vnd = 10000000 where loan_id = v_loan;
  update public.loans_given set term_months = 13, total_due_vnd = 110750000 where loan_id = v_loan;
  if (select principal_vnd from public.loan_receipts where loan_id = v_loan) <> 10000000 then
    raise exception 'extending a loan must leave the recorded split alone';
  end if;

  -- ── Each user sees and writes only their own ───────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner::text)::text, true);
  begin
    set local role authenticated;

    insert into public.loan_receipts (loan_id, received_date, amount_vnd) values (v_family, '2026-12-10', 5000000);
    update public.loan_receipts set amount_vnd = 6000000 where loan_id = v_family;
    update public.loans_given set term_months = 9 where loan_id = v_family;

    select count(*) into v_seen from public.loan_receipts where loan_id in (v_loan, v_family);
    if v_seen <> 2 then
      raise exception 'the owner must see both receipts, saw %', v_seen;
    end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);

  perform set_config('request.jwt.claims', json_build_object('sub', v_intruder::text)::text, true);
  begin
    set local role authenticated;

    select count(*) into v_seen from public.loans_given where user_id = v_owner;
    if v_seen <> 0 then
      raise exception 'a foreign loan must not be readable, saw % row(s)', v_seen;
    end if;
    select count(*) into v_seen from public.loan_receipts where loan_id = v_loan;
    if v_seen <> 0 then
      raise exception 'a foreign loan''s receipts must not be readable, saw % row(s)', v_seen;
    end if;

    v_failed := false;
    begin
      insert into public.loan_receipts (loan_id, received_date, amount_vnd) values (v_loan, '2027-01-15', 1);
    exception when insufficient_privilege then v_failed := true;
    end;
    if not v_failed then raise exception 'a receipt on a foreign loan must be refused'; end if;

    v_failed := false;
    begin
      insert into public.loans_given (user_id, borrower_name, principal_vnd, term_months, total_due_vnd, lent_date)
      values (v_owner, 'x', 1000, 12, 1000, '2026-12-01');
    exception when insufficient_privilege then v_failed := true;
    end;
    if not v_failed then raise exception 'a loan in someone else''s name must be refused'; end if;

    -- Updates and deletes of foreign rows silently touch nothing.
    update public.loans_given set principal_vnd = 1 where loan_id = v_loan;
    delete from public.loan_receipts where loan_id = v_loan;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);

  if (select principal_vnd from public.loans_given where loan_id = v_loan) <> 100000000 then
    raise exception 'a foreign update must not change the loan';
  end if;
  if not exists (select 1 from public.loan_receipts where loan_id = v_loan) then
    raise exception 'a foreign delete must not remove the receipt';
  end if;

  -- ── A receipt goes with its loan ───────────────────────────────────────────
  delete from public.loans_given where loan_id = v_loan;
  if exists (select 1 from public.loan_receipts where loan_id = v_loan) then
    raise exception 'deleting a loan must delete its receipts';
  end if;

  -- ── And the account takes its loans with it ────────────────────────────────
  delete from auth.users where id = v_owner;
  if exists (select 1 from public.loans_given where user_id = v_owner) then
    raise exception 'deleting the account must delete its loans';
  end if;

  raise notice 'loans_given: ok';
end $$;

rollback;
