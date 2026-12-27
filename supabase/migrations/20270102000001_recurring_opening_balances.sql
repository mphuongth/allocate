-- Money counted for past months of a recurring saving becomes a balance of its own.
--
-- Months up to auto_counted_through are in assets and goals without a deposit. They
-- were worked out from the plan on every read, so the plan could still move them:
-- recording 1M of a 5M month took the whole 5M out of net worth, and editing,
-- skipping or deleting the saving changed what had been saved years before.
--
-- Each such month is written down once, at what it counts for today, and no longer
-- depends on the plan or on what is recorded later. No total moves with this
-- migration. From here:
--   * a recorded deposit adds to it (money from outside), and never replaces it;
--   * the user takes a month out when it was not saved, or is now recorded as a
--     deposit; removed_at keeps the row, so that can be undone.
--
-- Covered by supabase/tests/recurring_opening_balances.test.sql.

create table if not exists public.recurring_opening_balances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  -- Kept without either: the money does not go with the plan it came from.
  saving_id uuid references public.recurring_savings(saving_id) on delete set null,
  goal_id uuid references public.savings_goals(goal_id) on delete set null,
  name text not null,
  month date not null check (extract(day from month) = 1),
  amount_vnd bigint not null check (amount_vnd > 0),
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (saving_id, month)
);
create index if not exists recurring_opening_balances_user_idx on public.recurring_opening_balances (user_id);
create index if not exists recurring_opening_balances_goal_idx on public.recurring_opening_balances (goal_id);

comment on table public.recurring_opening_balances is
  'Past months of recurring savings that count as saved without a deposit (rule before 2026-12-29), frozen at their amount.';

alter table public.recurring_opening_balances enable row level security;
-- Read, and taken out or put back: with no policy for insert or delete, row level
-- security refuses both. Nothing in the app writes a new one.
create policy "recurring_opening_balances_read" on public.recurring_opening_balances
  for select to authenticated using (user_id = (select auth.uid()));
create policy "recurring_opening_balances_take_out" on public.recurring_opening_balances
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
revoke all on public.recurring_opening_balances from anon, authenticated;
grant select, update on public.recurring_opening_balances to authenticated;
grant all on public.recurring_opening_balances to service_role;

-- A trigger rather than a grant on the one column: table grants are handed out again
-- by default privileges and by supabase/scripts/restore-dml-baseline.sql. A deleted
-- goal or saving clears its link as the table's owner, so it passes.
create or replace function public.protect_recurring_opening_balance()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon')
     and (to_jsonb(new) - 'removed_at') is distinct from (to_jsonb(old) - 'removed_at') then
    raise exception 'an opening balance can only be taken out or put back' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
drop trigger if exists recurring_opening_balances_protect on public.recurring_opening_balances;
create trigger recurring_opening_balances_protect
  before update on public.recurring_opening_balances
  for each row execute function public.protect_recurring_opening_balance();

drop trigger if exists recurring_opening_balances_saving_fk_ownership on public.recurring_opening_balances;
create trigger recurring_opening_balances_saving_fk_ownership
  before insert or update of saving_id, user_id on public.recurring_opening_balances
  for each row execute function public.enforce_user_scoped_fk_ownership('saving_id', 'recurring_savings', 'saving_id');
drop trigger if exists recurring_opening_balances_goal_fk_ownership on public.recurring_opening_balances;
create trigger recurring_opening_balances_goal_fk_ownership
  before insert or update of goal_id, user_id on public.recurring_opening_balances
  for each row execute function public.enforce_user_scoped_fk_ownership('goal_id', 'savings_goals', 'goal_id');

-- What lib/finance matchRecurringDeposits counted without a deposit: a planned month
-- inside the saving's window, neither fulfilled nor matched by a deposit of the same
-- month, goal and amount (one deposit settles one month).
create or replace function public.freeze_recurring_opening_balances()
returns integer language plpgsql security invoker set search_path = '' as $$
declare v_count integer;
begin
  with planned as (
    select s.user_id, s.saving_id, s.goal_id, s.name, s.created_at, s.auto_counted_through,
           make_date(p.year, p.month, 1) as month,
           coalesce(o.monthly_amount_override_vnd, s.amount_vnd)::bigint as amount,
           f.recurring_saving_id is not null as fulfilled,
           f.deposit_tx_id, f.amount_vnd as fulfilled_amount
      from public.recurring_savings s
      join public.monthly_plans p on p.user_id = s.user_id
      left join public.recurring_saving_overrides o on o.plan_id = p.id and o.recurring_saving_id = s.saving_id
      left join public.recurring_saving_fulfillments f
        on f.recurring_saving_id = s.saving_id and f.ym = to_char(make_date(p.year, p.month, 1), 'YYYY-MM')
     where (s.effective_from is null or date_trunc('month', s.effective_from) <= make_date(p.year, p.month, 1))
       and (s.effective_to is null or date_trunc('month', s.effective_to) >= make_date(p.year, p.month, 1))
       and coalesce(o.monthly_amount_override_vnd, s.amount_vnd) > 0
  ), pool as (
    select t.user_id, t.goal_id, date_trunc('month', t.investment_date)::date as month, t.amount_vnd::bigint as amount, count(*) as n
      from public.investment_transactions t
     where t.asset_type = 'bank' and t.transaction_type = 'investment' and t.renewed_from_transaction_id is null
       and not exists (select 1 from public.recurring_saving_fulfillments f where f.deposit_tx_id = t.transaction_id)
     group by 1, 2, 3, 4
  ), used as (
    -- A book top-up is a deposit in the pool that its fulfillment does not name.
    select user_id, goal_id, month, coalesce(fulfilled_amount, amount)::bigint as amount, count(*) as n
      from planned where fulfilled and deposit_tx_id is null
     group by 1, 2, 3, 4
  ), waiting as (
    select w.*, row_number() over (partition by w.user_id, w.goal_id, w.month, w.amount order by w.created_at, w.saving_id) as place
      from planned w where not w.fulfilled
  )
  insert into public.recurring_opening_balances (user_id, saving_id, goal_id, name, month, amount_vnd)
  select w.user_id, w.saving_id, w.goal_id, w.name, w.month, w.amount
    from waiting w
    left join pool d on d.user_id = w.user_id and d.goal_id is not distinct from w.goal_id and d.month = w.month and d.amount = w.amount
    left join used u on u.user_id = w.user_id and u.goal_id is not distinct from w.goal_id and u.month = w.month and u.amount = w.amount
   where w.auto_counted_through is not null
     and w.month <= date_trunc('month', w.auto_counted_through)
     and w.place > greatest(coalesce(d.n, 0) - coalesce(u.n, 0), 0)
  on conflict (saving_id, month) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.freeze_recurring_opening_balances() from public, anon, authenticated, service_role;

select public.freeze_recurring_opening_balances();

comment on column public.recurring_savings.auto_counted_through is
  'Months up to this one counted without being recorded, under the rule before 2026-12-29. Since 2027-01-02 they are rows of recurring_opening_balances; nothing reads this but a release still waiting for that table.';
