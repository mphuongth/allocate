-- What part of a receipt was principal is decided the day it is recorded.
--
-- It used to be worked out on every read from the loan's CURRENT terms, so
-- extending a loan (a bigger total) moved principal and interest between
-- receipts already in the past: 3m received on 10m at 6 % read as 2,830,189 +
-- 169,811, and as 2,820,649 + 179,351 after one month was added.
--
-- Interest is not stored: it is exactly amount - principal, and a second column
-- could only disagree. NULL means "not decided yet", which lib/loansGiven still
-- works out, so a receipt written by a server from before this column is safe.
alter table public.loan_receipts
  add column if not exists principal_vnd bigint;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'loan_receipts_principal_within_amount') then
    alter table public.loan_receipts add constraint loan_receipts_principal_within_amount
      check (principal_vnd is null or principal_vnd between 0 and amount_vnd);
  end if;
end $$;

comment on column public.loan_receipts.principal_vnd is
  'Principal part of the receipt, fixed when it was recorded; the rest is interest.';

-- Fix today's split for existing receipts: the share of the running total, so
-- the parts add up with no rounding drift. The split a loan had before an
-- extension made earlier was never stored and cannot be recovered.
with running as (
  select r.receipt_id, l.principal_vnd as principal, l.total_due_vnd as total,
         sum(r.amount_vnd) over w as upto, r.amount_vnd as amount
    from public.loan_receipts r
    join public.loans_given l using (loan_id)
   where r.principal_vnd is null
  window w as (partition by r.loan_id order by r.received_date, r.created_at, r.receipt_id)
)
update public.loan_receipts t
   set principal_vnd = round(least(upto, total)::numeric * principal / total)
                     - round(least(upto - amount, total)::numeric * principal / total)
  from running
 where t.receipt_id = running.receipt_id;
