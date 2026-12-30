-- The service role can delete a bank deposit again.
--
-- restore_opening_balance runs before every delete of a bank deposit. For a caller
-- that is not a signed-in user it first asks auth.users whether the account is still
-- there, because an account's own deletion has no month to give money back to. The
-- service role is such a caller and cannot read auth.users, so each of its deletes
-- was refused with "permission denied for table users", whether or not the deposit
-- had anything to do with an opening balance.
--
-- The app deletes as the signed-in user and an account goes through the auth admin
-- API, so no user met this. The E2E helpers delete as the service role and do not
-- look at the answer: their cleanup left every bank deposit behind and the nightly
-- suite failed on what earlier tests had left.
--
-- The one question the trigger cannot ask as its caller is asked by a function that
-- can. The trigger itself still runs as the caller, so every rule on the tables
-- applies to what it writes, as before.
--
-- Covered by supabase/tests/service_role_deletes_deposit.test.sql (`npm run test:db`).
create or replace function public.account_exists(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (select 1 from auth.users where id = p_user_id);
$$;

-- Not for a signed-in user: it would tell whether any id is an account.
revoke all on function public.account_exists(uuid) from public, anon, authenticated;
grant execute on function public.account_exists(uuid) to service_role;

create or replace function public.restore_opening_balance()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare v_link public.opening_balance_deposits;
begin
  -- Everything goes with a deleted account; only its cascade runs as the owner. There is
  -- no month to give back to then, and writing one would break the deletion.
  if current_user not in ('authenticated', 'anon') then
    if not public.account_exists(old.user_id) then return old; end if;
  end if;
  for v_link in select * from public.opening_balance_deposits where transaction_id = old.transaction_id loop
    if current_setting('app.collapse_write', true) = '1' and old.deposit_group_id is distinct from old.transaction_id then
      -- The book is made into one deposit: the money is still there, in its anchor.
      perform set_config('app.opening_balance_write', '1', true);
      insert into public.opening_balance_deposits (balance_id, transaction_id, user_id, amount_vnd)
        values (v_link.balance_id, old.deposit_group_id, v_link.user_id, v_link.amount_vnd)
      on conflict (balance_id, transaction_id) do update set amount_vnd = public.opening_balance_deposits.amount_vnd + excluded.amount_vnd;
      delete from public.opening_balance_deposits where balance_id = v_link.balance_id and transaction_id = old.transaction_id;
      perform set_config('app.opening_balance_write', '', true);
    else
      perform public.set_opening_balance_part(v_link.balance_id, old.transaction_id, 0);
    end if;
  end loop;
  return old;
end;
$$;
