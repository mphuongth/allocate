-- Debts: loans and installment purchases, and the payments made on them.
--
-- Until now the Net Worth card showed a "Liabilities" line that was always 0,
-- because the app had nowhere to record what the user owes. This adds it.
--
-- A debt is the agreement as signed: principal, how interest is charged, the
-- term, the agreed monthly payment and the first due date. The payments are
-- what actually happened. What is still owed is DERIVED from the two in
-- lib/debts — never stored — so recording, editing or deleting a payment can't
-- leave a cached balance disagreeing with the ledger it came from.
--
-- Three interest methods, because the three look alike on a contract and give
-- different balances:
--
--   none      0 % installment (trả góp 0 %): each payment is all principal.
--   reducing  bank loan (dư nợ giảm dần): a month's interest is charged on the
--             principal still outstanding.
--   flat      consumer finance (lãi phẳng): a month's interest is charged on the
--             ORIGINAL principal, every month, however much is left.
--
-- Like the savings challenge, this is a tracker: recording a payment writes no
-- investment_transaction and moves no goal. The app tracks investments, not a
-- cash account, so there is no balance for a payment to come out of.

create table if not exists public.debts (
  debt_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  debt_name text not null check (length(btrim(debt_name)) between 1 and 200),
  -- 'loan' (vay) or 'installment' (mua trả góp). Only a label today; the money
  -- math reads interest_method, so a 0 % bank loan and a 0 % phone agree.
  kind text not null check (kind in ('loan', 'installment')),
  lender text check (lender is null or length(lender) <= 200),
  principal_vnd bigint not null check (principal_vnd > 0),
  interest_method text not null check (interest_method in ('none', 'reducing', 'flat')),
  annual_rate_pct numeric(6, 3) not null default 0
    check (annual_rate_pct >= 0 and annual_rate_pct <= 100),
  term_months smallint not null check (term_months between 1 and 600),
  -- Stored as agreed, not recomputed: lenders round, add fees, and a contract's
  -- number is the one the user pays. lib/debts suggests a value when creating.
  monthly_payment_vnd bigint not null check (monthly_payment_vnd > 0),
  -- Installment k falls due on this date plus k - 1 months (day clamped to the
  -- month's end), so the due day is this date's day.
  first_due_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 'none' means 0 %, and an interest method means a positive rate. A
  -- 'reducing' loan at 0 % is a 'none' loan described two ways.
  constraint debts_rate_matches_method
    check ((interest_method = 'none') = (annual_rate_pct = 0))
);

comment on table public.debts is
  'Loans and installment purchases. Outstanding balance is derived from debt_payments in lib/debts.';

create index if not exists debts_user_id_idx on public.debts (user_id);

alter table public.debts enable row level security;

create policy "debts_select" on public.debts
  for select to authenticated using (user_id = auth.uid());
create policy "debts_insert" on public.debts
  for insert to authenticated with check (user_id = auth.uid());
create policy "debts_update" on public.debts
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "debts_delete" on public.debts
  for delete to authenticated using (user_id = auth.uid());

-- ── payments ─────────────────────────────────────────────────────────────────

create table if not exists public.debt_payments (
  payment_id uuid primary key default gen_random_uuid(),
  -- No user_id of its own: ownership is the parent debt's, through RLS below,
  -- so a payment can never name one owner while its debt names another.
  debt_id uuid not null references public.debts(debt_id) on delete cascade,
  paid_date date not null,
  amount_vnd bigint not null check (amount_vnd > 0),
  created_at timestamptz not null default now()
);

comment on table public.debt_payments is
  'One row per payment recorded against a debt. Replayed in paid_date order by lib/debts.';

-- Every read is "the payments of these debts, in date order".
create index if not exists debt_payments_debt_paid_idx on public.debt_payments (debt_id, paid_date);

alter table public.debt_payments enable row level security;

create policy "debt_payments_select" on public.debt_payments
  for select to authenticated
  using (debt_id in (select debt_id from public.debts where user_id = auth.uid()));
create policy "debt_payments_insert" on public.debt_payments
  for insert to authenticated
  with check (debt_id in (select debt_id from public.debts where user_id = auth.uid()));
create policy "debt_payments_update" on public.debt_payments
  for update to authenticated
  using (debt_id in (select debt_id from public.debts where user_id = auth.uid()))
  with check (debt_id in (select debt_id from public.debts where user_id = auth.uid()));
create policy "debt_payments_delete" on public.debt_payments
  for delete to authenticated
  using (debt_id in (select debt_id from public.debts where user_id = auth.uid()));
