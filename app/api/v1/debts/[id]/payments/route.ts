import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'
import { parsePaymentInput } from '@/lib/debts'
import { todayIso } from '@/lib/dates'

// Record one installment paid on a debt. The balance it leaves is derived on
// read (lib/debts), so nothing else is written here.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response

  let debtId: string
  let input
  try {
    debtId = validateUUID(id, 'debt_id')
    input = parsePaymentInput(parsed.body, todayIso())
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  // RLS would refuse a payment on someone else's debt too, but as a 42501 the
  // client can't tell from a real failure. Asking first makes it a clean 404.
  const { data: debt, error: lookupError } = await supabase
    .from('debts')
    .select('debt_id')
    .eq('debt_id', debtId)
    .eq('user_id', user.id)
    .maybeSingle()
  if (lookupError) {
    console.error('[debts] payment lookup failed', { code: (lookupError as { code?: string }).code })
    return NextResponse.json({ error: 'Failed to record payment' }, { status: 500 })
  }
  if (!debt) return NextResponse.json({ error: 'Debt not found' }, { status: 404 })

  const { data: payment, error } = await supabase
    .from('debt_payments')
    .insert({ debt_id: debtId, ...input })
    .select('payment_id')
    .single()

  if (error) {
    console.error('[debts] payment insert failed', { code: (error as { code?: string }).code })
    return NextResponse.json({ error: 'Failed to record payment' }, { status: 500 })
  }
  return NextResponse.json({ payment }, { status: 201 })
}
