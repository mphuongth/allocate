import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'
import { loanReceiptsOf, loanTermsOf, parseLoanGivenInput, receiptsExcess, receivedBeforeLent, termsContradictSplit, type LoanGivenRow } from '@/lib/loansGiven'
import { todayIso } from '@/lib/dates'

const TERM_COLUMNS = ['borrower_name', 'note', 'principal_vnd', 'annual_rate_pct', 'term_months', 'total_due_vnd', 'lent_date'] as const
const TERMS_AND_RECEIPTS = `${TERM_COLUMNS.join(', ')}, loan_receipts(receipt_id, received_date, amount_vnd, principal_vnd, created_at)`

// Edit replaces the whole agreement — the form always sends every field.
// Extending a loan ("gia hạn") is an edit too: more months, a bigger total.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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
    input = parseLoanGivenInput(parsed.body, todayIso())
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const readLoan = () => supabase
    .from('loans_given')
    .select(TERMS_AND_RECEIPTS)
    .eq('loan_id', loanId)
    .eq('user_id', user.id)
    .maybeSingle()

  // The new terms have to fit what was already received: a total below it
  // would leave money the ledger can't place, and a lent date after it would
  // have the money come back before it went out.
  const { data: current, error: lookupError } = await readLoan()
  if (lookupError) {
    console.error('[loans-given] update lookup failed', { code: (lookupError as { code?: string }).code })
    return NextResponse.json({ error: 'Failed to update loan' }, { status: 500 })
  }
  if (!current) return NextResponse.json({ error: 'Loan not found' }, { status: 404 })
  const proposed = { ...input, loan_id: loanId } as LoanGivenRow
  const terms = loanTermsOf(proposed)
  const received = loanReceiptsOf(current as unknown as LoanGivenRow)
  if (receivedBeforeLent(terms.lentDate, received)) {
    return NextResponse.json({ error: 'Money was received before this lent date.', code: 'received_before_lent' }, { status: 400 })
  }
  const excess = receiptsExcess(terms, received)
  if (excess > 0) {
    return NextResponse.json({ error: `The money received is ${excess} more than this total.`, excess_vnd: excess }, { status: 400 })
  }
  if (termsContradictSplit(terms, received)) {
    return NextResponse.json({ error: 'These terms do not fit the principal and interest already recorded.', code: 'terms_contradict_split' }, { status: 400 })
  }

  const { data: loan, error } = await supabase
    .from('loans_given')
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq('loan_id', loanId)
    .eq('user_id', user.id)
    .select('loan_id')
    .maybeSingle()

  if (error) {
    console.error('[loans-given] update failed', { code: (error as { code?: string }).code })
    return NextResponse.json({ error: 'Failed to update loan' }, { status: 500 })
  }
  if (!loan) return NextResponse.json({ error: 'Loan not found' }, { status: 404 })

  // A receipt recorded between the check above and this update was judged
  // against the old total. Read the receipts back under the new terms; if they
  // no longer fit — or can't be read — put the old terms back.
  const { data: after, error: verifyError } = await readLoan()
  const overBy = verifyError || !after
    ? null
    : receiptsExcess(terms, loanReceiptsOf(after as unknown as LoanGivenRow))
  if (overBy === null || overBy > 0) {
    const previous = Object.fromEntries(TERM_COLUMNS.map((c) => [c, (current as unknown as Record<string, unknown>)[c]]))
    const { error: restoreError } = await supabase
      .from('loans_given')
      .update({ ...previous, updated_at: new Date().toISOString() })
      .eq('loan_id', loanId)
      .eq('user_id', user.id)
      .select('loan_id')
      .maybeSingle()
    if (restoreError || overBy === null) {
      console.error('[loans-given] edit not verified', {
        verify: (verifyError as { code?: string } | null)?.code, restore: (restoreError as { code?: string } | null)?.code,
      })
      return NextResponse.json({ error: 'Failed to update loan' }, { status: 500 })
    }
    return NextResponse.json({ error: `Money was recorded meanwhile; it is ${overBy} more than this total.`, excess_vnd: overBy }, { status: 409 })
  }
  return NextResponse.json({ loan })
}

// Deleting a loan deletes its receipts with it (on delete cascade).
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let loanId: string
  try {
    loanId = validateUUID(id, 'loan_id')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const { data, error } = await supabase
    .from('loans_given')
    .delete()
    .eq('loan_id', loanId)
    .eq('user_id', user.id)
    .select('loan_id')

  if (error) {
    console.error('[loans-given] delete failed', { code: (error as { code?: string }).code })
    return NextResponse.json({ error: 'Failed to delete loan' }, { status: 500 })
  }
  if (!data || data.length === 0) return NextResponse.json({ error: 'Loan not found' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
