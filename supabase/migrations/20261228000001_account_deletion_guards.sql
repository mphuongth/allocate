-- Two delete guards that made some accounts undeletable (#873).
--
-- Both keep refusing everything they refused before; no data is touched.

-- ── A deposit that was moved into a fund ─────────────────────────────────────
--
-- The withdrawal that paid for a fund purchase may not be deleted while the
-- purchase stands (20261001000001). An account cascade removes both, but row by
-- row: when it reaches the withdrawal first — which is what happens once the
-- purchase has been corrected, since an update moves its row — the purchase is
-- still there and the whole deletion was refused.
--
-- Same carve-out as the other guards on this table (20260812000001): the
-- cascade starts by removing the auth.users row, so an owner that no longer
-- exists is what tells it apart from a hand-made delete. SECURITY DEFINER
-- because a signed-in user cannot read auth.users.

create or replace function public.refuse_orphaning_moved_purchase()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.investment_transactions
     where transaction_id = old.moved_to_fund_tx_id
  ) and exists (select 1 from auth.users u where u.id = old.user_id) then
    raise exception 'move to fund: this withdrawal paid for a fund purchase — delete the purchase to undo the move'
      using errcode = 'check_violation';
  end if;
  return old;
end;
$$;

revoke all on function public.refuse_orphaning_moved_purchase() from public, anon, authenticated;

-- ── A book promised to a successor ───────────────────────────────────────────
--
-- This check runs at commit, as whoever committed. For a deletion through
-- Supabase Auth that is Auth's own role, which has no access to this table, so
-- the read failed and took the deletion with it. The other checks that run at
-- commit are already SECURITY DEFINER; the body is unchanged (20260811000001).

create or replace function public.enforce_successor_after_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.investment_transactions
     where transaction_id = old.successor_deposit_tx_id
  ) then
    raise exception 'successor book: this book is promised to a successor, so cancel the handover before deleting it'
      using errcode = 'check_violation';
  end if;
  -- Taking the successor along in the same statement is not a way around it
  -- either: what the guard is really protecting is the book, so its tranches
  -- must be gone too. An account cascade satisfies that; a two-row delete of
  -- anchor + successor, leaving the tranches behind, does not.
  if exists (
    select 1 from public.investment_transactions
     where deposit_group_id = old.transaction_id
  ) then
    raise exception 'successor book: this book still holds tranches, so it cannot be deleted out from under them'
      using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

revoke all on function public.enforce_successor_after_delete() from public, anon, authenticated;
