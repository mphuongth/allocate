import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { addMonths } from '@/lib/dates'
import { ValidationError, validateUUID } from '@/lib/validation'
import { currentCycleSavings, insurancePaidPeriod, insurancePendingMonths, insuranceSavingDate } from '@/lib/finance'

type HistoryEntry = {
  id: string
  amount: number
  date: string          // YYYY-MM-DD
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  let memberId: string
  try {
    memberId = validateUUID(id, 'member_id')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Only what the user recorded is saved money; the monthly plan is an intention
  // (#845), listed apart as months to confirm. The total must reconcile with the
  // "Saved" amount in lib/dashboardOverview.ts.
  const [memberRes, savingsRes, plansRes, excludedRes, overridesRes] = await Promise.all([
    supabase
      .from('insurance_members')
      // '*': last_payment_marked_at is not there until its migration has run (#907).
      .select('*')
      .eq('member_id', memberId)
      .single(),
    supabase
      .from('insurance_savings')
      .select('id, amount_saved_vnd, saved_date, created_at')
      .eq('insurance_member_id', memberId)
      .eq('user_id', user.id),
    supabase.from('monthly_plans').select('id, year, month').eq('user_id', user.id),
    supabase.from('plan_excluded_insurance_members').select('plan_id').eq('member_id', memberId),
    supabase.from('plan_insurance_member_overrides').select('plan_id, monthly_amount_override_vnd').eq('member_id', memberId),
  ])

  if (memberRes.error || !memberRes.data) return NextResponse.json({ error: 'Insurance member not found' }, { status: 404 })
  if (memberRes.data.user_id !== user.id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  // A failed plan read would offer the wrong months or amounts to record.
  if (savingsRes.error || plansRes.error || excludedRes.error || overridesRes.error) {
    return NextResponse.json({ error: 'Failed to fetch savings' }, { status: 500 })
  }

  const member = memberRes.data
  const recorded = savingsRes.data ?? []
  const paidPeriod = insurancePaidPeriod(member)
  const openRows = new Set(currentCycleSavings(recorded, member))
  const list = (rows: typeof recorded): HistoryEntry[] => rows
    .map((s) => ({ id: s.id, amount: Number(s.amount_saved_vnd ?? 0), date: insuranceSavingDate(s) }))
    .sort((a, b) => b.date.localeCompare(a.date))

  const entries = list([...openRows])
  return NextResponse.json({
    entries,
    totalSaved: entries.reduce((sum, e) => sum + e.amount, 0),
    // What funded the premiums already paid.
    past: list(recorded.filter((s) => !openRows.has(s))),
    // The premiums themselves: the day each was paid and the period it settled. A
    // member keeps the last payment and the one before, whose period ended a year earlier.
    payments: [
      { date: member.last_payment_date, period: paidPeriod },
      { date: member.prev_last_payment_date, period: paidPeriod && addMonths(paidPeriod, -12) },
    ].filter((p) => !!p.date).map((p) => ({ ...p, date: p.date.slice(0, 10) })),
    pending: insurancePendingMonths({
      plans: plansRes.data ?? [],
      excludedPlanIds: (excludedRes.data ?? []).map((e) => e.plan_id),
      overrides: overridesRes.data ?? [],
      recorded,
      member,
    }),
  })
}
