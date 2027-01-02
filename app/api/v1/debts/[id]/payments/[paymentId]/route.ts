import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID } from '@/lib/validation'
import { readJsonBody, type JsonBody } from '@/lib/apiBody'
import { todayIso } from '@/lib/dates'
import { bonusRefusal } from '@/lib/bonuses'
import { editWithBonusPart, type Client } from '@/lib/bonusesServer'
import { debtPaymentsOf, debtTermsOf, ledgerExcess, parsePaymentInput, paymentDraftOf, type DebtRow, type PaymentInput } from '@/lib/debts'

const DEBT_COLUMNS = 'debt_id, debt_name, kind, lender, principal_vnd, interest_method, annual_rate_pct, term_months, monthly_payment_vnd, first_due_date, debt_payments(*)'

// Correct a recorded payment. The split is derived on read, so
// every later one follows by itself.
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; paymentId: string }> },
) {
  const { id, paymentId } = await params
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  const { bonus_vnd: bonusPart, ...body } = parsed.body
  const edit = () => editPayment(supabase, user, id, paymentId, body)
  return bonusPart === undefined ? edit() : editWithBonusPart(supabase, user.id, 'payment_id', paymentId, bonusPart, edit)
}

async function editPayment(supabase: Client, user: { id: string }, id: string, paymentId: string, body: JsonBody): Promise<NextResponse> {
  const today = todayIso()
  let debtId: string
  let payId: string
  let input
  try {
    debtId = validateUUID(id, 'debt_id')
    payId = validateUUID(paymentId, 'payment_id')
    input = parsePaymentInput(body, today)
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const readDebt = () => supabase.from('debts').select(DEBT_COLUMNS).eq('debt_id', debtId).eq('user_id', user.id).maybeSingle()
  const write = (values: Omit<PaymentInput, 'kind'> & { kind?: PaymentInput['kind'] | null }) => supabase
    .from('debt_payments').update(values).eq('payment_id', payId).eq('debt_id', debtId).select('payment_id')
  const fail = (step: string, code?: string) => {
    console.error('[debts] payment edit failed', { step, code })
    return NextResponse.json({ error: 'Failed to update payment' }, { status: 500 })
  }

  const { data: debt, error: readError } = await readDebt()
  if (readError) return fail('read', readError.code)
  const row = debt as unknown as DebtRow | null
  const old = row?.debt_payments?.find((p) => p.payment_id === payId)
  if (!row || !old) return NextResponse.json({ error: 'Payment not found' }, { status: 404 })

  const excess = ledgerExcess(debtTermsOf(row), debtPaymentsOf(row).map((p) => (p.id === payId ? { ...p, ...(input.kind ? paymentDraftOf(input) : { paidDate: input.paid_date, amount: input.amount_vnd }) } : p)), today)
  if (excess > 0) return NextResponse.json({ error: `The payment is ${excess} more than is owed.`, excess_vnd: excess }, { status: 400 })

  const { data, error } = await write(input)
  if (error) {
    const refused = bonusRefusal(error)
    return refused ? NextResponse.json(refused, { status: 409 }) : fail('write', error.code)
  }
  if (!data || data.length === 0) return NextResponse.json({ error: 'Payment not found' }, { status: 404 })

  // Another payment may have come in meanwhile (see the POST route): if together
  // they overpay, or that cannot be told, put the old figures back.
  const { data: after, error: verifyError } = await readDebt()
  const over = verifyError || !after ? null : ledgerExcess(debtTermsOf(after as unknown as DebtRow), debtPaymentsOf(after as unknown as DebtRow), today)
  if (over !== 0) {
    const { error: undoError } = await write({
      paid_date: old.paid_date, amount_vnd: old.amount_vnd,
      ...(input.kind && { kind: old.kind ?? null, interest_vnd: old.interest_vnd ?? null, closes_period: old.closes_period === true }),
    })
    if (undoError || over === null) return fail('verify', undoError?.code ?? verifyError?.code)
    return NextResponse.json({ error: `Another payment was recorded at the same time; together they are ${over} more than is owed.`, excess_vnd: over }, { status: 409 })
  }
  return NextResponse.json({ ok: true })
}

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
