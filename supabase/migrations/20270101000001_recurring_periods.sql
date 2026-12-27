-- A recurring plan (a saving, or a fund's DCA) that changes, pauses or ends from a
-- month on, without touching the months before it.
--
-- Until now an item held one amount for every month. Changing it wrote the old one
-- into the EARLIER PLANS THAT EXISTED; a past month planned later silently took the
-- new amount. There was no pause at all, and a DCA had no first or last month.
--
-- Both are kept as rules here and written into each plan as the rows every reader
-- already knows (recurring_saving_overrides, plan_dca_amounts, plan_dca_skips), so
-- the totals, the goal values and the DCA seeding need no second set of rules.

-- "Every month before `until_month` was planned at `amount_vnd`", down to the row before.
create table if not exists public.recurring_amount_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  saving_id uuid references public.recurring_savings(saving_id) on delete cascade,
  fund_id uuid references public.funds(id) on delete cascade,
  until_month date not null check (extract(day from until_month) = 1),
  amount_vnd bigint not null check (amount_vnd > 0),
  created_at timestamptz not null default now(),
  check ((saving_id is null) <> (fund_id is null)),
  unique (saving_id, until_month),
  unique (fund_id, until_month)
);

-- Months an item is not planned in: [from_month, to_month), open at either end.
create table if not exists public.recurring_off_periods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  saving_id uuid references public.recurring_savings(saving_id) on delete cascade,
  fund_id uuid references public.funds(id) on delete cascade,
  kind text not null check (kind in ('not_started', 'paused', 'ended')),
  from_month date check (extract(day from from_month) = 1),
  to_month date check (extract(day from to_month) = 1),
  -- The plans this period took the item out of, with the month's own amount it had
  -- (null: none). Resuming puts back exactly these; a month skipped by hand stays so.
  touched jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check ((saving_id is null) <> (fund_id is null)),
  check (from_month is null or to_month is null or from_month < to_month),
  check (from_month is not null or to_month is not null)
);
create unique index if not exists recurring_off_periods_one_open_saving
  on public.recurring_off_periods (saving_id) where to_month is null;
create unique index if not exists recurring_off_periods_one_open_fund
  on public.recurring_off_periods (fund_id) where to_month is null;
create index if not exists recurring_off_periods_user_idx on public.recurring_off_periods (user_id);
create index if not exists recurring_amount_history_user_idx on public.recurring_amount_history (user_id);

alter table public.recurring_amount_history enable row level security;
alter table public.recurring_off_periods enable row level security;
create policy "recurring_amount_history_own" on public.recurring_amount_history
  for all to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
    and (saving_id is null or saving_id in (select s.saving_id from public.recurring_savings s where s.user_id = (select auth.uid())))
    and (fund_id is null or fund_id in (select f.id from public.funds f where f.user_id = (select auth.uid()))));
create policy "recurring_off_periods_own" on public.recurring_off_periods
  for all to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
    and (saving_id is null or saving_id in (select s.saving_id from public.recurring_savings s where s.user_id = (select auth.uid())))
    and (fund_id is null or fund_id in (select f.id from public.funds f where f.user_id = (select auth.uid()))));
revoke all on public.recurring_amount_history, public.recurring_off_periods from anon;
grant select, insert, update, delete on public.recurring_amount_history, public.recurring_off_periods to authenticated, service_role;

-- The amount a month was given by the history, or null when the item's own amount applies.
create or replace function public.historic_amount(p_saving_id uuid, p_fund_id uuid, p_month date)
returns bigint language sql stable security invoker set search_path = '' as $$
  select amount_vnd from public.recurring_amount_history
   where (saving_id = p_saving_id or fund_id = p_fund_id) and until_month > p_month
   order by until_month limit 1
$$;

-- Whether money was recorded for the item in that month, in the plan or before it existed.
create or replace function public.recurring_month_has_money(p_saving_id uuid, p_fund_id uuid, p_plan_id uuid, p_month date)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.investment_transactions t
     where t.transaction_type = 'investment'
       and (t.plan_id = p_plan_id or (t.plan_id is null and t.plan_month = p_month))
       and (t.recurring_saving_id = p_saving_id
            or (t.fund_id = p_fund_id and t.asset_type = 'fund' and t.units is not null))
  ) or exists (
    select 1 from public.recurring_saving_fulfillments f
     where f.recurring_saving_id = p_saving_id and f.ym = to_char(p_month, 'YYYY-MM')
  )
$$;

/**
 * Call before giving the item `p_new_amount` from `p_month` on. The months before it
 * keep what they had, planned already or not; a later change that was on record is
 * replaced. `p_month` null: the new amount is for every month, so nothing is kept.
 */
create or replace function public.keep_amount_before(p_saving_id uuid, p_fund_id uuid, p_month date, p_new_amount bigint)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_user uuid; v_goal uuid; v_base bigint; v_before bigint; v_pins jsonb; r record;
begin
  if p_saving_id is not null then
    select user_id, goal_id, amount_vnd into v_user, v_goal, v_base from public.recurring_savings where saving_id = p_saving_id for update;
  else
    select user_id, dca_goal_id, dca_monthly_amount_vnd into v_user, v_goal, v_base from public.funds where id = p_fund_id for update;
  end if;
  if v_user is null or v_base is null then return; end if;

  v_before := coalesce(public.historic_amount(p_saving_id, p_fund_id, (p_month - interval '1 month')::date), v_base);
  select coalesce(jsonb_object_agg(p.id, h.amount), '{}'::jsonb) into v_pins
    from public.monthly_plans p
    cross join lateral (select make_date(p.year, p.month, 1) as ym) m
    cross join lateral (select public.historic_amount(p_saving_id, p_fund_id, m.ym) as amount) h
   where p.user_id = v_user and (p_month is null or m.ym >= p_month) and h.amount is not null
     and not public.recurring_month_has_money(p_saving_id, p_fund_id, p.id, m.ym);

  delete from public.recurring_amount_history
   where (saving_id = p_saving_id or fund_id = p_fund_id) and (p_month is null or until_month >= p_month);

  -- An amount written by the history is not the month's own: from here on the month
  -- follows the item again, unless its money is in. After the history, which would
  -- otherwise put it back (restore_historic_amount).
  for r in select key::uuid as plan_id, value::bigint as amount from jsonb_each_text(v_pins) loop
    delete from public.recurring_saving_overrides
     where plan_id = r.plan_id and recurring_saving_id = p_saving_id and monthly_amount_override_vnd = r.amount;
    update public.plan_dca_amounts set is_override = false
     where plan_id = r.plan_id and fund_id = p_fund_id and is_override and amount_vnd = r.amount;
  end loop;

  if p_month is null then return; end if;
  if v_before is distinct from p_new_amount then
    insert into public.recurring_amount_history (user_id, saving_id, fund_id, until_month, amount_vnd)
    values (v_user, p_saving_id, p_fund_id, p_month, v_before);
  end if;

  -- The earlier plans that exist are pinned now; one made later is given its amount on creation.
  if p_saving_id is not null then
    insert into public.recurring_saving_overrides (plan_id, recurring_saving_id, monthly_amount_override_vnd)
    select p.id, p_saving_id, coalesce(public.historic_amount(p_saving_id, null, make_date(p.year, p.month, 1)), v_base)
      from public.monthly_plans p where p.user_id = v_user and make_date(p.year, p.month, 1) < p_month
    on conflict (plan_id, recurring_saving_id) do nothing;
  else
    update public.plan_dca_amounts a set is_override = true
      from public.monthly_plans p
     where a.plan_id = p.id and p.user_id = v_user and a.fund_id = p_fund_id and not a.is_override
       and make_date(p.year, p.month, 1) < p_month;
    insert into public.plan_dca_amounts (plan_id, fund_id, goal_id, amount_vnd, is_override)
    select p.id, p_fund_id, v_goal, coalesce(public.historic_amount(null, p_fund_id, make_date(p.year, p.month, 1)), v_base), true
      from public.monthly_plans p where p.user_id = v_user and make_date(p.year, p.month, 1) < p_month
    on conflict (plan_id, fund_id) do nothing;
  end if;
end;
$$;

-- Take the item out of one plan. Returns what `touched` should remember, or null when nothing was done.
create or replace function public.skip_recurring_month(p_saving_id uuid, p_fund_id uuid, p_plan_id uuid, p_month date)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_had bigint;
begin
  if public.recurring_month_has_money(p_saving_id, p_fund_id, p_plan_id, p_month) then return null; end if;
  if p_saving_id is not null then
    select monthly_amount_override_vnd into v_had from public.recurring_saving_overrides
     where plan_id = p_plan_id and recurring_saving_id = p_saving_id;
    if v_had = 0 then return null; end if;
    insert into public.recurring_saving_overrides (plan_id, recurring_saving_id, monthly_amount_override_vnd)
    values (p_plan_id, p_saving_id, 0)
    on conflict (plan_id, recurring_saving_id) do update set monthly_amount_override_vnd = 0, updated_at = now();
    return jsonb_build_object(p_plan_id, v_had);
  end if;
  if exists (select 1 from public.plan_dca_skips where plan_id = p_plan_id and fund_id = p_fund_id) then return null; end if;
  insert into public.plan_dca_skips (plan_id, fund_id) values (p_plan_id, p_fund_id);
  delete from public.investment_transactions
   where plan_id = p_plan_id and fund_id = p_fund_id and asset_type = 'fund' and is_dca_seeded and units is null;
  return jsonb_build_object(p_plan_id, null);
end;
$$;

/**
 * Leave the item out of the plans of [p_from, p_to). Recorded money, and the month it
 * is in, stay. A pause that turns into an end keeps the months it already covers.
 */
create or replace function public.set_recurring_off(p_saving_id uuid, p_fund_id uuid, p_kind text, p_from date, p_to date default null)
returns public.recurring_off_periods language plpgsql security invoker set search_path = '' as $$
declare
  v_user uuid; v_off public.recurring_off_periods; v_one jsonb; r record;
begin
  if p_saving_id is not null then
    select user_id into v_user from public.recurring_savings where saving_id = p_saving_id for update;
  else
    select user_id into v_user from public.funds where id = p_fund_id and is_dca for update;
  end if;
  if v_user is null then raise exception 'recurring: item not found' using errcode = 'no_data_found'; end if;

  select * into v_off from public.recurring_off_periods
   where (saving_id = p_saving_id or fund_id = p_fund_id) and to_month is null;
  if found and p_to is null then
    update public.recurring_off_periods
       set kind = p_kind, from_month = least(from_month, p_from) where id = v_off.id returning * into v_off;
  else
    insert into public.recurring_off_periods (user_id, saving_id, fund_id, kind, from_month, to_month)
    values (v_user, p_saving_id, p_fund_id, p_kind, p_from, p_to) returning * into v_off;
  end if;

  for r in
    select p.id, make_date(p.year, p.month, 1) as ym from public.monthly_plans p
     where p.user_id = v_user
       and (v_off.from_month is null or make_date(p.year, p.month, 1) >= v_off.from_month)
       and (v_off.to_month is null or make_date(p.year, p.month, 1) < v_off.to_month)
  loop
    v_one := public.skip_recurring_month(p_saving_id, p_fund_id, r.id, r.ym);
    if v_one is not null then
      update public.recurring_off_periods set touched = touched || v_one where id = v_off.id returning * into v_off;
    end if;
  end loop;
  return v_off;
end;
$$;

-- Plan the item again from `p_from`: the open period ends there, and its later months come back as they were.
create or replace function public.resume_recurring(p_saving_id uuid, p_fund_id uuid, p_from date)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_off public.recurring_off_periods; v_historic bigint; r record;
begin
  select * into v_off from public.recurring_off_periods
   where (saving_id = p_saving_id or fund_id = p_fund_id) and to_month is null for update;
  if not found then return; end if;

  for r in
    select p.id, make_date(p.year, p.month, 1) as ym, (v_off.touched ->> p.id::text)::bigint as had
      from public.monthly_plans p
     where p.user_id = v_off.user_id and v_off.touched ? p.id::text and make_date(p.year, p.month, 1) >= p_from
  loop
    if p_saving_id is not null then
      v_historic := coalesce(r.had, public.historic_amount(p_saving_id, null, r.ym));
      if v_historic is null then
        delete from public.recurring_saving_overrides
         where plan_id = r.id and recurring_saving_id = p_saving_id and monthly_amount_override_vnd = 0;
      else
        update public.recurring_saving_overrides set monthly_amount_override_vnd = v_historic, updated_at = now()
         where plan_id = r.id and recurring_saving_id = p_saving_id and monthly_amount_override_vnd = 0;
      end if;
    else
      delete from public.plan_dca_skips where plan_id = r.id and fund_id = p_fund_id and parked_in_tx_id is null;
    end if;
    v_off.touched := v_off.touched - r.id::text;
  end loop;

  if v_off.from_month is not null and v_off.from_month >= p_from then
    delete from public.recurring_off_periods where id = v_off.id;
  else
    update public.recurring_off_periods set to_month = p_from, touched = v_off.touched where id = v_off.id;
  end if;
end;
$$;

-- A plan made after a rule was set follows it from the start.
create or replace function public.apply_recurring_periods()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_month date := make_date(new.year, new.month, 1); v_one jsonb; r record;
begin
  insert into public.recurring_saving_overrides (plan_id, recurring_saving_id, monthly_amount_override_vnd)
  select new.id, s.saving_id, public.historic_amount(s.saving_id, null, v_month)
    from public.recurring_savings s
   where s.user_id = new.user_id and public.historic_amount(s.saving_id, null, v_month) is not null
  on conflict (plan_id, recurring_saving_id) do nothing;
  insert into public.plan_dca_amounts (plan_id, fund_id, goal_id, amount_vnd, is_override)
  select new.id, f.id, f.dca_goal_id, public.historic_amount(null, f.id, v_month), true
    from public.funds f
   where f.user_id = new.user_id and f.is_dca and public.historic_amount(null, f.id, v_month) is not null
  on conflict (plan_id, fund_id) do nothing;

  for r in
    select * from public.recurring_off_periods o
     where o.user_id = new.user_id and (o.from_month is null or o.from_month <= v_month) and (o.to_month is null or o.to_month > v_month)
  loop
    v_one := public.skip_recurring_month(r.saving_id, r.fund_id, new.id, v_month);
    if v_one is not null then
      update public.recurring_off_periods set touched = touched || v_one where id = r.id;
    end if;
  end loop;
  return null;
end;
$$;
-- Before monthly_plans_adopt_contributions (triggers run by name): filing money
-- pins the month's amount, which has to be the one the month had.
drop trigger if exists monthly_plans_0_recurring_periods on public.monthly_plans;
create trigger monthly_plans_0_recurring_periods
  after insert on public.monthly_plans
  for each row execute function public.apply_recurring_periods();

-- A month put back to the default takes the amount it had, not the one set later.
create or replace function public.restore_historic_amount()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare v_amount bigint;
begin
  if pg_trigger_depth() > 1 then return null; end if;
  select public.historic_amount(old.recurring_saving_id, null, make_date(p.year, p.month, 1)) into v_amount
    from public.monthly_plans p where p.id = old.plan_id;
  if v_amount is not null and exists (select 1 from public.recurring_savings where saving_id = old.recurring_saving_id) then
    insert into public.recurring_saving_overrides (plan_id, recurring_saving_id, monthly_amount_override_vnd)
    values (old.plan_id, old.recurring_saving_id, v_amount)
    on conflict (plan_id, recurring_saving_id) do nothing;
  end if;
  return null;
end;
$$;
drop trigger if exists recurring_saving_overrides_restore_historic on public.recurring_saving_overrides;
create trigger recurring_saving_overrides_restore_historic
  after delete on public.recurring_saving_overrides
  for each row execute function public.restore_historic_amount();

-- A fund whose DCA is switched off keeps no rule, so one started again starts clean.
create or replace function public.forget_dca_periods()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.plan_dca_skips s using public.recurring_off_periods o
   where o.fund_id = new.id and s.fund_id = new.id and s.parked_in_tx_id is null and o.touched ? s.plan_id::text;
  delete from public.recurring_amount_history where fund_id = new.id;
  delete from public.recurring_off_periods where fund_id = new.id;
  return null;
end;
$$;
drop trigger if exists funds_forget_dca_periods on public.funds;
create trigger funds_forget_dca_periods
  after update of is_dca on public.funds
  for each row when (old.is_dca and not new.is_dca) execute function public.forget_dca_periods();

-- The last month money was recorded for each of the caller's recurring plans, by
-- saving or fund id: a plan can be ended only after it, and one that has any is
-- ended rather than deleted.
create or replace function public.last_recorded_months()
returns table (item_id uuid, last_month date) language sql stable security invoker set search_path = '' as $$
  select x.item_id, max(x.ym)
    from (
      select coalesce(t.recurring_saving_id, case when t.asset_type = 'fund' and t.units is not null then t.fund_id end) as item_id,
             coalesce(make_date(p.year, p.month, 1), t.plan_month) as ym
        from public.investment_transactions t
        left join public.monthly_plans p on p.id = t.plan_id
       where t.user_id = (select auth.uid()) and t.transaction_type = 'investment'
      union all
      select f.recurring_saving_id, to_date(f.ym || '-01', 'YYYY-MM-DD')
        from public.recurring_saving_fulfillments f where f.user_id = (select auth.uid())
    ) x
   where x.item_id is not null and x.ym is not null
   group by x.item_id
$$;

revoke all on function public.last_recorded_months() from public, anon;
grant execute on function public.last_recorded_months() to authenticated, service_role;
revoke all on function public.historic_amount(uuid, uuid, date) from public, anon;
revoke all on function public.recurring_month_has_money(uuid, uuid, uuid, date) from public, anon;
revoke all on function public.keep_amount_before(uuid, uuid, date, bigint) from public, anon;
revoke all on function public.skip_recurring_month(uuid, uuid, uuid, date) from public, anon;
revoke all on function public.set_recurring_off(uuid, uuid, text, date, date) from public, anon;
revoke all on function public.resume_recurring(uuid, uuid, date) from public, anon;
grant execute on function public.historic_amount(uuid, uuid, date) to authenticated, service_role;
grant execute on function public.recurring_month_has_money(uuid, uuid, uuid, date) to authenticated, service_role;
grant execute on function public.keep_amount_before(uuid, uuid, date, bigint) to authenticated, service_role;
grant execute on function public.skip_recurring_month(uuid, uuid, uuid, date) to authenticated, service_role;
grant execute on function public.set_recurring_off(uuid, uuid, text, date, date) to authenticated, service_role;
grant execute on function public.resume_recurring(uuid, uuid, date) to authenticated, service_role;
