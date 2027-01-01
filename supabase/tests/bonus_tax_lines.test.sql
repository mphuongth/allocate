-- Tax lines of a bonus (20270107000001): a line is sane, each user reaches only the
-- lines of their own bonuses, and a deleted bonus takes its lines with it.
-- Runs in a rolled-back transaction, through `npm run test:db`.

begin;

do $$
declare
  v_owner    uuid := gen_random_uuid();
  v_intruder uuid := gen_random_uuid();
  v_bonus    uuid;
  v_other    uuid;
  v_line     uuid;
  v_n        int;
  v_failed   boolean;
  v_bad      text;
begin
  insert into auth.users (id, email) values (v_owner, 'tax-owner@test.invalid'), (v_intruder, 'tax-intruder@test.invalid');
  insert into public.bonuses (user_id, name, amount_vnd, received_date, bonus_year)
    values (v_intruder, 'Other', 1000000, '2026-02-10', 2026) returning bonus_id into v_other;

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  set local role authenticated;

  insert into public.bonuses (user_id, name, amount_vnd, received_date, bonus_year)
    values (v_owner, 'Tet bonus', 60000000, '2026-02-10', 2026) returning bonus_id into v_bonus;
  if (select tax_at_receipt || '/' || tax_settled from public.bonuses where bonus_id = v_bonus) <> 'unknown/false' then
    raise exception 'a bonus nobody classified must read as unknown and not final';
  end if;

  foreach v_bad in array array['''deduction'', 0', '''deduction'', -5', '''refund'', null', '''received'', 1000'] loop
    v_failed := false;
    begin
      execute format('insert into public.bonus_tax_lines (bonus_id, line_date, kind, amount_vnd) values (%L, %L, %s)', v_bonus, '2026-03-05', v_bad);
    exception when check_violation or not_null_violation then v_failed := true;
    end;
    if not v_failed then raise exception 'must be refused: %', v_bad; end if;
  end loop;

  insert into public.bonus_tax_lines (bonus_id, line_date, kind, amount_vnd)
    values (v_bonus, '2026-03-05', 'deduction', 15000000) returning line_id into v_line;
  insert into public.bonus_tax_lines (bonus_id, line_date, kind, amount_vnd)
    values (v_bonus, '2026-04-05', 'deduction', 10000000), (v_bonus, '2028-04-15', 'refund', 10000000);

  v_failed := false;
  begin
    insert into public.bonus_tax_lines (bonus_id, line_date, kind, amount_vnd) values (v_other, '2026-03-05', 'deduction', 1000);
  exception when insufficient_privilege then v_failed := true;
  end;
  if not v_failed then raise exception 'no line on someone else''s bonus'; end if;
  v_failed := false;
  begin
    update public.bonus_tax_lines set bonus_id = v_other where line_id = v_line;
  exception when insufficient_privilege then v_failed := true;
  end;
  if not v_failed then raise exception 'no line may move to someone else''s bonus'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_intruder, 'role', 'authenticated')::text, true);
  select count(*) into v_n from public.bonus_tax_lines;
  if v_n <> 0 then raise exception 'another user must see no line'; end if;
  update public.bonus_tax_lines set amount_vnd = 1 where line_id = v_line;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'another user must not edit a line'; end if;
  delete from public.bonus_tax_lines where line_id = v_line;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'another user must not delete a line'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  select count(*) into v_n from public.bonus_tax_lines where bonus_id = v_bonus;
  if v_n <> 3 then raise exception 'the three lines must be as their owner left them'; end if;
  delete from public.bonuses where bonus_id = v_bonus;
  reset role;
  if exists (select 1 from public.bonus_tax_lines where bonus_id = v_bonus) then raise exception 'a deleted bonus takes its lines with it'; end if;
end $$;

rollback;
