-- Covers 20261224000001_insurance_payment_marked_at.sql: the moment a premium was
-- marked paid is stored apart from the payment day, stays unknown for a payment
-- that never recorded one, and is not moved by an edit (#907).
--
-- Runs against the local stack; everything happens inside a transaction that is
-- rolled back, so it mutates nothing. Any failed assertion RAISEs and, under
-- `psql -v ON_ERROR_STOP=1`, exits non-zero. Run via `npm run test:db`.

begin;

do $$
declare
  v_user   uuid;
  v_other  uuid;
  v_member uuid;
  v_marked constant timestamptz := timestamptz '2026-12-22 03:00:00+00';
  v_at     timestamptz;
  v_count  integer;
begin
  insert into auth.users (id, email)
    values (gen_random_uuid(), 'insurance-marked-at@test.invalid') returning id into v_user;
  insert into auth.users (id, email)
    values (gen_random_uuid(), 'insurance-marked-at-other@test.invalid') returning id into v_other;

  -- What the previous release writes: a payment day and no instant.
  insert into insurance_members (user_id, member_name, relationship, annual_payment_vnd, payment_date, last_payment_date)
    values (v_user, 'Minh', 'Self', 12000000, '2027-12-22', '2026-12-22')
    returning member_id, last_payment_marked_at into v_member, v_at;
  if v_at is not null then
    raise exception 'an unrecorded instant must stay unknown, got %', v_at;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_user::text, 'role', 'authenticated')::text, true);
  set local role authenticated;

  update insurance_members set last_payment_marked_at = v_marked where member_id = v_member;
  update insurance_members set member_name = 'Minh Anh', updated_at = now() where member_id = v_member;
  select last_payment_marked_at into v_at from insurance_members where member_id = v_member;
  if v_at is distinct from v_marked then
    raise exception 'editing the member must not move the instant, got %', v_at;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_other::text, 'role', 'authenticated')::text, true);
  update insurance_members set last_payment_marked_at = now() where member_id = v_member;
  get diagnostics v_count = row_count;
  if v_count <> 0 then
    raise exception 'another user must not reach the member, % rows updated', v_count;
  end if;

  reset role;
  perform set_config('request.jwt.claims', '', true);

  raise notice 'insurance_payment_marked_at.test.sql: OK';
end $$;

rollback;
