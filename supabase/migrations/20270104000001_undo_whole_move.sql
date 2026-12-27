-- One move is undone whole.
--
-- move_deposit_to_funds writes one (withdrawal, purchase) pair per fund. Deleting a
-- purchase took its own withdrawal along and left the other pairs: a book of
-- 7,000,000 settled into two funds came back holding 4,999,999 with the second fund
-- still bought from it. A move the user made once is one thing to undo.
--
-- What makes the pairs one move is that they were written together: they draw on the
-- same deposit and share created_at, the clock of the transaction that inserted them.
-- Nothing rewrites created_at, and an edit of the move (edit_sale) leaves it alone, so
-- no column has to be added and no past move has to be tagged.
--
-- As a trigger, not a second statement of the route: whoever deletes one purchase, and
-- however, the rest goes in the same transaction or the whole delete is refused. What
-- can refuse is what already did: units of a fund sold since, a withdrawal from the
-- deposit that was opened, a renewal.
--
-- SECURITY DEFINER because a signed-in user cannot read auth.users; it only ever
-- touches rows of the owner of the row just deleted.
--
-- Covered by supabase/tests/undo_whole_move.test.sql (`npm run test:db`).
create or replace function public.undo_whole_move()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  -- A renewal keeps the closed cycle as history, with what was moved out during it. The
  -- deposit went on with the rest, so the money has no holding to come back to. (The
  -- account's own deletion takes everything, history included.)
  if exists (select 1 from public.investment_transactions s
              where s.transaction_id = old.parent_transaction_id and s.renewed_from_transaction_id is not null)
     and exists (select 1 from auth.users u where u.id = old.user_id) then
    raise exception 'undo move: the deposit this money came from was renewed since, so the move cannot be undone'
      using errcode = 'check_violation';
  end if;

  delete from public.investment_transactions p
   using public.investment_transactions w
   where w.parent_transaction_id = old.parent_transaction_id
     and w.created_at = old.created_at
     and w.user_id = old.user_id
     and w.transaction_type = 'withdrawal'
     and p.user_id = old.user_id
     and p.transaction_id = w.moved_to_fund_tx_id;
  return null;
end;
$$;

revoke all on function public.undo_whole_move() from public, anon, authenticated;

drop trigger if exists investment_transactions_undo_whole_move on public.investment_transactions;
create trigger investment_transactions_undo_whole_move
  after delete on public.investment_transactions
  for each row
  when (old.moved_to_fund_tx_id is not null and old.parent_transaction_id is not null)
  execute function public.undo_whole_move();
