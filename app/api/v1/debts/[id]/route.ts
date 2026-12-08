import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'
import { debtPaymentsOf, debtTermsOf, ledgerExcess, parseDebtInput, type DebtRow } from '@/lib/debts'
import { todayIso } from '@/lib/dates'

// Edit replaces the whole agreement: the form always sends every field, and a
// debt's terms only make sense together (a method without its rate, a term
// without its payment), so there is no partial update to get half-right.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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
    input = parseDebtInput(parsed.body)
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  // New terms have to leave the recorded payments reconciling: lowering the
  // principal under what was already paid would leave an excess the ledger
  // can't place.
  const { data: current, error: lookupError } = await supabase
    .from('debts')
    .select('debt_payments(payment_id, paid_date, amount_vnd, created_at)')
    .eq('debt_id', debtId)
    .eq('user_id', user.id)
    .maybeSingle()
  if (lookupError) {
    console.error('[debts] update lookup failed', { code: (lookupError as { code?: string }).code })
    return NextResponse.json({ error: 'Failed to update debt' }, { status: 500 })
  }
  if (!current) return NextResponse.json({ error: 'Debt not found' }, { status: 404 })
  const row = { ...input, debt_id: debtId, debt_payments: (current as Partial<DebtRow>).debt_payments } as DebtRow
  const excess = ledgerExcess(debtTermsOf(row), debtPaymentsOf(row), todayIso())
  if (excess > 0) {
    return NextResponse.json({ error: `The recorded payments are ${excess} more than these terms owe.`, excess_vnd: excess }, { status: 400 })
  }

  const { data: debt, error } = await supabase
    .from('debts')
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq('debt_id', debtId)
    .eq('user_id', user.id)
    .select('debt_id')
    .maybeSingle()

  if (error) {
    console.error('[debts] update failed', { code: (error as { code?: string }).code })
    return NextResponse.json({ error: 'Failed to update debt' }, { status: 500 })
  }
  if (!debt) return NextResponse.json({ error: 'Debt not found' }, { status: 404 })
  return NextResponse.json({ debt })
}

// Deleting a debt deletes its payments with it (on delete cascade).
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let debtId: string
  try {
    debtId = validateUUID(id, 'debt_id')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const { data, error } = await supabase
    .from('debts')
    .delete()
    .eq('debt_id', debtId)
    .eq('user_id', user.id)
    .select('debt_id')

  if (error) {
    console.error('[debts] delete failed', { code: (error as { code?: string }).code })
    return NextResponse.json({ error: 'Failed to delete debt' }, { status: 500 })
  }
  if (!data || data.length === 0) return NextResponse.json({ error: 'Debt not found' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
