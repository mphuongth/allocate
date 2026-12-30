import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'
import { parseBonusInput } from '@/lib/bonuses'
import { todayIso } from '@/lib/dates'

// An edit replaces the whole bonus: the form always sends every field.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response

  let bonusId: string
  let input
  try {
    bonusId = validateUUID(id, 'bonus_id')
    input = parseBonusInput(parsed.body, todayIso())
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const { data: bonus, error } = await supabase
    .from('bonuses')
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq('bonus_id', bonusId)
    .eq('user_id', user.id)
    .select('bonus_id')
    .maybeSingle()

  if (error) {
    console.error('[bonuses] update failed', { code: error.code })
    return NextResponse.json({ error: 'Failed to update bonus' }, { status: 500 })
  }
  if (!bonus) return NextResponse.json({ error: 'Bonus not found' }, { status: 404 })
  return NextResponse.json({ bonus })
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let bonusId: string
  try {
    bonusId = validateUUID(id, 'bonus_id')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const { data, error } = await supabase.from('bonuses').delete().eq('bonus_id', bonusId).eq('user_id', user.id).select('bonus_id')
  if (error) {
    console.error('[bonuses] delete failed', { code: error.code })
    return NextResponse.json({ error: 'Failed to delete bonus' }, { status: 500 })
  }
  if (!data || data.length === 0) return NextResponse.json({ error: 'Bonus not found' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
