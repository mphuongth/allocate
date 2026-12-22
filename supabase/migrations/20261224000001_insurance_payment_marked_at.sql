-- The instant "paid" was pressed for a premium, next to the date it was paid on
-- (#907).
--
-- last_payment_date is the payment day the user picks, so money recorded on that
-- same day could not be told apart: set aside before the premium was marked paid
-- (it funded the cycle just closed) or after (it funds the next one).
-- updated_at cannot say, because every edit of the member moves it.
--
-- NULL for payments marked before this migration: their moment was never
-- recorded, so their same-day money keeps counting toward the next cycle.
-- prev_last_payment_marked_at is the undo snapshot, like prev_last_payment_date.
alter table public.insurance_members
  add column if not exists last_payment_marked_at timestamptz,
  add column if not exists prev_last_payment_marked_at timestamptz;

comment on column public.insurance_members.last_payment_marked_at is
  'When last_payment_date was marked as paid. Money recorded on the payment day before this instant belongs to the cycle just paid. NULL when unknown.';
