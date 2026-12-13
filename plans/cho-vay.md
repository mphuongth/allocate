# Cho vay (money lent out) — plan

Use case: the owner lends a friend 100,000,000 ₫ with interest. The friend
repays any amount, at any time. When the total received reaches the agreed
total (principal + interest), the loan is done.

## Decisions (owner, round 2)

1. **Flexible repayment.** No schedule, no monthly installment. The owner
   records each amount received.
2. **Simple interest on the original principal**, fixed up front:
   `total = principal + principal × rate/year × termMonths / 12`.
   The app suggests the total; the owner can edit it (e.g. round to 110tr).
   The total does not change if the friend pays early or late.
3. **Lent money does not count toward any goal.**
4. **No source link in v1.** The owner records the bank withdrawal / CCQ sale
   as today, then creates the loan. (Old PR 2 dropped.)

5. **Late payment: no automatic penalty.** Past the due date the loan reads
   "Quá hạn N ngày"; the total stays as agreed. To charge more, the owner
   presses **Gia hạn** (extend): N more months, the app suggests
   `principal still out × rate × N / 12` on top of the total, the owner can
   edit it, and the save is an edit of `term_months` and `total_due_vnd`.
   (Civil Code 2015, Art. 466 allows 150 % of the rate on overdue principal
   unless agreed otherwise — the app does not apply it; owner to verify.)

## Consequence: a separate table, not `debts`

The `debts` engine is schedule-based (due dates, per-period interest,
reducing/flat). The lent loan is now much simpler: one total, a list of
receipts, `remaining = total − Σ received`. Forcing it into `debts` would need
nullable columns and new constraints on a table that just shipped. A small
separate model is cleaner and cannot break debts.

```
loans_given(loan_id, user_id, borrower_name, principal_vnd, annual_rate_pct,
            term_months, total_due_vnd, lent_date, due_date, note, ...)
loan_receipts(receipt_id, loan_id, received_date, amount_vnd, created_at)
```
- `total_due_vnd >= principal_vnd`; `due_date = lent_date + term_months`.
- RLS as in debts (receipts owned through the parent loan).
- Rate warning above 20 %/year (Civil Code 2015, Art. 468 — owner to verify).

## Net worth rule

What is counted as an asset is **principal not yet recovered**, not the full
remaining total — future interest is not money the owner has yet.

Each receipt is split **proportionally**: `principal part = amount ×
principal / total`. Example: 100tr lent, total 110tr, friend pays 11tr →
10tr principal + 1tr interest; asset = 90tr. Interest received shows as
"Lãi đã nhận". The asset line is "Cho vay" in the Net Worth card, counted in
`totalAssets` (and the snapshot), not in any goal.

Effect on the day of lending: the withdrawal removes 100tr, the loan adds
100tr back → net worth unchanged.

## Status

- `paid_off`: Σ received ≥ total (an overpayment is refused, as with debts).
- `overdue`: today (`todayIso()`) > due_date and not paid off.
- `due_soon`: due_date within 7 days.
- otherwise `on_track`.

## PRs

### PR 1 — Lent loans (this is the whole v1) — DONE
- Migration + `supabase/tests` for constraints and RLS.
- `lib/loansGiven.ts` (TDD, `lines: 100` coverage like the other money modules):
  `suggestedTotal`, `loanStatus` (received, remaining, principal recovered,
  interest received, status), `parseLoanInput`, `parseReceiptInput`, overpay check.
- Routes `api/v1/loans-given` (CRUD) + `/[id]/receipts`.
- Overview: `loans` + `totalLent` added to `totalAssets`.
- UI: "Cho vay" section on assets: list, create/edit form (principal, rate,
  term → suggested total, editable), detail with receipts and "Ghi nhận tiền
  nhận", "Gia hạn". Component tests for copy and states.
- E2E: one smoke-free round-trip only if overview wiring can't be pinned by unit tests.

### Later (not now)
- Link to the source withdrawal (bank / CCQ) and show its cost.
- Monthly plan: expected inflow.
- Write-off (xóa nợ khó đòi).

## Done when

- Lend 100tr at 10 %/year for 12 months → total suggested 110tr.
- Net worth: −100tr (withdrawal) +100tr (loan) = unchanged.
- Receipts of 30tr + 80tr → "Đã thu đủ"; interest received 10tr.
- Past the due date with money still owed → "Quá hạn".
- Debts and all existing tests unchanged.
