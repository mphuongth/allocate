-- The month a contribution counts for, next to the day it was made.
--
-- A plan's actual was every transaction carrying its plan_id, and plan_id was
-- the plan the form was opened from. A purchase recorded from December's plan
-- but dated 26 November therefore raised December's actual, and moving the date
-- of a recorded one moved nothing.
--
--   plan_month  the first day of the month the money counts for. By default the
--               month of the transaction; another only when the user named it.
--               NULL = not a plan contribution (a transfer, a renewed cycle…).
--   plan_id     the plan of that month, NULL while the month has none. Creating
--               the plan later picks its contributions up.
--
-- Kept by one trigger so every writer agrees:
--   * plan_month named   → plan_id follows it
--   * plan_id written    → plan_month follows it (NULL: no longer counted)
-- Which month an edit of the day leads to is the route's to say (lib/planPeriod):
-- here a day that moves on its own is a renewal, and moves nothing.
--
-- Covered by supabase/tests/contribution_period.test.sql.

alter table public.investment_transactions add column if not exists plan_month date;
alter table public.investment_transactions drop constraint if exists investment_transactions_plan_month_first_day;
alter table public.investment_transactions add constraint investment_transactions_plan_month_first_day
  check (plan_month is null or extract(day from plan_month) = 1);
comment on column public.investment_transactions.plan_month is
  'First day of the month this contribution counts for in planning. Differs from the month of investment_date only when the user chose so.';

-- Nothing on record moves: what a month has counted so far, it keeps.
alter table public.investment_transactions disable trigger user;
update public.investment_transactions it
   set plan_month = make_date(p.year, p.month, 1)
  from public.monthly_plans p
 where p.id = it.plan_id and it.plan_month is null;
alter table public.investment_transactions enable trigger user;

create or replace view public.active_investment_transactions
  with (security_invoker = true) as
  select * from public.investment_transactions
  where renewed_from_transaction_id is null;

create or replace function public.keep_plan_month()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_named boolean;
begin
  if tg_op = 'INSERT' then
    v_named := new.plan_month is not null and new.plan_id is null;
  else
    v_named := new.plan_month is not null and new.plan_month is distinct from old.plan_month;
  end if;

  if v_named then
    select id into new.plan_id from public.monthly_plans
     where user_id = new.user_id
       and year = extract(year from new.plan_month)::int
       and month = extract(month from new.plan_month)::int;
  elsif tg_op = 'INSERT' or new.plan_id is distinct from old.plan_id then
    if new.plan_id is null then
      new.plan_month := null;
    else
      select make_date(year, month, 1) into new.plan_month
        from public.monthly_plans where id = new.plan_id;
    end if;
  end if;

  -- The month it was planned in waits for its own purchase again.
  if tg_op = 'UPDATE' and new.is_dca_seeded and old.plan_id is not null
     and new.plan_id is distinct from old.plan_id and new.plan_month is not null then
    new.is_dca_seeded := false;
  end if;
  return new;
end;
$$;
drop trigger if exists investment_transactions_keep_plan_month on public.investment_transactions;
create trigger investment_transactions_keep_plan_month
  before insert or update of plan_id, plan_month on public.investment_transactions
  for each row execute function public.keep_plan_month();

-- A plan made after the money went in counts what was already filed for it. A
-- renewed deposit has left its month (its day moved on), so it is not picked up.
create or replace function public.adopt_month_contributions()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  update public.investment_transactions
     set plan_id = new.id
   where user_id = new.user_id and plan_id is null
     and plan_month = make_date(new.year, new.month, 1)
     and date_trunc('month', investment_date)::date = plan_month;
  return null;
end;
$$;
drop trigger if exists monthly_plans_adopt_contributions on public.monthly_plans;
create trigger monthly_plans_adopt_contributions
  after insert on public.monthly_plans
  for each row execute function public.adopt_month_contributions();

create index if not exists investment_transactions_unfiled_month_idx
  on public.investment_transactions (user_id, plan_month)
  where plan_id is null and plan_month is not null;

-- A recurring saving's deposit that changes month takes its fulfillment along:
-- the month it leaves is filed by its next deposit, or is open again.
create or replace function public.track_recurring_link()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_moved boolean;
begin
  if tg_op = 'DELETE' then
    -- Its fulfillment went by cascade; the month's next deposit takes over. Not
    -- when the row goes with its owner: there is nobody left to file it for.
    if old.recurring_saving_id is not null and pg_trigger_depth() = 1 then
      perform public.file_recurring_month(old.recurring_saving_id, old.plan_id);
    end if;
    return null;
  end if;
  -- plan_month empties when a renewal hands the month to the closed cycle; that
  -- is no move, and the month stays filed.
  v_moved := tg_op = 'UPDATE' and new.plan_month is not null
    and new.plan_month is distinct from old.plan_month and old.plan_month is not null;
  if tg_op = 'UPDATE' and old.recurring_saving_id is not null
     and (v_moved or new.recurring_saving_id is distinct from old.recurring_saving_id) then
    delete from public.recurring_saving_fulfillments
     where deposit_tx_id = old.transaction_id and recurring_saving_id = old.recurring_saving_id;
    if pg_trigger_depth() = 1 then
      perform public.file_recurring_month(old.recurring_saving_id, old.plan_id);
    end if;
  end if;
  if new.recurring_saving_id is not null
     and (tg_op = 'INSERT' or v_moved
          or new.recurring_saving_id is distinct from old.recurring_saving_id
          or (old.plan_id is null and new.plan_id is not null)) then
    perform public.file_recurring_month(new.recurring_saving_id, new.plan_id);
  end if;
  return null;
end;
$$;
drop trigger if exists investment_transactions_track_recurring_link on public.investment_transactions;
create trigger investment_transactions_track_recurring_link
  after insert or delete or update of recurring_saving_id, plan_id, plan_month
  on public.investment_transactions
  for each row execute function public.track_recurring_link();
