import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'
import { parseLoanGivenInput } from '@/lib/loansGiven'
import { todayIso } from '@/lib/dates'

// Loans given are read through the dashboard overview, which derives what is
// still to come back from the receipts (lib/loansGiven). This route only creates.
export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response

  let input
  try {
    input = parseLoanGivenInput(parsed.body, todayIso())
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const { data: loan, error } = await supabase
    .from('loans_given')
    .insert({ ...input, user_id: user.id })
    .select('loan_id')
    .single()

  if (error) {
    console.error('[loans-given] create failed', { code: (error as { code?: string }).code })
    return NextResponse.json({ error: 'Failed to create loan' }, { status: 500 })
  }
  return NextResponse.json({ loan }, { status: 201 })
}
