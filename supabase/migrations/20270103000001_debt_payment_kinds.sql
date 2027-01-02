-- A debt payment says what it is.
--
-- Until now every recorded payment counted as one period: paying 1,000,000 of a
-- 7,465,512 installment moved the debt on to the next period and its due date.
-- lib/debts now settles a period by the money paid toward it, and needs three
-- things only the user knows:
--
--   kind           installment (all or part of a period) or extra principal,
--                  which lowers the balance and settles no period.
--   interest_vnd   the interest in the payment by the lender's statement. NULL:
--                  worked out from the debt's own terms, and shown as an estimate.
--   closes_period  the lender calls the period met although less than the agreed
--                  payment was paid (a rounded or re-priced installment).
--
-- Rows recorded before keep kind NULL and with it the meaning they were recorded
-- with, one period each. Guessing which of them were part payments would move
-- due dates and balances nobody asked to change; editing one gives it a kind.
--
-- Covered by supabase/tests/debts.test.sql (`npm run test:db`).

alter table public.debt_payments
  add column if not exists kind text,
  add column if not exists interest_vnd bigint,
  add column if not exists closes_period boolean not null default false;

alter table public.debt_payments
  drop constraint if exists debt_payments_kind_shape;
alter table public.debt_payments
  add constraint debt_payments_kind_shape check (
    (kind is null or kind in ('installment', 'extra_principal'))
    and (interest_vnd is null or (interest_vnd >= 0 and interest_vnd <= amount_vnd))
    and (not closes_period or coalesce(kind = 'installment', false))
  );

comment on column public.debt_payments.kind is
  'installment, or extra_principal. NULL on rows recorded before 20270103000001: each settles one period.';
comment on column public.debt_payments.interest_vnd is
  'Interest in this payment by the lender''s statement. NULL = estimated from the terms by lib/debts.';
comment on column public.debt_payments.closes_period is
  'The lender counts the period as met although less than the agreed payment was paid.';
