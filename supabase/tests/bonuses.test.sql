-- Bonuses (20270106000001): a row is sane, and each user reaches only their own,
-- checked as `authenticated`, the role a browser request runs as.
-- Runs in a rolled-back transaction, through `npm run test:db`.

begin;

do $$
declare
  v_owner    uuid := gen_random_uuid();
  v_intruder uuid := gen_random_uuid();
  v_bonus    uuid;
  v_n        int;
  v_failed   boolean;
  v_bad      text;
begin
  insert into auth.users (id, email) values (v_owner, 'bonus-owner@test.invalid'), (v_intruder, 'bonus-intruder@test.invalid');

  foreach v_bad in array array['''  '', 1000', '''x'', 0', '''x'', -5'] loop
    v_failed := false;
    begin
      execute format('insert into public.bonuses (user_id, name, amount_vnd, received_date, bonus_year) values (%L, %s, %L, 2026)', v_owner, v_bad, '2026-02-10');
    exception when check_violation then v_failed := true;
    end;
    if not v_failed then raise exception 'must be refused: %', v_bad; end if;
  end loop;

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.bonuses (user_id, name, amount_vnd, received_date, bonus_year)
    values (v_owner, 'Tet bonus', 20000000, '2026-02-10', 2026) returning bonus_id into v_bonus;
  update public.bonuses set amount_vnd = 21000000 where bonus_id = v_bonus;
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'the owner must be able to edit'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_intruder, 'role', 'authenticated')::text, true);
  select count(*) into v_n from public.bonuses;
  if v_n <> 0 then raise exception 'another user must see no bonus'; end if;
  update public.bonuses set amount_vnd = 1 where bonus_id = v_bonus;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'another user must not edit it'; end if;
  delete from public.bonuses where bonus_id = v_bonus;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'another user must not delete it'; end if;
  v_failed := false;
  begin
    insert into public.bonuses (user_id, name, amount_vnd, received_date, bonus_year) values (v_owner, 'x', 1000, '2026-02-10', 2026);
  exception when insufficient_privilege then v_failed := true;
  end;
  if not v_failed then raise exception 'nobody records a bonus for someone else'; end if;

  reset role;
  if (select amount_vnd from public.bonuses where bonus_id = v_bonus) <> 21000000 then raise exception 'the row must be as its owner left it'; end if;
end $$;

rollback;
