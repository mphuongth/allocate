-- Assign several Unallocated holdings to one goal, all or nothing (#863).
--
-- One call is one transaction, so a holding that cannot move undoes the others.
-- Each kind of holding moves the way its single assign already does: a fund
-- through assign_fund_bucket, an accumulating book through update_deposit_book
-- (the whole group), any other holding by its own row. The triggers on
-- investment_transactions (goal ownership, finished goals, successor books,
-- recurring links) therefore apply unchanged.
--
-- Additive: nothing calls this until the new code is deployed.
create or replace function public.assign_holdings_to_goal(
  p_goal_id uuid,
  p_fund_ids uuid[],
  p_transaction_ids uuid[]
)
returns void
-- INVOKER: RLS confines the rows, as it does for the single assigns.
security invoker
language plpgsql
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_id uuid;
  v_group uuid;
begin
  if v_user is null then
    raise exception 'assign holdings: no session' using errcode = 'insufficient_privilege';
  end if;
  if not exists (
    select 1 from public.savings_goals g where g.goal_id = p_goal_id and g.user_id = v_user
  ) then
    raise exception 'assign holdings: goal not found' using errcode = 'insufficient_privilege';
  end if;

  -- In id order, so two of these calls queue instead of crossing.
  for v_id in select distinct x from unnest(p_fund_ids) as x order by x loop
    if not exists (select 1 from public.assign_fund_bucket(v_id, null, p_goal_id)) then
      raise exception 'assign holdings: fund is not unallocated' using errcode = 'no_data_found';
    end if;
  end loop;

  for v_id in select distinct x from unnest(p_transaction_ids) as x order by x loop
    -- Only from Unallocated: a holding another tab has moved since stays there.
    select t.deposit_group_id into v_group
      from public.investment_transactions t
     where t.transaction_id = v_id
       and t.user_id = v_user
       and t.transaction_type = 'investment'
       and t.fund_id is null
       and t.renewed_from_transaction_id is null
       and t.goal_id is null;
    if not found then
      raise exception 'assign holdings: holding is not unallocated' using errcode = 'no_data_found';
    end if;

    if v_group is not null then
      perform public.update_deposit_book(
        p_tx_id => v_id,
        p_set_goal => true, p_goal_id => p_goal_id,
        p_set_expiry => false, p_expiry_date => null,
        p_set_amount => false, p_amount_vnd => null,
        p_set_rate => false, p_interest_rate => null,
        p_set_investment => false, p_investment_date => null,
        p_set_notes => false, p_notes => null
      );
    else
      update public.investment_transactions t
         set goal_id = p_goal_id, updated_at = now()
       where t.transaction_id = v_id and t.user_id = v_user and t.goal_id is null;
      if not found then
        raise exception 'assign holdings: holding is not unallocated' using errcode = 'no_data_found';
      end if;
    end if;
  end loop;
end;
$$;

comment on function public.assign_holdings_to_goal(uuid, uuid[], uuid[]) is
  'Moves several Unallocated holdings (funds by fund id, others by transaction id) into one goal in one transaction: all of them or none (#863).';

revoke all on function public.assign_holdings_to_goal(uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.assign_holdings_to_goal(uuid, uuid[], uuid[]) to authenticated;
