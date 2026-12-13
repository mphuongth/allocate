-- Loans given (cho vay): money the user lent to someone, and the money they
-- received back.
--
-- The mirror of debts (20261208000001), but deliberately simpler, because a
-- loan to a friend has no schedule: the borrower pays any amount, at any time.
-- The agreement is a principal, a yearly rate, a term and the TOTAL to get
-- back. lib/loansGiven suggests the total (principal + simple interest on it
-- for the term); the user may round it, so it is stored as agreed.
--
-- What has come back, what is still to come and how much of it is principal
-- are DERIVED from the receipts in lib/loansGiven — never stored — so an
-- edited or deleted receipt can't leave a cached balance disagreeing with the
-- ledger. The principal not yet back is an asset on the dashboard.
--
-- Like debts, this is a tracker: recording a receipt writes no
-- investment_transaction and moves no goal.

create table if not exists public.loans_given (
  loan_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  borrower_name text not null check (length(btrim(borrower_name)) between 1 and 200),
  note text check (note is null or length(note) <= 2000),
  principal_vnd bigint not null check (principal_vnd > 0),
  -- 0 is a real case: an interest-free loan to family.
  annual_rate_pct numeric(6, 3) not null default 0
    check (annual_rate_pct >= 0 and annual_rate_pct <= 100),
  -- Due on lent_date plus this many months. Extending a loan raises it.
  term_months smallint not null check (term_months between 1 and 600),
  total_due_vnd bigint not null,
  lent_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The total is what comes back; it can't be less than what went out, or the
  -- principal share of a receipt (principal / total) would exceed the receipt.
  constraint loans_given_total_covers_principal check (total_due_vnd >= principal_vnd)
);

comment on table public.loans_given is
  'Money the user lent. What is still owed to them is derived from loan_receipts in lib/loansGiven.';

create index if not exists loans_given_user_id_idx on public.loans_given (user_id);

alter table public.loans_given enable row level security;

create policy "loans_given_select" on public.loans_given
  for select to authenticated using (user_id = auth.uid());
create policy "loans_given_insert" on public.loans_given
  for insert to authenticated with check (user_id = auth.uid());
create policy "loans_given_update" on public.loans_given
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "loans_given_delete" on public.loans_given
  for delete to authenticated using (user_id = auth.uid());

-- ── receipts ─────────────────────────────────────────────────────────────────

create table if not exists public.loan_receipts (
  receipt_id uuid primary key default gen_random_uuid(),
  -- No user_id of its own: ownership is the parent loan's, through RLS below,
  -- so a receipt can never name one owner while its loan names another.
  loan_id uuid not null references public.loans_given(loan_id) on delete cascade,
  received_date date not null,
  amount_vnd bigint not null check (amount_vnd > 0),
  created_at timestamptz not null default now()
);

comment on table public.loan_receipts is
  'One row per amount received back on a loan the user gave.';

create index if not exists loan_receipts_loan_received_idx on public.loan_receipts (loan_id, received_date);

alter table public.loan_receipts enable row level security;

create policy "loan_receipts_select" on public.loan_receipts
  for select to authenticated
  using (loan_id in (select loan_id from public.loans_given where user_id = auth.uid()));
create policy "loan_receipts_insert" on public.loan_receipts
  for insert to authenticated
  with check (loan_id in (select loan_id from public.loans_given where user_id = auth.uid()));
create policy "loan_receipts_update" on public.loan_receipts
  for update to authenticated
  using (loan_id in (select loan_id from public.loans_given where user_id = auth.uid()))
  with check (loan_id in (select loan_id from public.loans_given where user_id = auth.uid()));
create policy "loan_receipts_delete" on public.loan_receipts
  for delete to authenticated
  using (loan_id in (select loan_id from public.loans_given where user_id = auth.uid()));
