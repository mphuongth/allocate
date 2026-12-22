import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID } from '@/lib/validation'
import { isInCurrentCycle } from '@/lib/finance'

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
  // (#845). Must reconcile with the "Saved" amount in lib/dashboardOverview.ts.
  const [memberRes, savingsRes] = await Promise.all([
    supabase
      .from('insurance_members')
      .select('user_id, last_payment_date')
      .eq('member_id', memberId)
      .single(),
    supabase
      .from('insurance_savings')
      .select('id, amount_saved_vnd, saved_date, created_at')
      .eq('insurance_member_id', memberId)
      .eq('user_id', user.id),
  ])

  if (memberRes.error || !memberRes.data) return NextResponse.json({ error: 'Insurance member not found' }, { status: 404 })
  if (memberRes.data.user_id !== user.id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (savingsRes.error) return NextResponse.json({ error: 'Failed to fetch savings' }, { status: 500 })

  const lastPaymentDate = memberRes.data.last_payment_date ?? null

  const entries: HistoryEntry[] = []

  // Limited to the current cycle (after the last settlement).
  for (const s of (savingsRes.data ?? [])) {
    const savedDate = String(s.saved_date ?? s.created_at ?? '').slice(0, 10)
    if (!isInCurrentCycle(savedDate, lastPaymentDate)) continue
    entries.push({
      id: s.id,
      amount: Number(s.amount_saved_vnd ?? 0),
      date: savedDate,
    })
  }

  entries.sort((a, b) => b.date.localeCompare(a.date))
  const totalSaved = entries.reduce((sum, e) => sum + e.amount, 0)

  return NextResponse.json({ entries, totalSaved })
}
