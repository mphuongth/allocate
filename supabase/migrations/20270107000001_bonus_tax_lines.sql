-- What tax did to a bonus after it came in. Some years a company pays the whole
-- bonus and takes the tax later, in parts, with a refund a year on; some years it
-- takes the tax first and the gross is never known. Both are only written down:
-- what was kept is worked out from these rows (lib/bonuses) and stored nowhere.

-- ── the bonus ────────────────────────────────────────────────────────────────

alter table public.bonuses
  add column if not exists bonus_year integer,
  add column if not exists tax_at_receipt text not null default 'unknown'
    check (tax_at_receipt in ('not_withheld', 'withheld', 'unknown')),
  add column if not exists tax_settled boolean not null default false;

-- A bonus written down before this is filed where the app has shown it so far.
update public.bonuses set bonus_year = extract(year from received_date)::integer where bonus_year is null;
alter table public.bonuses alter column bonus_year set not null;

comment on column public.bonuses.bonus_year is 'The year the bonus is for, which can differ from the year it was received.';
comment on column public.bonuses.amount_vnd is 'What came in on received_date, before the rows of bonus_tax_lines.';
comment on column public.bonuses.tax_settled is 'Set by the user: no more tax will be taken or refunded.';

-- ── its tax lines ────────────────────────────────────────────────────────────

create table if not exists public.bonus_tax_lines (
  line_id uuid primary key default gen_random_uuid(),
  -- No user_id and no year of its own: both are the bonus's, so a refund two
  -- years on still counts in the year of the bonus.
  bonus_id uuid not null references public.bonuses(bonus_id) on delete cascade,
  line_date date not null,
  kind text not null check (kind in ('deduction', 'refund')),
  amount_vnd bigint not null check (amount_vnd > 0),
  note text check (note is null or length(note) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bonus_tax_lines is
  'Tax taken from a bonus after it came in, or given back. The amount is always positive; kind says which way it went.';

create index if not exists bonus_tax_lines_bonus_date_idx on public.bonus_tax_lines (bonus_id, line_date);

alter table public.bonus_tax_lines enable row level security;

create policy "bonus_tax_lines_select" on public.bonus_tax_lines
  for select to authenticated
  using (bonus_id in (select bonus_id from public.bonuses where user_id = auth.uid()));
create policy "bonus_tax_lines_insert" on public.bonus_tax_lines
  for insert to authenticated
  with check (bonus_id in (select bonus_id from public.bonuses where user_id = auth.uid()));
create policy "bonus_tax_lines_update" on public.bonus_tax_lines
  for update to authenticated
  using (bonus_id in (select bonus_id from public.bonuses where user_id = auth.uid()))
  with check (bonus_id in (select bonus_id from public.bonuses where user_id = auth.uid()));
create policy "bonus_tax_lines_delete" on public.bonus_tax_lines
  for delete to authenticated
  using (bonus_id in (select bonus_id from public.bonuses where user_id = auth.uid()));

grant select, insert, update, delete on public.bonus_tax_lines to authenticated;
grant all on public.bonus_tax_lines to service_role;
