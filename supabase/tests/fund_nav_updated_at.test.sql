-- Covers 20261222000002_fund_nav_updated_at.sql: funds.nav_updated_at says when
-- the PRICE was set, so it moves with the price and with nothing else (#829).
--
-- Runs against the local stack; everything happens inside a transaction that is
-- rolled back, so it mutates nothing. Any failed assertion RAISEs and, under
-- `psql -v ON_ERROR_STOP=1`, exits non-zero. Run via `npm run test:db`.

begin;

do $$
declare
  v_user uuid;
  v_fund uuid;
  v_old  constant timestamptz := timestamptz '2020-01-01';
  v_at   timestamptz;
begin
  insert into auth.users (id, email)
    values (gen_random_uuid(), 'nav-updated-at@test.invalid') returning id into v_user;

  -- disable_fund_dca is security invoker and filters on auth.uid().
  perform set_config('request.jwt.claims', json_build_object('sub', v_user::text)::text, true);

  -- A new fund's price is as fresh as the fund.
  insert into funds (user_id, name, code, fund_type, nav)
    values (v_user, 'Aged Fund', 'AGED', 'equity', 10000)
    returning id, nav_updated_at into v_fund, v_at;
  if v_at is distinct from now() then
    raise exception 'a new fund must be stamped now, got %', v_at;
  end if;

  -- An explicit stamp is stored as given — how a refresh that came back with the
  -- same price still counts as fresh.
  update funds set nav = 10000, nav_updated_at = v_old where id = v_fund;
  select nav_updated_at into v_at from funds where id = v_fund;
  if v_at is distinct from v_old then
    raise exception 'an explicit nav_updated_at must be kept, got %', v_at;
  end if;

  -- DCA and name edits, including ones that send the unchanged price back.
  update funds set is_dca = true, dca_monthly_amount_vnd = 1000000 where id = v_fund;
  update funds set nav = 10000.00001, dca_monthly_amount_vnd = 2000000 where id = v_fund;
  update funds set name = 'Renamed Fund' where id = v_fund;
  perform public.disable_fund_dca(v_fund, 'Renamed Fund', 'AGED', 'equity', 10000, null::boolean);
  select nav_updated_at into v_at from funds where id = v_fund;
  if v_at is distinct from v_old then
    raise exception 'editing DCA or the name must not freshen the price, got %', v_at;
  end if;

  -- A new price is stamped by the database, whichever path wrote it.
  update funds set nav = 10500 where id = v_fund;
  select nav_updated_at into v_at from funds where id = v_fund;
  if v_at is distinct from now() then
    raise exception 'a new price must be stamped now, got %', v_at;
  end if;

  update funds set nav_updated_at = v_old where id = v_fund;
  perform public.disable_fund_dca(v_fund, 'Renamed Fund', 'AGED', 'equity', 11000, null::boolean);
  select nav_updated_at into v_at from funds where id = v_fund;
  if v_at is distinct from now() then
    raise exception 'a new price sent through disable_fund_dca must be stamped, got %', v_at;
  end if;

  -- The backfill holds funds_updated_at off; it must be back on afterwards.
  if not exists (
    select 1
      from pg_trigger t join pg_class c on c.oid = t.tgrelid
     where c.relname = 'funds' and t.tgname = 'funds_updated_at' and t.tgenabled = 'O'
  ) then
    raise exception 'funds_updated_at must be enabled after the migration';
  end if;

  perform set_config('request.jwt.claims', '', true);

  raise notice 'fund_nav_updated_at.test.sql: OK';
end $$;

rollback;
