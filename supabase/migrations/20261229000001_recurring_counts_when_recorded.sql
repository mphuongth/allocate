-- A recurring saving is a plan, not money saved. Until now every month that had
-- arrived was added to assets and to the goal whether or not the user recorded
-- it, so setting up a 2m plan raised net worth by 2m on the spot. From here a
-- month counts once it is recorded (a deposit, or a fulfillment naming one).
--
-- Months already counted for existing accounts are kept: dropping them would
-- lower net worth and goals overnight for money that was, as far as we can
-- tell, saved. They are marked per saving, up to the last month that has fully
-- passed. The current month is left out: it can still be recorded.
alter table public.recurring_savings
  add column if not exists auto_counted_through date;

comment on column public.recurring_savings.auto_counted_through is
  'Months up to this one were counted without being recorded, under the rule before 2026-12-29. NULL: only recorded months count.';

update public.recurring_savings
   set auto_counted_through =
         (date_trunc('month', now() at time zone 'Asia/Ho_Chi_Minh') - interval '1 month')::date
 where auto_counted_through is null;
