import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID } from '@/lib/validation'

// Undo a recorded receipt. RLS scopes loan_receipts to the caller's loans, and
// the loan_id filter keeps the URL honest about which loan it belongs to.
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; receiptId: string }> },
) {
  const { id, receiptId } = await params
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let loanId: string
  let recId: string
  try {
    loanId = validateUUID(id, 'loan_id')
    recId = validateUUID(receiptId, 'receipt_id')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const { data, error } = await supabase
    .from('loan_receipts')
    .delete()
    .eq('receipt_id', recId)
    .eq('loan_id', loanId)
    .select('receipt_id')

  if (error) {
    console.error('[loans-given] receipt delete failed', { code: (error as { code?: string }).code })
    return NextResponse.json({ error: 'Failed to delete receipt' }, { status: 500 })
  }
  if (!data || data.length === 0) return NextResponse.json({ error: 'Receipt not found' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
