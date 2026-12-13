# Cho vay (money lent out) — plan

Use case: the owner lends a friend 100,000,000 ₫, with interest, repaid in
several installments. The money comes from a bank deposit withdrawal, a fund
(CCQ) sale, or both.

## Context — what already exists

- **Debts** (`20261208000001_debts.sql`, `lib/debts.ts`, #801/#802): the
  *opposite* direction — money the user owes. The math engine is already
  direction-neutral: terms (principal, `none`/`reducing`/`flat`, rate, term,
  agreed payment, first due date) + a payment ledger, replayed into
  outstanding / interest paid / next due / overdue. Balance is derived, never
  stored. Lending is the same math seen from the other side.
- **Withdrawals** (`investment_transactions`, `transaction_type='withdrawal'`):
  bank withdrawal (`lib/bankWithdrawal.ts`) and fund sale (`lib/fundWithdrawal.ts`)
  already exist, with `affects_progress` for goal progress.
- **Precedent for "cash left a holding but is still mine"**: the merge holding
  pool (`held_for_merge`) — a flagged withdrawal whose amount is added back to
  net worth and the goal so the value never dips.

## The core problem

Today, a withdrawal removes the money from `totalAssets`. If the owner sells
100M of CCQ to lend it, net worth drops by 100M — but the money is not lost, it
became a **receivable** (khoản phải thu). The feature must:

1. count what the friend still owes as an **asset**;
2. link the source withdrawals to the loan, so the drop and the new asset
   cancel out (no double count, no false dip in the net-worth history);
3. track repayments (interest + principal) and show overdue installments.

## Decisions (recommended — owner to confirm)

1. **Reuse the `debts` table, add `direction text check (direction in
   ('borrowed','lent')) default 'borrowed'`.** Reuses the engine, the payment
   ledger, routes, forms and RLS. Cost: every consumer of `debts` must filter
   by direction (3 reads today: dashboard overview, monthly plan, debts routes).
   Alternative: a separate `loans_given` table — cleaner names, but duplicates
   ~all of #801. Recommend reuse.
2. **Receivable = principal still owed + interest due and unpaid** (same rule
   as a liability). Future interest is not an asset yet.
3. **Receivable counts in `totalAssets`** (and in the snapshot), shown as its
   own line "Cho vay" in the Net Worth card — not mixed into bank/fund.
4. **Funding = link, not new money.** A withdrawal gets `funded_loan_id uuid
   references debts(debt_id)`. A linked withdrawal's principal is not lost; the
   loan's receivable replaces it. Loan principal may differ from the sum of
   sources (part could be cash on hand) — that is allowed, just shown.
5. **Goal progress**: default `affects_progress = true` (lent money is not
   working toward the goal). Optional: let the owner keep it on the goal. Ask.
6. **Repayment does not create an investment.** Same as debts: the app has no
   cash account. After recording a repayment, offer a shortcut "Gửi lại vào
   sổ / mua CCQ" that opens the existing add-transaction sheet, prefilled.
7. **Rate cap 20 %/year for `lent`** — Vietnam Civil Code 2015, Art. 468 caps
   agreed interest between individuals at 20 %/year. Validation warning, not a
   hard legal opinion; owner should verify with a legal source.

## PRs (independent, increasing risk)

### PR 1 — Lent loans as a receivable (no source link yet)
- Migration: `debts.direction` (default `'borrowed'`, backfill nothing).
  `lender` column is reused as "người vay" (label only) for `lent`.
- `lib/debts.ts`: `buildDebtsOverview` returns direction; new
  `totalReceivable(debts)`; `debtInstallmentsForMonth` only `borrowed`.
- Overview: liabilities = `borrowed` only; receivable added to `totalAssets`.
- UI: "Cho vay" section (reuse `DebtsSection` / form / detail with copy
  changes: "Người vay", "Đã thu", "Còn phải thu", "Quá hạn thu").
- TDD (lib first): receivable math = mirror of liability; borrowed-only
  liabilities; plan installments exclude `lent`; component test of the
  section copy. Extend the debts E2E only if needed for the overview round-trip.

### PR 2 — Fund the loan from a bank deposit / CCQ sale
- Migration: `investment_transactions.funded_loan_id` (nullable FK, on delete
  set null). Constraint: only on `withdrawal` rows.
- Create-loan form gets step "Tiền lấy từ đâu?": pick one or more holdings,
  amount per source. Bank uses `previewBankWithdrawal` (received vs principal —
  early withdrawal can lose interest); fund uses `fundCostBasis` (fees, tax).
- One RPC `create_lent_loan_with_sources` → loan + withdrawals atomically
  (same reason as the merge RPC: no half-done state).
- Show the **cost of each source** before confirm: interest forfeited on an
  early bank withdrawal; redemption fee / tax on a fund sale. This answers
  "rút ngân hàng hay bán CCQ?" with numbers, not advice.
- TDD: lib test that net worth is unchanged on the day of lending (minus real
  costs only); RPC test in `supabase/tests`; component test of the source step.

### PR 3 — Monthly plan: expected inflow
- `lent` installments show in the plan month as **expected income** ("Dự kiến
  thu"), not as an expense. Separate from debts' outflow lines.
- TDD: `lentInstallmentsForMonth` mirrors `debtInstallmentsForMonth`.

### Later (not now)
- Flexible loan with no schedule (friend pays "khi nào có"): needs daily
  interest accrual instead of per-due-date. Today's engine is per due date.
- Write-off (xóa nợ khó đòi): mark a loan as lost → receivable leaves assets.

## Open questions for the owner

1. Repayment shape: fixed monthly installments (fits today's engine), or
   irregular amounts at any time? If irregular → "Later" item becomes PR 1.
2. Interest method between friends: usually `flat` or simple interest on what
   is left (`reducing`)? Both are supported.
3. Goal: lent money still counts toward the goal, or not?
4. Is PR 2 (source link) worth it, or is "record the withdrawal, then record
   the loan" with a manual note enough for v1?

## Done when

- Lending 100M funded by a CCQ sale leaves net worth unchanged (except real
  fees/forfeited interest), shows "Cho vay 100.000.000 ₫" in assets.
- Recording each repayment lowers the receivable by its principal part and
  shows interest earned; a missed due date shows "Quá hạn".
- Existing debts (borrowed) behave exactly as before — all current debts tests
  stay green.
