import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'
import { parseDebtInput } from '@/lib/debts'

// Debts are read through the dashboard overview, which derives each balance
// from its payments (lib/debts). This route only creates.
export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response

  let input
  try {
    input = parseDebtInput(parsed.body)
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const { data: debt, error } = await supabase
    .from('debts')
    .insert({ ...input, user_id: user.id })
    .select('debt_id')
    .single()

  if (error) {
    console.error('[debts] create failed', { code: (error as { code?: string }).code })
    return NextResponse.json({ error: 'Failed to create debt' }, { status: 500 })
  }
  return NextResponse.json({ debt }, { status: 201 })
}
