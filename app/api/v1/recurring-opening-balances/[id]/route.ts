import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'

/** Take a month's opening balance out of assets, or put it back. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  const { removed } = parsed.body
  let id: string
  try {
    id = validateUUID((await params).id, 'id')
    if (typeof removed !== 'boolean') throw new ValidationError('removed must be true or false')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }
  const { data, error } = await supabase
    .from('recurring_opening_balances')
    .update({ removed_at: removed ? new Date().toISOString() : null })
    .eq('id', id)
    .eq('user_id', user.id)
    .select('id')
    .maybeSingle()
  if (error) return NextResponse.json({ error: 'Failed to update the opening balance' }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Opening balance not found' }, { status: 404 })
  return new NextResponse(null, { status: 204 })
}
