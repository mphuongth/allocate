import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID } from '@/lib/validation'
import { loadRecordedBalance } from '@/lib/openingBalanceData'

/** The opening balance this deposit stands for, or null, before it is edited or deleted. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  let id: string
  try {
    id = validateUUID((await params).id, 'transaction_id')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const recorded = await loadRecordedBalance(supabase, user.id, id)
  if (recorded === 'failed') return NextResponse.json({ error: 'Failed to load the opening balance' }, { status: 500 })
  return NextResponse.json({ recorded })
}
