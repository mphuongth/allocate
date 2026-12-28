-- One move is undone whole (20270104000001). Run as the user (role authenticated) in a
-- rolled-back transaction. Run via `npm run test:db`.

begin;

do $$
declare
  v_user  uuid := gen_random_uuid();
  v_today date := public.business_today();
  v_a     uuid;
  v_b     uuid;
  v_dep   uuid;
  v_part  uuid;
  v_early jsonb;
  v_moves jsonb;
  v_sold  uuid;
  v_n     int;
  v_left  bigint;
  v_side  int;
  v_failed boolean;
begin
  insert into auth.users (id, email) values (v_user, 'undo-move@test.invalid');
  insert into public.funds (user_id, name, code, fund_type, nav) values (v_user, 'A', 'UMA', 'equity', 10000) returning id into v_a;
  insert into public.funds (user_id, name, code, fund_type, nav) values (v_user, 'B', 'UMB', 'equity', 20000) returning id into v_b;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  set local role authenticated;

  insert into public.investment_transactions (user_id, asset_type, transaction_type, investment_date, amount_vnd, interest_rate, expiry_date)
    values (v_user, 'bank', 'investment', v_today - 100, 7000000, 6, v_today - 1) returning transaction_id into v_dep;

  -- A purchase paid from the same deposit on another occasion is not part of the move.
  -- (One test is one transaction, so its clock is set apart by hand.)
  v_early := public.record_transfer(
    jsonb_build_object('asset_type', 'bank', 'parent_transaction_id', v_dep, 'investment_date', v_today, 'amount_vnd', 1000000, 'principal_withdrawn', 1000000),
    jsonb_build_object('asset_type', 'bank', 'amount_vnd', 1000000));
  update public.investment_transactions set created_at = created_at - interval '1 hour'
   where transaction_id in ((v_early ->> 'transaction_id')::uuid, (v_early ->> 'purchase_id')::uuid);

  -- Undone from either fund, everything the move wrote goes and nothing else does.
  for v_side in 0..1 loop
    v_moves := public.move_deposit_to_funds(v_dep, jsonb_build_array(
      jsonb_build_object('fund_id', v_a, 'received_vnd', 4400000, 'units', 440, 'unit_price', 10000),
      jsonb_build_object('fund_id', v_b, 'received_vnd', 1700000, 'units', 85, 'unit_price', 20000)), v_today);
    delete from public.investment_transactions where transaction_id = (v_moves -> v_side ->> 'purchase_id')::uuid;
    select count(*) into v_n from public.investment_transactions where user_id = v_user;
    select 7000000 - coalesce(sum(principal_withdrawn), 0) into v_left from public.investment_transactions where parent_transaction_id = v_dep;
    if v_n <> 3 or v_left <> 6000000 then raise exception 'FAIL: undone from leg %, % rows and % left', v_side, v_n, v_left; end if;
  end loop;

  -- A fund of the move sold since: refused from the other fund as well, and whole.
  v_moves := public.move_deposit_to_funds(v_dep, jsonb_build_array(
    jsonb_build_object('fund_id', v_a, 'received_vnd', 4400000, 'units', 440, 'unit_price', 10000),
    jsonb_build_object('fund_id', v_b, 'received_vnd', 1700000, 'units', 85, 'unit_price', 20000)), v_today);
  insert into public.investment_transactions (user_id, asset_type, transaction_type, fund_id, investment_date, amount_vnd, units_withdrawn, principal_withdrawn)
    values (v_user, 'fund', 'withdrawal', v_b, v_today, 200000, 10, 200000) returning transaction_id into v_sold;
  v_failed := false;
  begin
    delete from public.investment_transactions where transaction_id = (v_moves -> 0 ->> 'purchase_id')::uuid;
    set constraints all immediate;
  exception when check_violation then v_failed := true; end;
  set constraints all deferred;
  select count(*) into v_n from public.investment_transactions where user_id = v_user;
  if not v_failed or v_n <> 8 then raise exception 'FAIL: a move with a fund sold since was undone (% rows)', v_n; end if;
  -- That sale removed, it can be.
  delete from public.investment_transactions where transaction_id = v_sold;
  delete from public.investment_transactions where transaction_id = (v_moves -> 1 ->> 'purchase_id')::uuid;
  set constraints all immediate;
  set constraints all deferred;
  select count(*) into v_n from public.investment_transactions where user_id = v_user;
  if v_n <> 3 then raise exception 'FAIL: % rows left after the sale was removed', v_n; end if;

  -- A deposit renewed since keeps what left it during the closed cycle.
  reset role;
  insert into public.investment_transactions (user_id, asset_type, transaction_type, investment_date, amount_vnd, renewed_from_transaction_id)
    values (v_user, 'bank', 'investment', v_today, 7000000, v_dep) returning transaction_id into v_part;
  update public.investment_transactions set parent_transaction_id = v_part where transaction_id = (v_early ->> 'transaction_id')::uuid;
  set local role authenticated;
  v_failed := false;
  begin
    delete from public.investment_transactions where transaction_id = (v_early ->> 'purchase_id')::uuid;
  exception when check_violation then v_failed := sqlerrm like 'undo move: %'; end;
  if not v_failed then raise exception 'FAIL: money went back to a closed cycle'; end if;

  -- The account itself can always go.
  reset role;
  delete from auth.users where id = v_user;
  select count(*) into v_n from public.investment_transactions where user_id = v_user;
  if v_n <> 0 then raise exception 'FAIL: % rows survived the account', v_n; end if;

  raise notice 'PASS: a move is undone whole or not at all';
end $$;

rollback;
