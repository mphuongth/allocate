import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'
import { loanReceiptsOf, loanTermsOf, parseReceiptInput, receiptsExcess, receivedBeforeLent, splitReceipt, type LoanGivenRow } from '@/lib/loansGiven'
import { todayIso } from '@/lib/dates'

const LOAN_COLUMNS = 'loan_id, borrower_name, note, principal_vnd, annual_rate_pct, term_months, total_due_vnd, lent_date, loan_receipts(receipt_id, received_date, amount_vnd, principal_vnd, created_at)'

// Record money received back on a loan, with the part of it that is principal:
// that split is fixed now, so extending the loan later can't rewrite it. What is
// still to come is derived on read (lib/loansGiven).
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response

  let loanId: string
  let input
  try {
    loanId = validateUUID(id, 'loan_id')
    input = parseReceiptInput(parsed.body, todayIso())
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  // RLS would refuse a receipt on someone else's loan too, but as a 42501 the
  // client can't tell from a real failure. Asking first makes it a clean 404 —
  // and the loan it returns is what the receipt is checked against.
  const readLoan = () => supabase
    .from('loans_given')
    .select(LOAN_COLUMNS)
    .eq('loan_id', loanId)
    .eq('user_id', user.id)
    .maybeSingle()
  const { data: loan, error: lookupError } = await readLoan()
  if (lookupError) {
    console.error('[loans-given] receipt lookup failed', { code: (lookupError as { code?: string }).code })
    return NextResponse.json({ error: 'Failed to record receipt' }, { status: 500 })
  }
  if (!loan) return NextResponse.json({ error: 'Loan not found' }, { status: 404 })

  const row = loan as unknown as LoanGivenRow
  const terms = loanTermsOf(row)
  if (receivedBeforeLent(terms.lentDate, [{ receivedDate: input.received_date }])) {
    return NextResponse.json({ error: 'Money cannot come back before it was lent.', code: 'received_before_lent' }, { status: 400 })
  }
  const excess = receiptsExcess(terms, [...loanReceiptsOf(row), { id: 'new', receivedDate: input.received_date, amount: input.amount_vnd }])
  if (excess > 0) {
    return NextResponse.json({ error: `The receipt is ${excess} more than is still owed.`, excess_vnd: excess }, { status: 400 })
  }

  const { data: receipt, error } = await supabase
    .from('loan_receipts')
    .insert({ loan_id: loanId, ...input, principal_vnd: splitReceipt(terms, loanReceiptsOf(row), input.amount_vnd).principal })
    .select('receipt_id')
    .single()

  if (error) {
    console.error('[loans-given] receipt insert failed', { code: (error as { code?: string }).code })
    return NextResponse.json({ error: 'Failed to record receipt' }, { status: 500 })
  }
  // Two receipts posted at once can both pass the check above against the same
  // ledger. Read it back with this one in: if together they go past the total,
  // or the ledger can't be read, this request takes its own receipt out again.
  const { data: after, error: verifyError } = await readLoan()
  const overBy = verifyError || !after
    ? null
    : receiptsExcess(loanTermsOf(after as unknown as LoanGivenRow), loanReceiptsOf(after as unknown as LoanGivenRow))
  if (overBy === null || overBy > 0) {
    const { error: undoError } = await supabase.from('loan_receipts').delete()
      .eq('receipt_id', (receipt as { receipt_id: string }).receipt_id).eq('loan_id', loanId)
    if (undoError || overBy === null) {
      console.error('[loans-given] receipt not verified', {
        verify: (verifyError as { code?: string } | null)?.code, undo: (undoError as { code?: string } | null)?.code,
      })
      return NextResponse.json({ error: 'Failed to record receipt' }, { status: 500 })
    }
    return NextResponse.json({ error: `Another receipt was recorded at the same time; together they are ${overBy} more than is owed.`, excess_vnd: overBy }, { status: 409 })
  }
  return NextResponse.json({ receipt }, { status: 201 })
}
