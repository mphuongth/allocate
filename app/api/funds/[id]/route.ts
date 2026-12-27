import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { readJsonBody } from '@/lib/apiBody'
import { todayIso } from '@/lib/dates'
import { parseFundPayload, dcaGoalOwnershipError, unpriceableFundCodeError } from '@/lib/fundPayload'

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data: fund, error } = await supabase
    .from('funds')
    .select('*')
    .eq('id', id)
    .eq('user_id', user.id)
    .single()

  if (error || !fund) {
    return NextResponse.json({ error: 'Fund not found' }, { status: 404 })
  }

  return NextResponse.json(fund)
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response

  // `dca` is null when the caller omitted is_dca — partial-update semantics, so
  // a name/NAV edit from the Add/Edit form preserves the existing DCA config
  // rather than silently wiping it. The toggle/amount/goal handlers always send
  // is_dca, so they're unaffected.
  const payload = parseFundPayload(parsed.body, 'update')
  if (!payload.ok) return payload.response
  const { fund: fields, dca } = payload

  // Read the stored pricing state so the code check only fires on a real
  // transition — see unpriceableFundCodeError. A miss here is not a 404: the
  // update below already scopes by id + user_id and reports a missing row.
  const { data: previous } = await supabase
    .from('funds')
    .select('code, nav_auto_sync, nav, is_dca, dca_monthly_amount_vnd')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle()

  const unpriceable = await unpriceableFundCodeError(fields, previous)
  if (unpriceable) return unpriceable

  const update: Record<string, unknown> = { ...fields }
  if (dca) {
    Object.assign(update, dca)
    if (dca.dca_goal_id) {
      const denied = await dcaGoalOwnershipError(supabase, dca.dca_goal_id, user.id)
      if (denied) return denied
    }
  }

  // The library has no month of its own: a new amount counts from this month on, and
  // the months before keep theirs.
  const thisMonth = `${todayIso().slice(0, 7)}-01`
  if (previous?.is_dca && dca?.is_dca && dca.dca_monthly_amount_vnd && dca.dca_monthly_amount_vnd !== previous.dca_monthly_amount_vnd) {
    const { error: keepError } = await supabase.rpc('keep_amount_before', {
      p_saving_id: null, p_fund_id: id, p_month: thisMonth, p_new_amount: dca.dca_monthly_amount_vnd,
    })
    if (keepError) return NextResponse.json({ error: 'Failed to update fund' }, { status: 500 })
  }

  // Disabling is a cross-table state change: the fund config and every pending
  // seeded allocation must commit (or roll back) together. The RPC also takes
  // the same row lock used by plan seeding, so a concurrent plan load cannot
  // commit a stale pending row after this cleanup finishes.
  const disablingDca = dca?.is_dca === false
  const result = disablingDca
    ? await supabase
        .rpc('disable_fund_dca', {
          p_fund_id: id,
          p_name: update.name,
          p_code: update.code,
          p_fund_type: update.fund_type,
          // The RPC always writes a price, so "not sent" has to be spelled out as
          // the stored one.
          p_nav: update.nav ?? previous?.nav ?? null,
          // undefined when the caller didn't send the flag; the RPC coalesces a
          // null back to the stored value rather than switching sync off.
          p_nav_auto_sync: update.nav_auto_sync ?? null,
        })
        .single()
    : await supabase
        .from('funds')
        .update(update)
        .eq('id', id)
        .eq('user_id', user.id)
        .select()
        .single()

  const { data: fund, error } = result

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json({ error: 'Code already exists' }, { status: 409 })
    }
    // Zero rows matched: the regular update path surfaces this as PGRST116 (from
    // .single()), the disable RPC as P0002 (no_data_found). Both mean the fund
    // doesn't exist or isn't the caller's — a 404, not a generic 500, and it
    // avoids disclosing whether a foreign fund exists. (This is why the `if
    // (!fund)` guard below never fires for the update path — .single() reports a
    // zero-row result as an error, not null data.)
    if (error.code === 'P0002' || error.code === 'PGRST116') {
      return NextResponse.json({ error: 'Fund not found' }, { status: 404 })
    }
    return NextResponse.json({ error: 'Failed to update fund' }, { status: 500 })
  }

  if (!fund) {
    return NextResponse.json({ error: 'Fund not found' }, { status: 404 })
  }

  // A DCA that starts now is not owed for the months already gone. Without that
  // on record every earlier plan would ask for it, so it is turned off again.
  if (previous && !previous.is_dca && dca?.is_dca) {
    const { error: startError } = await supabase.rpc('set_recurring_off', {
      p_saving_id: null, p_fund_id: id, p_kind: 'not_started', p_from: null, p_to: thisMonth,
    })
    if (startError) {
      console.error('[funds] could not set the first DCA month', startError.message)
      await supabase.from('funds').update({ is_dca: false, dca_monthly_amount_vnd: null, dca_goal_id: null }).eq('id', id).eq('user_id', user.id)
      return NextResponse.json({ error: 'Failed to update fund' }, { status: 500 })
    }
  }

  return NextResponse.json(fund)
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data: fund } = await supabase
    .from('funds')
    .select('id')
    .eq('id', id)
    .eq('user_id', user.id)
    .single()

  if (!fund) {
    return NextResponse.json({ error: 'Fund not found' }, { status: 404 })
  }

  const { error } = await supabase.from('funds').delete().eq('id', id).eq('user_id', user.id)

  if (error) {
    // Postgres 23503: something still references the fund. Funds back both the
    // user's holdings and their cash-flow planning, so the delete is refused
    // with a specific, actionable 409 instead of a generic 500. The two causes
    // get separate codes because the way out differs: remove the transactions
    // (#819), or take the fund out of the plan (#1).
    if (error.code === '23503') {
      return error.message.includes('"investment_transactions"')
        ? NextResponse.json({ error: 'Fund has transactions', code: 'fund_has_transactions' }, { status: 409 })
        : NextResponse.json({ error: 'Fund is in use', code: 'fund_in_use' }, { status: 409 })
    }
    return NextResponse.json({ error: 'Failed to delete fund' }, { status: 500 })
  }

  return new NextResponse(null, { status: 204 })
}
