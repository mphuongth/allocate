import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID } from '@/lib/validation'

// Undo a recorded payment. RLS scopes debt_payments to the caller's debts, and
// the debt_id filter keeps the URL honest about which debt it belongs to.
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; paymentId: string }> },
) {
  const { id, paymentId } = await params
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let debtId: string
  let payId: string
  try {
    debtId = validateUUID(id, 'debt_id')
    payId = validateUUID(paymentId, 'payment_id')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const { data, error } = await supabase
    .from('debt_payments')
    .delete()
    .eq('payment_id', payId)
    .eq('debt_id', debtId)
    .select('payment_id')

  if (error) {
    console.error('[debts] payment delete failed', { code: (error as { code?: string }).code })
    return NextResponse.json({ error: 'Failed to delete payment' }, { status: 500 })
  }
  if (!data || data.length === 0) return NextResponse.json({ error: 'Payment not found' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
