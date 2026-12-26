-- Planned and actual are two numbers, for a fund's DCA and for a recurring saving.
--
-- A month's DCA was one row: seeded at the planned amount, then overwritten with
-- what was bought. Recording 2M of a 3M DCA therefore lowered the plan to 2M —
-- and the month's allocation and over-budget figure with it — and called the
-- line done. A recurring saving was recognised only by a deposit of exactly its
-- planned amount, so a part payment left the line "not recorded" although the
-- goal had received the money.
--
--   1. plan_dca_amounts — what a plan means to put into each DCA fund. Follows
--      the fund's configuration until something is bought or the month is given
--      its own amount; from then on it stays. Recording a purchase never writes it.
--      The actual is the sum of the plan's purchases of that fund for that goal.
--   2. seed_and_sync_plan_dca keeps it, and seeds the pending row from it.
--   3. investment_transactions.recurring_saving_id — the saving a deposit pays
--      into, so any number of deposits of any size can make up a month. The first
--      one files the month's fulfillment and pins the planned amount; deleting it
--      hands the fulfillment to the next one.
--   4. record_recurring_book_topup links its tranche the same way.
--   5. park_dca_lines_in_deposit shares a deposit by the month's amounts.
--
-- Covered by supabase/tests/planned_and_actual_contributions.test.sql.

-- ── 1) the planned amount of a month's DCA ───────────────────────────────────
create table if not exists public.plan_dca_amounts (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.monthly_plans(id) on delete cascade,
  fund_id uuid not null references public.funds(id) on delete cascade,
  goal_id uuid references public.savings_goals(goal_id) on delete set null,
  amount_vnd bigint not null check (amount_vnd > 0),
  -- Set by the user for this month alone; false = follows the fund.
  is_override boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (plan_id, fund_id)
);

alter table public.plan_dca_amounts enable row level security;
create policy "plan_dca_amounts_own" on public.plan_dca_amounts
  for all to authenticated
  using (plan_id in (select id from public.monthly_plans where user_id = auth.uid()))
  with check (plan_id in (select id from public.monthly_plans where user_id = auth.uid()));
revoke all on public.plan_dca_amounts from anon;
grant select, insert, update, delete on public.plan_dca_amounts to authenticated, service_role;

create trigger plan_dca_amounts_fk_ownership
  before insert or update of fund_id, plan_id on public.plan_dca_amounts
  for each row execute function public.enforce_plan_scoped_fk_ownership('fund_id', 'funds', 'id');
create trigger plan_dca_amounts_goal_fk_ownership
  before insert or update of goal_id, plan_id on public.plan_dca_amounts
  for each row execute function public.enforce_plan_scoped_fk_ownership('goal_id', 'savings_goals', 'goal_id');

-- What a month was planned at is not known once it was bought: the purchase is
-- the best record there is, and it leaves every past month's total as it was.
insert into public.plan_dca_amounts (plan_id, fund_id, goal_id, amount_vnd)
select it.plan_id, it.fund_id, it.goal_id, it.amount_vnd
  from public.investment_transactions it
 where it.asset_type = 'fund' and it.is_dca_seeded and it.plan_id is not null
   and it.fund_id is not null and it.amount_vnd > 0
on conflict (plan_id, fund_id) do nothing;

-- ── 2) seeding ───────────────────────────────────────────────────────────────
create or replace function public.seed_and_sync_plan_dca(p_plan_id uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_year int;
  v_month int;
  v_first_of_month date;
  v_inserted int := 0;
  v_updated int := 0;
begin
  select user_id, year, month
    into v_user_id, v_year, v_month
    from public.monthly_plans
   where id = p_plan_id;

  if v_user_id is null then
    return 0;
  end if;

  v_first_of_month := make_date(v_year, v_month, 1);

  -- Coordinate with disable_fund_dca (20260722000002): whichever locks the fund
  -- first finishes before the other decides.
  perform f.id
    from public.funds f
   where f.user_id = v_user_id
     and f.is_dca
   order by f.id
   for share;

  -- Pending rows of funds no longer eligible, or skipped this month.
  delete from public.investment_transactions it
   where it.user_id = v_user_id
     and it.plan_id = p_plan_id
     and it.asset_type = 'fund'
     and it.is_dca_seeded
     and it.units is null
     and (
       not exists (
         select 1 from public.funds f
          where f.id = it.fund_id and f.user_id = v_user_id
            and f.is_dca and f.dca_monthly_amount_vnd is not null
       )
       or exists (
         select 1 from public.plan_dca_skips s
          where s.plan_id = p_plan_id and s.fund_id = it.fund_id
       )
     );

  -- A fund that stopped its DCA is planned no more — unless this month was bought.
  delete from public.plan_dca_amounts a
   where a.plan_id = p_plan_id
     and not exists (
       select 1 from public.funds f
        where f.id = a.fund_id and f.is_dca and f.dca_monthly_amount_vnd is not null
     )
     and not exists (
       select 1 from public.investment_transactions it
        where it.plan_id = p_plan_id and it.fund_id = a.fund_id
          and it.asset_type = 'fund' and it.units is not null
     );

  -- A purchase recorded before its planned amount was kept: planned at what it was.
  insert into public.plan_dca_amounts (plan_id, fund_id, goal_id, amount_vnd)
  select it.plan_id, it.fund_id, it.goal_id, it.amount_vnd
    from public.investment_transactions it
   where it.plan_id = p_plan_id and it.asset_type = 'fund'
     and it.is_dca_seeded and it.units is not null and it.amount_vnd > 0
  on conflict (plan_id, fund_id) do nothing;

  insert into public.plan_dca_amounts (plan_id, fund_id, goal_id, amount_vnd)
  select p_plan_id, f.id, f.dca_goal_id, f.dca_monthly_amount_vnd
    from public.funds f
   where f.user_id = v_user_id and f.is_dca and f.dca_monthly_amount_vnd > 0
     and not exists (
       select 1 from public.plan_dca_skips s
        where s.plan_id = p_plan_id and s.fund_id = f.id
     )
  on conflict (plan_id, fund_id) do nothing;

  -- Until something is bought the month follows the fund, its own amount aside.
  update public.plan_dca_amounts a
     set amount_vnd = case when a.is_override then a.amount_vnd else f.dca_monthly_amount_vnd end,
         goal_id = f.dca_goal_id,
         updated_at = now()
    from public.funds f
   where a.plan_id = p_plan_id and f.id = a.fund_id
     and f.is_dca and f.dca_monthly_amount_vnd > 0
     and ((not a.is_override and a.amount_vnd is distinct from f.dca_monthly_amount_vnd)
          or a.goal_id is distinct from f.dca_goal_id)
     and not exists (
       select 1 from public.investment_transactions it
        where it.plan_id = p_plan_id and it.fund_id = a.fund_id
          and it.asset_type = 'fund' and it.units is not null
          and (it.is_dca_seeded or it.goal_id is not distinct from a.goal_id)
     );

  with inserted as (
    insert into public.investment_transactions (
      user_id, plan_id, fund_id, goal_id, asset_type, amount_vnd,
      units, unit_price, investment_date, is_dca_seeded
    )
    select v_user_id, p_plan_id, a.fund_id, a.goal_id, 'fund', a.amount_vnd,
           null, null, v_first_of_month, true
      from public.plan_dca_amounts a
      join public.funds f on f.id = a.fund_id and f.is_dca and f.dca_monthly_amount_vnd is not null
     where a.plan_id = p_plan_id
       and not exists (
         select 1 from public.plan_dca_skips s
          where s.plan_id = p_plan_id and s.fund_id = a.fund_id
       )
       and not exists (
         select 1 from public.investment_transactions it
          where it.plan_id = p_plan_id and it.fund_id = a.fund_id and it.asset_type = 'fund'
       )
    on conflict (plan_id, fund_id) where is_dca_seeded and asset_type = 'fund'
    do nothing
    returning 1
  )
  select count(*) into v_inserted from inserted;

  with updated as (
    update public.investment_transactions it
       set amount_vnd = a.amount_vnd,
           goal_id = a.goal_id,
           updated_at = now()
      from public.plan_dca_amounts a
     where a.plan_id = p_plan_id
       and it.plan_id = p_plan_id
       and it.fund_id = a.fund_id
       and it.asset_type = 'fund'
       and it.is_dca_seeded
       and it.units is null
       and (it.amount_vnd is distinct from a.amount_vnd
            or it.goal_id is distinct from a.goal_id)
    returning 1
  )
  select count(*) into v_updated from updated;

  return v_inserted + v_updated;
end;
$$;

-- ── 3) the deposits of a recurring saving's month ────────────────────────────
alter table public.investment_transactions
  add column if not exists recurring_saving_id uuid
    references public.recurring_savings(saving_id) on delete set null;

comment on column public.investment_transactions.recurring_saving_id is
  'The recurring saving this deposit was recorded for, in the month of its plan_id. Several may pay into one month.';

-- `select *` is fixed when a view is made: re-issue it so it has the column.
create or replace view public.active_investment_transactions
  with (security_invoker = true) as
  select * from public.investment_transactions
  where renewed_from_transaction_id is null;

create index if not exists investment_transactions_recurring_saving_id_idx
  on public.investment_transactions (recurring_saving_id, plan_id)
  where recurring_saving_id is not null;

drop trigger if exists investment_transactions_recurring_fk_ownership on public.investment_transactions;
create trigger investment_transactions_recurring_fk_ownership
  before insert or update of recurring_saving_id, user_id on public.investment_transactions
  for each row execute function public.enforce_user_scoped_fk_ownership('recurring_saving_id', 'recurring_savings', 'saving_id');

-- A renewal files the first cycle as a new row that carries the plan month
-- (20261002000001); the saving it paid into goes with it.
create or replace function public.carry_recurring_link()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.renewed_from_transaction_id is not null and new.recurring_saving_id is null then
    select recurring_saving_id into new.recurring_saving_id
      from public.investment_transactions where transaction_id = new.renewed_from_transaction_id;
  end if;
  return new;
end;
$$;
drop trigger if exists investment_transactions_carry_recurring_link on public.investment_transactions;
create trigger investment_transactions_carry_recurring_link
  before insert on public.investment_transactions
  for each row execute function public.carry_recurring_link();

create or replace function public.file_recurring_month(p_saving_id uuid, p_plan_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_dep public.investment_transactions;
  v_ym text;
begin
  select * into v_dep from public.investment_transactions
   where recurring_saving_id = p_saving_id and plan_id = p_plan_id
   order by created_at, transaction_id limit 1;
  if not found then return; end if;
  select format('%s-%s', year, lpad(month::text, 2, '0')) into v_ym
    from public.monthly_plans where id = p_plan_id;
  if v_ym is null then return; end if;

  -- The month keeps the amount it was planned at when the first money went in.
  insert into public.recurring_saving_overrides (plan_id, recurring_saving_id, monthly_amount_override_vnd)
  select p_plan_id, saving_id, amount_vnd from public.recurring_savings where saving_id = p_saving_id
  on conflict (plan_id, recurring_saving_id) do nothing;

  insert into public.recurring_saving_fulfillments (
    user_id, recurring_saving_id, ym, amount_vnd, source, deposit_tx_id
  ) values (
    v_dep.user_id, p_saving_id, v_ym, v_dep.amount_vnd, 'deposit-match', v_dep.transaction_id
  )
  on conflict (recurring_saving_id, ym) do nothing;
end;
$$;

create or replace function public.track_recurring_link()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    -- Its fulfillment went by cascade; the month's next deposit takes over. Not
    -- when the row goes with its owner: there is nobody left to file it for.
    if old.recurring_saving_id is not null and pg_trigger_depth() = 1 then
      perform public.file_recurring_month(old.recurring_saving_id, old.plan_id);
    end if;
    return null;
  end if;
  if tg_op = 'UPDATE' and old.recurring_saving_id is not null
     and new.recurring_saving_id is distinct from old.recurring_saving_id then
    delete from public.recurring_saving_fulfillments
     where deposit_tx_id = old.transaction_id and recurring_saving_id = old.recurring_saving_id;
    if pg_trigger_depth() = 1 then
      perform public.file_recurring_month(old.recurring_saving_id, old.plan_id);
    end if;
  end if;
  if new.recurring_saving_id is not null
     and (tg_op = 'INSERT' or new.recurring_saving_id is distinct from old.recurring_saving_id) then
    perform public.file_recurring_month(new.recurring_saving_id, new.plan_id);
  end if;
  return null;
end;
$$;
drop trigger if exists investment_transactions_track_recurring_link on public.investment_transactions;
create trigger investment_transactions_track_recurring_link
  after insert or delete or update of recurring_saving_id on public.investment_transactions
  for each row execute function public.track_recurring_link();

revoke all on function public.file_recurring_month(uuid, uuid) from public, anon;
grant execute on function public.file_recurring_month(uuid, uuid) to authenticated, service_role;

-- ── 4) a top-up of the linked book is one of those deposits ──────────────────
create or replace function public.record_recurring_book_topup(
  p_book_id uuid,
  p_amount_vnd bigint,
  p_interest_rate numeric,
  p_investment_date date,
  p_saving_id uuid,
  p_ym text,
  p_plan_id uuid default null
)
returns public.investment_transactions
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_anchor public.investment_transactions;
  v_tranche public.investment_transactions;
begin
  select * into v_anchor
    from public.investment_transactions
   where transaction_id = p_book_id
     and deposit_group_id = p_book_id
   for update;
  if not found then
    raise exception 'record_recurring_book_topup: accumulating book not found'
      using errcode = 'no_data_found';
  end if;
  if v_anchor.asset_type is distinct from 'bank' then
    raise exception 'record_recurring_book_topup: not a bank book'
      using errcode = 'check_violation';
  end if;
  if p_amount_vnd is null or p_amount_vnd <= 0 then
    raise exception 'record_recurring_book_topup: amount must be positive'
      using errcode = 'check_violation';
  end if;
  if p_investment_date > current_date + 1 then
    raise exception 'record_recurring_book_topup: investment date cannot be in the future'
      using errcode = 'check_violation';
  end if;
  if not exists (
    select 1 from public.recurring_savings
     where saving_id = p_saving_id and user_id = v_anchor.user_id
  ) then
    raise exception 'record_recurring_book_topup: recurring saving not found'
      using errcode = 'no_data_found';
  end if;

  -- The INSERT trigger applies the shared assertion using p_investment_date.
  -- Keep this SECURITY INVOKER RPC from calling that private helper directly:
  -- authenticated callers are deliberately not granted EXECUTE on it.

  -- Every tranche carries the book's terms, the lock window included: goal detail
  -- reads book metadata off whichever group row it has (the anchor may not be in
  -- the page it fetched), so a tranche missing the window would render the book
  -- as open and offer a top-up the trigger then refuses.
  insert into public.investment_transactions (
    user_id, goal_id, asset_type, transaction_type, amount_vnd,
    investment_date, expiry_date, interest_rate, notes,
    deposit_group_id, plan_id, affects_progress, top_up_lock_days, recurring_saving_id
  ) values (
    v_anchor.user_id, v_anchor.goal_id, 'bank', 'investment', p_amount_vnd,
    p_investment_date, v_anchor.expiry_date, p_interest_rate, v_anchor.notes,
    p_book_id, p_plan_id, true, v_anchor.top_up_lock_days, p_saving_id
  )
  returning * into v_tranche;

  -- The link has filed the month when the tranche carries a plan
  -- (track_recurring_link); without one, p_ym is the only thing naming it. A
  -- month already filed stays as it is: this tranche adds to it.
  insert into public.recurring_saving_fulfillments (
    user_id, recurring_saving_id, ym, amount_vnd, source, deposit_tx_id
  ) values (
    v_anchor.user_id, p_saving_id, p_ym, p_amount_vnd, 'recurring-topup', v_tranche.transaction_id
  )
  on conflict (recurring_saving_id, ym) do nothing;
  update public.recurring_saving_fulfillments
     set source = 'recurring-topup', updated_at = now()
   where deposit_tx_id = v_tranche.transaction_id;

  return v_tranche;
end;
$$;

-- ── 5) a parked line's share is what the month planned for it ───────────────
create or replace function public.park_dca_lines_in_deposit(
  p_plan_id uuid,
  p_fund_ids uuid[],
  p_amount_vnd bigint,
  p_interest_rate numeric,
  p_investment_date date,
  p_expiry_date date,
  p_bank_code text default null,
  p_notes text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_plan  public.monthly_plans;
  v_n     int := coalesce(cardinality(p_fund_ids), 0);
  v_owned int;
  v_goals int;
  v_goal  uuid;
  v_fund  public.funds;
  v_dep   uuid;
begin
  if p_amount_vnd is null or p_amount_vnd <= 0 then
    raise exception 'park dca: the amount must be positive' using errcode = 'check_violation';
  end if;
  if p_interest_rate is null or p_interest_rate <= 0 then
    raise exception 'park dca: a term deposit needs a rate' using errcode = 'check_violation';
  end if;
  if p_investment_date is null or p_expiry_date is null or p_expiry_date <= p_investment_date then
    raise exception 'park dca: the deposit must mature after it is opened' using errcode = 'check_violation';
  end if;
  if p_investment_date > public.business_today() then
    raise exception 'park dca: the deposit cannot be opened in the future' using errcode = 'check_violation';
  end if;
  if v_n = 0 then
    raise exception 'park dca: name at least one DCA to park' using errcode = 'check_violation';
  end if;
  if (select count(distinct f) from unnest(p_fund_ids) f) <> v_n then
    raise exception 'park dca: a fund is named more than once' using errcode = 'check_violation';
  end if;

  select * into v_plan from public.monthly_plans where id = p_plan_id for update;
  if not found then
    raise exception 'park dca: the plan was not found' using errcode = 'no_data_found';
  end if;

  select count(*), count(distinct coalesce(dca_goal_id::text, '')), min(dca_goal_id::text)::uuid
    into v_owned, v_goals, v_goal
    from public.funds
   where id = any(p_fund_ids) and user_id = v_plan.user_id;
  if v_owned <> v_n then
    raise exception 'park dca: a fund does not belong to this plan''s owner' using errcode = 'insufficient_privilege';
  end if;
  if v_goals <> 1 then
    raise exception 'park dca: the DCAs parked in one deposit must share a goal' using errcode = 'check_violation';
  end if;

  for v_fund in
    select * from public.funds where id = any(p_fund_ids) order by id
  loop
    if not coalesce(v_fund.is_dca, false) or v_fund.dca_monthly_amount_vnd is null then
      raise exception 'park dca: % has no DCA to park', v_fund.name using errcode = 'check_violation';
    end if;
    if exists (select 1 from public.investment_transactions
                where plan_id = p_plan_id and fund_id = v_fund.id and asset_type = 'fund' and units is not null) then
      raise exception 'park dca: this month''s DCA for % is already bought', v_fund.name using errcode = 'check_violation';
    end if;
    if exists (select 1 from public.plan_dca_skips
                where plan_id = p_plan_id and fund_id = v_fund.id and parked_in_tx_id is not null) then
      raise exception 'park dca: this month''s DCA for % is already parked', v_fund.name using errcode = 'check_violation';
    end if;
  end loop;

  insert into public.investment_transactions (
    user_id, goal_id, plan_id, asset_type, transaction_type, investment_date,
    amount_vnd, interest_rate, expiry_date, bank_code, notes, target_fund_id
  ) values (
    v_plan.user_id, v_goal, p_plan_id, 'bank', 'investment', p_investment_date,
    p_amount_vnd, p_interest_rate, p_expiry_date, p_bank_code, p_notes,
    case when v_n = 1 then p_fund_ids[1] end
  )
  returning transaction_id into v_dep;

  delete from public.investment_transactions
   where plan_id = p_plan_id and fund_id = any(p_fund_ids) and asset_type = 'fund'
     and is_dca_seeded and units is null;
  delete from public.plan_dca_skips where plan_id = p_plan_id and fund_id = any(p_fund_ids);

  perform set_config('app.park_dca_write', '1', true);
  insert into public.plan_dca_skips (plan_id, fund_id, parked_in_tx_id, parked_amount_vnd)
  select p_plan_id, f.id, v_dep, coalesce(a.amount_vnd, f.dca_monthly_amount_vnd)
    from public.funds f
    left join public.plan_dca_amounts a on a.plan_id = p_plan_id and a.fund_id = f.id
   where f.id = any(p_fund_ids);
  perform set_config('app.park_dca_write', '', true);

  return v_dep;
end;
$$;
