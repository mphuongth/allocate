-- Bonuses become a source of money of their own, beside everything Cairn counts as
-- an asset. Three things are kept apart:
--   what came in        bonuses, and bonus_year_totals for years remembered only as a sum
--   what it was used for   bonus_uses, each at most one transaction or debt payment
--   the yearly tax settlement taken or given back through the salary   tax_settlements
-- Nothing here is read by net worth, the cost base or a goal. A balance is never
-- stored: it is worked out from the rows, here to refuse and in lib/bonuses to show.

-- ── the bonus ────────────────────────────────────────────────────────────────

alter table public.bonuses
  add column if not exists bonus_year integer,
  add column if not exists tax_at_receipt text not null default 'unknown'
    check (tax_at_receipt in ('not_withheld', 'withheld', 'unknown')),
  add column if not exists in_year_total boolean not null default false;

-- A bonus written down before this is filed where the app has shown it so far.
update public.bonuses set bonus_year = extract(year from received_date)::integer where bonus_year is null;
alter table public.bonuses alter column bonus_year set not null;

comment on table public.bonuses is
  'Bonuses received. Counted in no asset, plan or goal; the money counts there only once it is used for one.';
comment on column public.bonuses.bonus_year is 'The year the bonus is for, which can differ from the year it was received.';
comment on column public.bonuses.amount_vnd is 'What really came in on received_date, after any tax the company had already taken.';
comment on column public.bonuses.tax_at_receipt is 'Information only. No figure is worked out from it.';
comment on column public.bonuses.in_year_total is 'The total typed for its year already holds this bonus, so the year counts it once.';

-- A year remembered only as a sum. It has no date, so it is never money to use.
create table if not exists public.bonus_year_totals (
  user_id uuid not null references auth.users(id) on delete cascade,
  bonus_year integer not null check (bonus_year between 1900 and 9999),
  amount_vnd bigint not null check (amount_vnd > 0),
  note text check (note is null or length(note) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, bonus_year)
);

-- From which year the money is followed. No row: the bonuses are a history only.
create table if not exists public.bonus_tracking (
  user_id uuid primary key references auth.users(id) on delete cascade,
  start_year integer not null check (start_year between 1900 and 9999),
  opening_balance_vnd bigint not null default 0 check (opening_balance_vnd >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on column public.bonus_tracking.start_year is
  'Bonuses received from 1 January of this year on are money to use, whatever year they are for.';
comment on column public.bonus_tracking.opening_balance_vnd is 'Left from earlier bonuses on that day, as the user says. In no year''s total.';

-- ── what it was used for ─────────────────────────────────────────────────────

create table if not exists public.bonus_uses (
  use_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  used_date date not null,
  amount_vnd bigint not null check (amount_vnd > 0),
  category text not null check (category in ('savings', 'fund', 'gold', 'debt', 'spending', 'gift', 'other')),
  label text check (label is null or length(btrim(label)) between 1 and 200),
  note text check (note is null or length(note) <= 2000),
  -- The one place the money is recorded as an asset or a debt payment. Deleting that
  -- row takes the use with it, which is what gives the money back, whoever deletes it.
  transaction_id uuid references public.investment_transactions(transaction_id) on delete cascade,
  payment_id uuid references public.debt_payments(payment_id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((category in ('savings', 'fund', 'gold')) = (transaction_id is not null)),
  check ((category = 'debt') = (payment_id is not null)),
  check (transaction_id is not null or payment_id is not null or label is not null)
);

create index if not exists bonus_uses_user_date_idx on public.bonus_uses (user_id, used_date);
create index if not exists bonus_uses_transaction_idx on public.bonus_uses (transaction_id) where transaction_id is not null;
create index if not exists bonus_uses_payment_idx on public.bonus_uses (payment_id) where payment_id is not null;

-- ── the yearly tax settlement ────────────────────────────────────────────────

create table if not exists public.tax_settlements (
  settlement_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tax_year integer not null check (tax_year between 1900 and 9999),
  kind text not null check (kind in ('deduction', 'refund')),
  amount_vnd bigint not null check (amount_vnd > 0),
  -- The pay period it came through, which is not in the year it settles.
  pay_year integer check (pay_year between 2000 and 9999),
  pay_month integer check (pay_month between 1 and 12),
  income_status text not null check (income_status in ('adjusted', 'included', 'pending', 'history')),
  note text check (note is null or length(note) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((pay_year is null) = (pay_month is null)),
  check (pay_year is not null or income_status = 'history')
);
comment on table public.tax_settlements is
  'Income tax settled for a year, taken from or paid with a salary. Never part of a bonus: the tax may come from any income.';
comment on column public.tax_settlements.income_status is
  'adjusted: taken off (or added to) monthly_plans.salary_vnd whenever it is read, never written into it. included: that salary already holds it. pending: the month has no plan yet. history: for the record.';

create index if not exists tax_settlements_user_pay_idx on public.tax_settlements (user_id, pay_year, pay_month);

-- ── who may touch them ───────────────────────────────────────────────────────

do $$
declare t text;
begin
  foreach t in array array['bonus_year_totals', 'bonus_tracking', 'bonus_uses', 'tax_settlements'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = auth.uid())', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = auth.uid())', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = auth.uid())', t || '_delete', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- ── what a use may point at ──────────────────────────────────────────────────

-- Purchases and payments a bonus can have paid for, with what of each is not yet
-- linked. Money that was already inside Cairn is left out: a move between two assets,
-- a deposit rolled into its next term, a merge, a balance that was there at the start.
-- One query for the list the app offers and for the check below.
create or replace function public.bonus_linkable()
 returns table (source_kind text, source_id uuid, source_date date, amount_vnd bigint, linked_vnd bigint, category text, name text)
 language sql stable set search_path to ''
as $function$
  select 'transaction', t.transaction_id, t.investment_date, t.amount_vnd,
         coalesce((select sum(u.amount_vnd) from public.bonus_uses u where u.transaction_id = t.transaction_id), 0)::bigint,
         case t.asset_type when 'bank' then 'savings' else t.asset_type end,
         coalesce((select f.code from public.funds f where f.id = t.fund_id), nullif(btrim(t.notes), ''))
    from public.investment_transactions t
   where t.user_id = auth.uid()
     and t.transaction_type = 'investment'
     and t.asset_type in ('bank', 'fund', 'gold')
     and not t.held_for_merge
     and t.renewed_from_transaction_id is null
     and t.merged_from_book_id is null
     and not (t.is_dca_seeded and t.units is null)
     and not exists (select 1 from public.investment_transactions s where s.renewed_from_transaction_id = t.transaction_id)
     and not exists (select 1 from public.investment_transactions w where w.moved_to_fund_tx_id = t.transaction_id)
     and not exists (select 1 from public.opening_balance_deposits o where o.transaction_id = t.transaction_id)
  union all
  select 'payment', p.payment_id, p.paid_date, p.amount_vnd,
         coalesce((select sum(u.amount_vnd) from public.bonus_uses u where u.payment_id = p.payment_id), 0)::bigint,
         'debt', d.debt_name
    from public.debt_payments p join public.debts d on d.debt_id = p.debt_id
   where d.user_id = auth.uid()
$function$;
revoke all on function public.bonus_linkable() from public, anon;
grant execute on function public.bonus_linkable() to authenticated;

-- A new link, or one pointed elsewhere, must be to the user's own row and to money
-- that came from outside. Later changes to that row are followed further down.
create or replace function public.check_bonus_use_source()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare
  v_ok boolean;
begin
  if new.transaction_id is not null then
    select true into v_ok from public.investment_transactions t
     where t.transaction_id = new.transaction_id and t.user_id = new.user_id
       and t.transaction_type = 'investment' and not t.held_for_merge
       and t.renewed_from_transaction_id is null and t.merged_from_book_id is null
       and not (t.is_dca_seeded and t.units is null)
       and new.category = case t.asset_type when 'bank' then 'savings' else t.asset_type end
       and (coalesce(current_setting('app.collapse_write', true), '') = '1' or (
             not exists (select 1 from public.investment_transactions s where s.renewed_from_transaction_id = t.transaction_id)
         and not exists (select 1 from public.investment_transactions w where w.moved_to_fund_tx_id = t.transaction_id)
         and not exists (select 1 from public.opening_balance_deposits o where o.transaction_id = t.transaction_id)));
    if v_ok is null then
      raise exception 'bonus_source: not a purchase a bonus can have paid for' using errcode = 'check_violation';
    end if;
  elsif new.payment_id is not null then
    select true into v_ok from public.debt_payments p join public.debts d on d.debt_id = p.debt_id
     where p.payment_id = new.payment_id and d.user_id = new.user_id;
    if v_ok is null then
      raise exception 'bonus_source: not one of your payments' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$function$;
create trigger bonus_uses_source before insert or update of transaction_id, payment_id, user_id on public.bonus_uses
  for each row execute function public.check_bonus_use_source();

-- ── the balance can never be below zero, on any day ──────────────────────────

create or replace function public.assert_bonus_balance(p_user uuid)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare
  v_start   date;
  v_opening bigint;
  v_low     bigint;
begin
  -- Two saves at once would each see the balance without the other. The second waits
  -- here, and the queries after it then see what the first one stored.
  perform pg_advisory_xact_lock(hashtextextended('bonus:' || p_user::text, 0));
  if not exists (select 1 from public.bonus_uses where user_id = p_user) then return; end if;

  select make_date(start_year, 1, 1), opening_balance_vnd into v_start, v_opening
    from public.bonus_tracking where user_id = p_user;
  if v_start is null or exists (select 1 from public.bonus_uses where user_id = p_user and used_date < v_start) then
    raise exception 'bonus_start: a use is older than the start' using errcode = 'check_violation';
  end if;

  -- Only a use lowers it, so its days are the only ones that can go wrong. What came
  -- in on that day counts.
  select min(v_opening
       + coalesce((select sum(b.amount_vnd) from public.bonuses b
                    where b.user_id = p_user and b.received_date between v_start and d.used_date), 0)
       - (select sum(u.amount_vnd) from public.bonus_uses u where u.user_id = p_user and u.used_date <= d.used_date))
    into v_low
    from (select distinct used_date from public.bonus_uses where user_id = p_user) d;
  if v_low < 0 then
    raise exception 'bonus_balance: % short', -v_low using errcode = 'check_violation';
  end if;

  if exists (select 1 from public.bonus_uses u join public.investment_transactions t on t.transaction_id = u.transaction_id
              where u.user_id = p_user and not exists (select 1 from public.investment_transactions s where s.renewed_from_transaction_id = t.transaction_id)
              group by t.transaction_id, t.amount_vnd having sum(u.amount_vnd) > t.amount_vnd)
     or exists (select 1 from public.bonus_uses u join public.debt_payments p on p.payment_id = u.payment_id
              where u.user_id = p_user group by p.payment_id, p.amount_vnd having sum(u.amount_vnd) > p.amount_vnd) then
    raise exception 'bonus_part: more bonus than the amount paid' using errcode = 'check_violation';
  end if;
end;
$function$;
revoke all on function public.assert_bonus_balance(uuid) from public, anon, authenticated;

create or replace function public.check_bonus_balance()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  perform public.assert_bonus_balance(case when tg_op = 'DELETE' then old.user_id else new.user_id end);
  return null;
end;
$function$;

-- At commit, so that one save changing several rows is judged by where it ends.
create constraint trigger bonuses_balance after update of amount_vnd, received_date or delete on public.bonuses
  deferrable initially deferred for each row execute function public.check_bonus_balance();
create constraint trigger bonus_uses_balance after insert or update of amount_vnd, used_date, transaction_id, payment_id on public.bonus_uses
  deferrable initially deferred for each row execute function public.check_bonus_balance();
create constraint trigger bonus_tracking_balance after update or delete on public.bonus_tracking
  deferrable initially deferred for each row execute function public.check_bonus_balance();

-- ── a use follows the row it paid for ────────────────────────────────────────

-- Paid whole by the bonus, a purchase corrected from 20 to 15 gives 5 back. Corrected
-- upwards, the extra is other money: a bonus is never spent unasked. Paid partly, the
-- part stays as the user split it, and is refused above if it no longer fits.
create or replace function public.follow_bonus_source()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare
  v_old_date date;
  v_new_date date;
  v_user     uuid;
begin
  if tg_table_name = 'debt_payments' then
    v_old_date := old.paid_date; v_new_date := new.paid_date;
    update public.bonus_uses u set used_date = v_new_date, updated_at = now()
     where u.payment_id = new.payment_id and u.used_date = v_old_date and v_new_date <> v_old_date;
    update public.bonus_uses u set amount_vnd = new.amount_vnd, updated_at = now()
     where u.payment_id = new.payment_id and u.amount_vnd = old.amount_vnd and new.amount_vnd < old.amount_vnd;
    select user_id into v_user from public.bonus_uses where payment_id = new.payment_id limit 1;
    if v_user is not null then perform public.assert_bonus_balance(v_user); end if;
    return null;
  end if;
  -- A deposit going into its next term keeps its row and moves its dates and amount
  -- on, with the term that ended copied out beside it. The row then no longer says
  -- what was paid in, so nothing about the use is read from it.
  if exists (select 1 from public.investment_transactions s where s.renewed_from_transaction_id = new.transaction_id) then
    return null;
  end if;
  v_old_date := old.investment_date; v_new_date := new.investment_date;
  update public.bonus_uses u set used_date = v_new_date, updated_at = now()
   where u.transaction_id = new.transaction_id and u.used_date = v_old_date and v_new_date <> v_old_date;
  update public.bonus_uses u set amount_vnd = new.amount_vnd, updated_at = now()
   where u.transaction_id = new.transaction_id and u.amount_vnd = old.amount_vnd and new.amount_vnd < old.amount_vnd;
  update public.bonus_uses u set category = case new.asset_type when 'bank' then 'savings' else new.asset_type end, updated_at = now()
   where u.transaction_id = new.transaction_id and new.asset_type is distinct from old.asset_type;
  perform public.assert_bonus_balance(new.user_id);
  return null;
end;
$function$;
-- Nearly every purchase has no bonus in it, and then the trigger is not even queued.
create or replace function public.has_bonus_use(p_id uuid)
 returns boolean language sql stable security definer set search_path to ''
as $function$ select exists (select 1 from public.bonus_uses where transaction_id = p_id or payment_id = p_id) $function$;
revoke all on function public.has_bonus_use(uuid) from public;
grant execute on function public.has_bonus_use(uuid) to authenticated, service_role;

create constraint trigger investment_transactions_bonus_follows after update of amount_vnd, investment_date, asset_type on public.investment_transactions
  deferrable initially deferred for each row
  when ((old.amount_vnd is distinct from new.amount_vnd or old.investment_date is distinct from new.investment_date or old.asset_type is distinct from new.asset_type)
        and public.has_bonus_use(new.transaction_id))
  execute function public.follow_bonus_source();
create constraint trigger debt_payments_bonus_follows after update of amount_vnd, paid_date on public.debt_payments
  deferrable initially deferred for each row
  when ((old.amount_vnd is distinct from new.amount_vnd or old.paid_date is distinct from new.paid_date) and public.has_bonus_use(new.payment_id))
  execute function public.follow_bonus_source();

-- A book rolled into one deposit deletes its other tranches. The money did not come
-- back, so their uses go to the deposit that now holds it.
create or replace function public.keep_bonus_use_on_collapse()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  update public.bonus_uses set transaction_id = old.deposit_group_id, updated_at = now() where transaction_id = old.transaction_id;
  return old;
end;
$function$;
create trigger investment_transactions_bonus_collapse before delete on public.investment_transactions
  for each row when (old.deposit_group_id is not null and old.deposit_group_id <> old.transaction_id and current_setting('app.collapse_write', true) = '1')
  execute function public.keep_bonus_use_on_collapse();

-- ── a purchase or a payment made with a bonus, as one save ───────────────────

-- The row goes in exactly as the caller's own insert would put it: same columns, same
-- row-level security, same triggers. With it, or not at all, goes its bonus part.
create or replace function public.record_from_bonus(p_table text, p_row jsonb, p_bonus_vnd bigint)
 returns jsonb language plpgsql set search_path to ''
as $function$
declare
  v_cols text;
  v_row  jsonb;
  v_id   uuid;
  v_tx   boolean := p_table = 'investment_transactions';
begin
  if p_table not in ('investment_transactions', 'debt_payments') then
    raise exception 'bonus_source: unknown table' using errcode = 'check_violation';
  end if;
  if p_bonus_vnd is null or p_bonus_vnd <= 0 or p_bonus_vnd > (p_row->>'amount_vnd')::bigint then
    raise exception 'bonus_part: more bonus than the amount paid' using errcode = 'check_violation';
  end if;
  select string_agg(quote_ident(k), ', ') into v_cols from jsonb_object_keys(p_row) k;
  execute format('insert into public.%I as r (%s) select %s from jsonb_populate_record(null::public.%I, $1) returning to_jsonb(r)', p_table, v_cols, v_cols, p_table)
    into v_row using p_row;
  v_id := (v_row->>case when v_tx then 'transaction_id' else 'payment_id' end)::uuid;
  insert into public.bonus_uses (user_id, used_date, amount_vnd, category, transaction_id, payment_id)
  values (auth.uid(), (v_row->>case when v_tx then 'investment_date' else 'paid_date' end)::date, p_bonus_vnd,
          case when not v_tx then 'debt' when v_row->>'asset_type' = 'bank' then 'savings' else v_row->>'asset_type' end,
          case when v_tx then v_id end, case when not v_tx then v_id end);
  return v_row;
end;
$function$;
revoke all on function public.record_from_bonus(text, jsonb, bigint) from public, anon;
grant execute on function public.record_from_bonus(text, jsonb, bigint) to authenticated;

-- ── a year's total beside its bonuses ────────────────────────────────────────

-- p_covers: whether the total already holds the bonuses written down for that year.
-- Asked only when there are some it says nothing about, and then it must be answered.
create or replace function public.set_bonus_year_total(p_year integer, p_amount_vnd bigint, p_note text, p_covers boolean default null)
 returns void language plpgsql set search_path to ''
as $function$
declare
  v_user  uuid := auth.uid();
begin
  if p_covers is null
     and not exists (select 1 from public.bonus_year_totals where user_id = v_user and bonus_year = p_year)
     and exists (select 1 from public.bonuses where user_id = v_user and bonus_year = p_year) then
    raise exception 'bonus_year: say whether it holds the bonuses' using errcode = 'check_violation';
  end if;
  insert into public.bonus_year_totals (user_id, bonus_year, amount_vnd, note) values (v_user, p_year, p_amount_vnd, p_note)
  on conflict (user_id, bonus_year) do update set amount_vnd = excluded.amount_vnd, note = excluded.note, updated_at = now();
  if p_covers is not null then
    update public.bonuses set in_year_total = p_covers, updated_at = now()
     where user_id = v_user and bonus_year = p_year and in_year_total is distinct from p_covers;
  end if;
end;
$function$;
revoke all on function public.set_bonus_year_total(integer, bigint, text, boolean) from public, anon;
grant execute on function public.set_bonus_year_total(integer, bigint, text, boolean) to authenticated;

create or replace function public.check_bonus_year_total()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare
  v_user uuid := coalesce(new.user_id, old.user_id);
begin
  if exists (select 1 from public.bonuses b join public.bonus_year_totals t on t.user_id = b.user_id and t.bonus_year = b.bonus_year
              where b.user_id = v_user and b.in_year_total
              group by t.bonus_year, t.amount_vnd having sum(b.amount_vnd) > t.amount_vnd) then
    raise exception 'bonus_year_total: smaller than the bonuses in it' using errcode = 'check_violation';
  end if;
  return null;
end;
$function$;
create constraint trigger bonuses_year_total after insert or update of amount_vnd, bonus_year, in_year_total on public.bonuses
  deferrable initially deferred for each row when (new.in_year_total) execute function public.check_bonus_year_total();
create constraint trigger bonus_year_totals_hold after update of amount_vnd on public.bonus_year_totals
  deferrable initially deferred for each row execute function public.check_bonus_year_total();

-- Without its total, a year is the sum of its bonuses again.
create or replace function public.release_bonus_year()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  update public.bonuses set in_year_total = false, updated_at = now()
   where user_id = old.user_id and bonus_year = old.bonus_year and in_year_total;
  return null;
end;
$function$;
create trigger bonus_year_totals_release after delete on public.bonus_year_totals
  for each row execute function public.release_bonus_year();

-- "In the total" means nothing in a year that has none.
create or replace function public.bonus_in_total_needs_total()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if not exists (select 1 from public.bonus_year_totals where user_id = new.user_id and bonus_year = new.bonus_year) then
    new.in_year_total := false;
  end if;
  return new;
end;
$function$;
create trigger bonuses_in_total before insert or update of in_year_total, bonus_year on public.bonuses
  for each row when (new.in_year_total) execute function public.bonus_in_total_needs_total();

-- ── a settlement and the income of its month ─────────────────────────────────

-- The salary stays as the user typed it. What a month really has is worked out on
-- every read, so correcting, deleting or moving a settlement has nothing to put back.
create or replace function public.check_month_income(p_user uuid, p_year integer, p_month integer)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare
  v_salary bigint;
  v_net    bigint;
begin
  select salary_vnd into v_salary from public.monthly_plans where user_id = p_user and year = p_year and month = p_month;
  if v_salary is null then
    if exists (select 1 from public.tax_settlements where user_id = p_user and pay_year = p_year and pay_month = p_month and income_status in ('adjusted', 'included')) then
      raise exception 'tax_income: the month has no plan' using errcode = 'check_violation';
    end if;
    return;
  end if;
  select coalesce(sum(case kind when 'refund' then amount_vnd else -amount_vnd end), 0) into v_net
    from public.tax_settlements where user_id = p_user and pay_year = p_year and pay_month = p_month and income_status = 'adjusted';
  if v_net < 0 and v_salary + v_net < 0 then
    raise exception 'tax_income_negative: more tax than income' using errcode = 'check_violation';
  end if;
end;
$function$;
revoke all on function public.check_month_income(uuid, integer, integer) from public, anon, authenticated;

create or replace function public.check_settlement_income()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  perform public.check_month_income(new.user_id, new.pay_year, new.pay_month);
  return null;
end;
$function$;
create constraint trigger tax_settlements_income after insert or update on public.tax_settlements
  deferrable initially deferred for each row when (new.pay_year is not null) execute function public.check_settlement_income();

create or replace function public.check_plan_income()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if tg_op = 'DELETE' then
    -- The month has no income to hold them against any more: to be settled again when it has.
    update public.tax_settlements set income_status = 'pending', updated_at = now()
     where user_id = old.user_id and pay_year = old.year and pay_month = old.month and income_status in ('adjusted', 'included');
  else
    perform public.check_month_income(new.user_id, new.year, new.month);
  end if;
  return null;
end;
$function$;
create constraint trigger monthly_plans_tax_income after update of salary_vnd on public.monthly_plans
  deferrable initially deferred for each row execute function public.check_plan_income();
create trigger monthly_plans_tax_pending after delete on public.monthly_plans
  for each row execute function public.check_plan_income();

-- The income of a month and what it holds of each settlement, in one save:
-- p_statuses is {settlement_id: 'adjusted' | 'included'}.
create or replace function public.set_plan_income(p_plan_id uuid, p_salary_vnd bigint, p_statuses jsonb)
 returns public.monthly_plans language plpgsql set search_path to ''
as $function$
declare
  v_plan public.monthly_plans;
begin
  update public.monthly_plans set salary_vnd = p_salary_vnd, updated_at = now() where id = p_plan_id and user_id = auth.uid() returning * into v_plan;
  if not found then raise exception 'tax_income: plan not found' using errcode = 'no_data_found'; end if;
  if exists (select 1 from jsonb_each_text(p_statuses) s where s.value not in ('adjusted', 'included')) then
    raise exception 'tax_income: unknown answer' using errcode = 'check_violation';
  end if;
  update public.tax_settlements t set income_status = s.value, updated_at = now()
    from jsonb_each_text(p_statuses) s
   where t.settlement_id = s.key::uuid and t.user_id = v_plan.user_id and t.pay_year = v_plan.year and t.pay_month = v_plan.month
     and t.income_status is distinct from s.value;
  return v_plan;
end;
$function$;
revoke all on function public.set_plan_income(uuid, bigint, jsonb) from public, anon;
grant execute on function public.set_plan_income(uuid, bigint, jsonb) to authenticated;

-- A settlement that turns out to be in the income already, with what that income is:
-- taking its effect away alone would quietly raise the month. Null when there is none.
create or replace function public.edit_settlement_with_income(p_id uuid, p_row jsonb, p_income_vnd bigint)
 returns uuid language plpgsql set search_path to ''
as $function$
declare
  v_new    public.tax_settlements;
  v_others bigint;
begin
  select * into v_new from public.tax_settlements where settlement_id = p_id and user_id = auth.uid() for update;
  if not found then return null; end if;
  v_new := jsonb_populate_record(v_new, p_row);
  update public.tax_settlements set tax_year = v_new.tax_year, kind = v_new.kind, amount_vnd = v_new.amount_vnd, pay_year = v_new.pay_year,
    pay_month = v_new.pay_month, income_status = v_new.income_status, note = v_new.note, updated_at = now() where settlement_id = p_id and user_id = auth.uid();
  select coalesce(sum(case kind when 'refund' then amount_vnd else -amount_vnd end), 0) into v_others from public.tax_settlements
   where user_id = auth.uid() and pay_year = v_new.pay_year and pay_month = v_new.pay_month and income_status = 'adjusted';
  if p_income_vnd - v_others <= 0 then raise exception 'tax_income_negative: no income left' using errcode = 'check_violation'; end if;
  update public.monthly_plans set salary_vnd = p_income_vnd - v_others, updated_at = now()
   where user_id = auth.uid() and year = v_new.pay_year and month = v_new.pay_month;
  if not found then raise exception 'tax_income: the month has no plan' using errcode = 'check_violation'; end if;
  return p_id;
end;
$function$;
revoke all on function public.edit_settlement_with_income(uuid, jsonb, bigint) from public, anon;
grant execute on function public.edit_settlement_with_income(uuid, jsonb, bigint) to authenticated;
