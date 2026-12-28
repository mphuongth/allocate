-- A month can be recorded as a deposit while its money already stands in the opening
-- balance (20270102000001). Taking the month out afterwards was a second step, on
-- another screen: until then, or if it was forgotten, the same money counted twice.
--
-- A deposit now takes over all or part of a month, and what it took is written down:
-- recurring_opening_balances.amount_vnd is what is still left in the opening balance,
-- opening_balance_deposits what each deposit stands for. The two always add up to what
-- the month held, so recording it, correcting the record and deleting it move money
-- between the two and never make or lose any.
--
-- Written by the functions below only, each in one transaction. They run as the
-- caller: every rule on the tables applies.
--
-- Covered by supabase/tests/deposit_replaces_opening_balance.test.sql.

alter table public.recurring_opening_balances drop constraint if exists recurring_opening_balances_amount_vnd_check;
alter table public.recurring_opening_balances add constraint recurring_opening_balances_amount_vnd_check check (amount_vnd >= 0);
comment on column public.recurring_opening_balances.amount_vnd is
  'What is left of the month''s money in the opening balance; the rest is in opening_balance_deposits.';

create table if not exists public.opening_balance_deposits (
  balance_id uuid not null references public.recurring_opening_balances(id) on delete cascade,
  transaction_id uuid not null references public.investment_transactions(transaction_id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount_vnd bigint not null check (amount_vnd > 0),
  created_at timestamptz not null default now(),
  primary key (balance_id, transaction_id)
);
create index if not exists opening_balance_deposits_transaction_idx on public.opening_balance_deposits (transaction_id);
create index if not exists opening_balance_deposits_user_idx on public.opening_balance_deposits (user_id);
comment on table public.opening_balance_deposits is
  'How much of a deposit is money the opening balance already counted. The rest of the deposit is new money.';

alter table public.opening_balance_deposits enable row level security;
drop policy if exists "opening_balance_deposits_own" on public.opening_balance_deposits;
create policy "opening_balance_deposits_own" on public.opening_balance_deposits
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
revoke all on public.opening_balance_deposits from anon, authenticated;
grant select, insert, update, delete on public.opening_balance_deposits to authenticated;
grant all on public.opening_balance_deposits to service_role;

drop trigger if exists opening_balance_deposits_balance_ownership on public.opening_balance_deposits;
create trigger opening_balance_deposits_balance_ownership
  before insert or update of balance_id, user_id on public.opening_balance_deposits
  for each row execute function public.enforce_user_scoped_fk_ownership('balance_id', 'recurring_opening_balances', 'id');
drop trigger if exists opening_balance_deposits_transaction_ownership on public.opening_balance_deposits;
create trigger opening_balance_deposits_transaction_ownership
  before insert or update of transaction_id, user_id on public.opening_balance_deposits
  for each row execute function public.enforce_user_scoped_fk_ownership('transaction_id', 'investment_transactions', 'transaction_id');

-- The amounts move together or not at all: only inside set_opening_balance_part.
create or replace function public.protect_recurring_opening_balance()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_free text[] := case when current_setting('app.opening_balance_write', true) = '1' then array['removed_at', 'amount_vnd', 'goal_id'] else array['removed_at'] end;
begin
  if current_user in ('authenticated', 'anon') and (to_jsonb(new) - v_free) is distinct from (to_jsonb(old) - v_free) then
    raise exception 'an opening balance can only be taken out or put back' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create or replace function public.protect_opening_balance_deposit()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') and current_setting('app.opening_balance_write', true) is distinct from '1' then
    raise exception 'an opening balance is recorded through its deposit' using errcode = 'insufficient_privilege';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
drop trigger if exists opening_balance_deposits_protect on public.opening_balance_deposits;
create trigger opening_balance_deposits_protect
  before insert or update or delete on public.opening_balance_deposits
  for each row execute function public.protect_opening_balance_deposit();

-- Makes the deposit stand for exactly p_amount_vnd of the month. What it stood for
-- before and no longer does goes back to the opening balance. A rest the user took out
-- of the opening balance is not there to be recorded, and does not come back.
create or replace function public.set_opening_balance_part(p_balance_id uuid, p_transaction_id uuid, p_amount_vnd bigint)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_balance public.recurring_opening_balances;
  v_deposit bigint;
  v_part    bigint;
  v_all     bigint;
begin
  select * into v_balance from public.recurring_opening_balances where id = p_balance_id for update;
  if not found then
    raise exception 'opening balance: gone' using errcode = 'no_data_found';
  end if;
  select amount_vnd into v_part from public.opening_balance_deposits
   where balance_id = p_balance_id and transaction_id = p_transaction_id;
  v_part := coalesce(v_part, 0);
  if p_amount_vnd = v_part then return; end if;
  v_all := v_part + case when v_balance.removed_at is null then v_balance.amount_vnd else 0 end;
  if p_amount_vnd is null or p_amount_vnd < 0 or p_amount_vnd > v_all then
    raise exception 'opening balance: not enough left' using errcode = 'check_violation';
  end if;
  if p_amount_vnd > 0 then
    select amount_vnd into v_deposit from public.investment_transactions where transaction_id = p_transaction_id;
    if v_deposit is null or p_amount_vnd > v_deposit then
      raise exception 'opening balance: more than the deposit' using errcode = 'check_violation';
    end if;
  end if;

  perform set_config('app.opening_balance_write', '1', true);
  if p_amount_vnd = 0 then
    delete from public.opening_balance_deposits where balance_id = p_balance_id and transaction_id = p_transaction_id;
  else
    insert into public.opening_balance_deposits (balance_id, transaction_id, user_id, amount_vnd)
      values (p_balance_id, p_transaction_id, v_balance.user_id, p_amount_vnd)
    on conflict (balance_id, transaction_id) do update set amount_vnd = excluded.amount_vnd;
  end if;
  update public.recurring_opening_balances set amount_vnd = v_all - p_amount_vnd, removed_at = null where id = p_balance_id;
  perform set_config('app.opening_balance_write', '', true);
end;
$$;

create or replace function public.restore_opening_balance()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare v_link public.opening_balance_deposits;
begin
  -- Everything goes with a deleted account; only its cascade runs as the owner. There is
  -- no month to give back to then, and writing one would break the deletion.
  if current_user not in ('authenticated', 'anon') then
    if not exists (select 1 from auth.users where id = old.user_id) then return old; end if;
  end if;
  for v_link in select * from public.opening_balance_deposits where transaction_id = old.transaction_id loop
    if current_setting('app.collapse_write', true) = '1' and old.deposit_group_id is distinct from old.transaction_id then
      -- The book is made into one deposit: the money is still there, in its anchor.
      perform set_config('app.opening_balance_write', '1', true);
      insert into public.opening_balance_deposits (balance_id, transaction_id, user_id, amount_vnd)
        values (v_link.balance_id, old.deposit_group_id, v_link.user_id, v_link.amount_vnd)
      on conflict (balance_id, transaction_id) do update set amount_vnd = public.opening_balance_deposits.amount_vnd + excluded.amount_vnd;
      delete from public.opening_balance_deposits where balance_id = v_link.balance_id and transaction_id = old.transaction_id;
      perform set_config('app.opening_balance_write', '', true);
    else
      perform public.set_opening_balance_part(v_link.balance_id, old.transaction_id, 0);
    end if;
  end loop;
  return old;
end;
$$;
drop trigger if exists investment_transactions_restore_opening_balance on public.investment_transactions;
create trigger investment_transactions_restore_opening_balance
  before delete on public.investment_transactions
  for each row when (old.asset_type = 'bank' and old.transaction_type = 'investment')
  execute function public.restore_opening_balance();

-- Turned into another asset, or moved to another goal, the deposit would no longer be
-- the month's money, whatever screen asks for it. A deleted goal lets go of both, and a
-- deposit left without a goal can be given one: a month it stands for whole goes along.
create or replace function public.keep_recorded_opening_balance()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select 1 from public.opening_balance_deposits where transaction_id = old.transaction_id) then
    return new;
  end if;
  if new.asset_type is distinct from old.asset_type or new.transaction_type is distinct from old.transaction_type
     or (new.goal_id is distinct from old.goal_id and exists (select 1 from public.savings_goals where goal_id = old.goal_id)) then
    raise exception 'opening balance: linked' using errcode = 'check_violation';
  end if;
  if old.goal_id is null and new.goal_id is not null then
    perform set_config('app.opening_balance_write', '1', true);
    update public.recurring_opening_balances b set goal_id = new.goal_id
      from public.opening_balance_deposits d
     where d.transaction_id = old.transaction_id and b.id = d.balance_id and b.goal_id is null and b.amount_vnd = 0;
    perform set_config('app.opening_balance_write', '', true);
  end if;
  return new;
end;
$$;
drop trigger if exists investment_transactions_keep_recorded_opening_balance on public.investment_transactions;
create trigger investment_transactions_keep_recorded_opening_balance
  before update of asset_type, transaction_type, goal_id on public.investment_transactions
  for each row when (old.asset_type = 'bank' and old.transaction_type = 'investment')
  execute function public.keep_recorded_opening_balance();

-- p_deposit: a new row of investment_transactions. p_topup: the arguments of
-- record_recurring_book_topup, for a saving that pays into its linked book.
create or replace function public.record_over_opening_balance(p_balance_id uuid, p_deposit jsonb default null, p_topup jsonb default null)
returns public.investment_transactions
language plpgsql security invoker set search_path = '' as $$
declare
  v_balance public.recurring_opening_balances;
  v_row     public.investment_transactions;
  v_new     public.investment_transactions;
begin
  if (p_deposit is null) = (p_topup is null) then
    raise exception 'opening balance: one deposit is needed' using errcode = 'check_violation';
  end if;
  select * into v_balance from public.recurring_opening_balances
   where id = p_balance_id and user_id = auth.uid() and removed_at is null and amount_vnd > 0
   for update;
  if not found then
    raise exception 'opening balance: gone' using errcode = 'no_data_found';
  end if;

  if p_topup is not null then
    if v_balance.saving_id is distinct from (p_topup->>'saving_id')::uuid then
      raise exception 'opening balance: another saving' using errcode = 'check_violation';
    end if;
    v_new := public.record_recurring_book_topup(
      (p_topup->>'book_id')::uuid, (p_topup->>'amount_vnd')::bigint, (p_topup->>'interest_rate')::numeric,
      (p_topup->>'investment_date')::date, (p_topup->>'saving_id')::uuid, p_topup->>'ym', (p_topup->>'plan_id')::uuid);
  else
    v_row := jsonb_populate_record(null::public.investment_transactions, p_deposit);
    if v_row.asset_type is distinct from 'bank' or v_row.transaction_type is distinct from 'investment'
       or v_row.recurring_saving_id is distinct from v_balance.saving_id then
      raise exception 'opening balance: another saving' using errcode = 'check_violation';
    end if;
    insert into public.investment_transactions (
      transaction_id, user_id, goal_id, transaction_type, asset_type, investment_date, amount_vnd,
      interest_rate, notes, plan_id, plan_month, expiry_date, deposit_group_id, bank_code,
      top_up_lock_days, target_fund_id, recurring_saving_id
    ) values (
      coalesce(v_row.transaction_id, gen_random_uuid()), auth.uid(), v_row.goal_id, 'investment', 'bank', v_row.investment_date, v_row.amount_vnd,
      v_row.interest_rate, v_row.notes, v_row.plan_id, v_row.plan_month, v_row.expiry_date, v_row.deposit_group_id, v_row.bank_code,
      v_row.top_up_lock_days, v_row.target_fund_id, v_row.recurring_saving_id
    ) returning * into v_new;
  end if;

  -- Another goal would move the money there unasked.
  if v_new.goal_id is distinct from v_balance.goal_id then
    raise exception 'opening balance: another goal' using errcode = 'check_violation';
  end if;
  perform public.set_opening_balance_part(p_balance_id, v_new.transaction_id, least(v_new.amount_vnd, v_balance.amount_vnd));
  return v_new;
end;
$$;

-- Corrects a deposit recorded over the opening balance. p_part_vnd is how much of it is
-- money that was already there; the caller says so, since a larger amount can be either.
-- p_changes: columns of investment_transactions. p_book: the arguments of
-- update_deposit_book, for a tranche of an accumulating book.
create or replace function public.edit_over_opening_balance(p_balance_id uuid, p_transaction_id uuid, p_part_vnd bigint, p_changes jsonb default null, p_book jsonb default null)
returns public.investment_transactions
language plpgsql security invoker set search_path = '' as $$
declare
  v_old public.investment_transactions;
  v_row public.investment_transactions;
  v_part bigint;
begin
  if (p_changes is null) = (p_book is null) then
    raise exception 'opening balance: one change is needed' using errcode = 'check_violation';
  end if;
  select * into v_old from public.investment_transactions
   where transaction_id = p_transaction_id and user_id = auth.uid()
   for update;
  if not found then
    raise exception 'opening balance: gone' using errcode = 'no_data_found';
  end if;
  select amount_vnd into v_part from public.opening_balance_deposits
   where balance_id = p_balance_id and transaction_id = p_transaction_id;
  if v_part is null then
    raise exception 'opening balance: gone' using errcode = 'no_data_found';
  end if;

  if p_book is not null then
    v_row := public.update_deposit_book(
      p_transaction_id,
      false, null,
      (p_book->>'set_expiry')::boolean, (p_book->>'expiry_date')::date,
      (p_book->>'set_amount')::boolean, (p_book->>'amount_vnd')::bigint,
      (p_book->>'set_rate')::boolean, (p_book->>'interest_rate')::numeric,
      (p_book->>'set_investment')::boolean, (p_book->>'investment_date')::date,
      (p_book->>'set_notes')::boolean, p_book->>'notes',
      (p_book->>'set_bank')::boolean, p_book->>'bank_code');
  else
    v_row := jsonb_populate_record(v_old, p_changes);
    update public.investment_transactions
       set investment_date = v_row.investment_date, amount_vnd = v_row.amount_vnd, interest_rate = v_row.interest_rate,
           expiry_date = v_row.expiry_date, notes = v_row.notes, bank_code = v_row.bank_code, target_fund_id = v_row.target_fund_id,
           deposit_group_id = v_row.deposit_group_id, top_up_lock_days = v_row.top_up_lock_days, updated_at = now()
     where transaction_id = p_transaction_id
    returning * into v_row;
  end if;

  if p_part_vnd is distinct from v_part or v_row.amount_vnd is distinct from v_old.amount_vnd then
    -- Renewed, its amount is another cycle's; made of several months, no split is known.
    if exists (select 1 from public.investment_transactions where renewed_from_transaction_id = p_transaction_id)
       or (select count(*) from public.opening_balance_deposits where transaction_id = p_transaction_id) > 1 then
      raise exception 'opening balance: linked' using errcode = 'check_violation';
    end if;
    perform public.set_opening_balance_part(p_balance_id, p_transaction_id, p_part_vnd);
  end if;
  return v_row;
end;
$$;

revoke all on function public.set_opening_balance_part(uuid, uuid, bigint) from public, anon;
revoke all on function public.record_over_opening_balance(uuid, jsonb, jsonb) from public, anon;
revoke all on function public.edit_over_opening_balance(uuid, uuid, bigint, jsonb, jsonb) from public, anon;
grant execute on function public.set_opening_balance_part(uuid, uuid, bigint) to authenticated;
grant execute on function public.record_over_opening_balance(uuid, jsonb, jsonb) to authenticated;
grant execute on function public.edit_over_opening_balance(uuid, uuid, bigint, jsonb, jsonb) to authenticated;
