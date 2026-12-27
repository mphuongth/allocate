-- Where a recurring saving goes ("Techcombank – Tích luỹ"), apart from what the user
-- calls it. The form asked for both in one field, so a saving made from a goal had
-- the goal's name where the bank belonged. Optional; existing names stay as they are.
alter table public.recurring_savings
  add column if not exists product text
  check (product is null or char_length(product) between 1 and 255);
