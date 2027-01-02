import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'
import { debtPaymentsOf, debtTermsOf, ledgerExcess, overpaidBy, parsePaymentInput, paymentDraftOf, type DebtRow } from '@/lib/debts'
import { todayIso } from '@/lib/dates'
import { bonusRefusal, parseBonusPart } from '@/lib/bonuses'
import { recordFromBonus } from '@/lib/bonusesServer'

const DEBT_COLUMNS = 'debt_id, debt_name, kind, lender, principal_vnd, interest_method, annual_rate_pct, term_months, monthly_payment_vnd, first_due_date, debt_payments(*)'

// Record one payment on a debt. The balance it leaves is derived on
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
  let bonusPart: number | null
  const today = todayIso()
  try {
    debtId = validateUUID(id, 'debt_id')
    input = parsePaymentInput(parsed.body, today)
    bonusPart = parseBonusPart(parsed.body.bonus_vnd, input.amount_vnd)
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  // RLS would refuse a payment on someone else's debt too, but as a 42501 the
  // client can't tell from a real failure. Asking first makes it a clean 404 —
  // and the terms and payments it returns are what an overpayment is judged by.
  const readDebt = () => supabase
    .from('debts')
    .select(DEBT_COLUMNS)
    .eq('debt_id', debtId)
    .eq('user_id', user.id)
    .maybeSingle()
  const { data: debt, error: lookupError } = await readDebt()
  if (lookupError) {
    console.error('[debts] payment lookup failed', { code: (lookupError as { code?: string }).code })
    return NextResponse.json({ error: 'Failed to record payment' }, { status: 500 })
  }
  if (!debt) return NextResponse.json({ error: 'Debt not found' }, { status: 404 })

  const row = debt as unknown as DebtRow
  const excess = overpaidBy(debtTermsOf(row), debtPaymentsOf(row),
    { id: 'new', ...paymentDraftOf(input) }, today)
  if (excess > 0) {
    return NextResponse.json({ error: `The payment is ${excess} more than is owed.`, excess_vnd: excess }, { status: 400 })
  }

  const { data: payment, error } = bonusPart !== null
    ? await recordFromBonus(supabase, 'debt_payments', { debt_id: debtId, ...input }, bonusPart)
    : await supabase
      .from('debt_payments')
      .insert({ debt_id: debtId, ...input })
      .select('payment_id')
      .single()

  if (error) {
    const refused = bonusRefusal(error)
    if (refused) return NextResponse.json(refused, { status: 409 })
    console.error('[debts] payment insert failed', { code: (error as { code?: string }).code })
    return NextResponse.json({ error: 'Failed to record payment' }, { status: 500 })
  }
  // Two payments posted at once can both pass the check above against the same
  // ledger. Read it back with this payment in: if together they overpay, this
  // request takes its own payment out again, so the ledger never stays
  // overpaid — at worst both step back and the user records again.
  // If the ledger can't be read back, this payment is unverified: take it out
  // again rather than report a success that may have overpaid the debt.
  const { data: after, error: verifyError } = await readDebt()
  const overBy = verifyError || !after
    ? null
    : ledgerExcess(debtTermsOf(after as unknown as DebtRow), debtPaymentsOf(after as unknown as DebtRow), today)
  if (overBy === null || overBy > 0) {
    const { error: undoError } = await supabase.from('debt_payments').delete()
      .eq('payment_id', (payment as { payment_id: string }).payment_id).eq('debt_id', debtId)
    if (undoError || overBy === null) {
      // Either way the client must not be told the payment was rejected while
      // it may still be in the ledger, nor that it was recorded unverified.
      console.error('[debts] payment not verified', {
        verify: (verifyError as { code?: string } | null)?.code, undo: (undoError as { code?: string } | null)?.code,
      })
      return NextResponse.json({ error: 'Failed to record payment' }, { status: 500 })
    }
    return NextResponse.json({ error: `Another payment was recorded at the same time; together they are ${overBy} more than is owed.`, excess_vnd: overBy }, { status: 409 })
  }
  return NextResponse.json({ payment }, { status: 201 })
}
