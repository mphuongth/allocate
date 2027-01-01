import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'
import { parseTaxLineInput } from '@/lib/bonuses'
import { ownsBonus } from '@/lib/bonusesServer'
import { todayIso } from '@/lib/dates'

type Context = { params: Promise<{ id: string; lineId: string }> }

// Both act on a line of the caller's own bonus: the bonus is asked for first, and
// the bonus_id filter keeps the URL honest about which one the line belongs to.

export async function PUT(request: NextRequest, { params }: Context) {
  const { id, lineId } = await params
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response

  let bonusId: string
  let line: string
  let input
  try {
    bonusId = validateUUID(id, 'bonus_id')
    line = validateUUID(lineId, 'line_id')
    input = parseTaxLineInput(parsed.body, todayIso())
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const owner = await ownsBonus(supabase, user.id, bonusId)
  const { data, error } = owner.error || !owner.owns
    ? { data: null, error: owner.error }
    : await supabase.from('bonus_tax_lines').update({ ...input, updated_at: new Date().toISOString() }).eq('line_id', line).eq('bonus_id', bonusId).select('line_id').maybeSingle()
  if (error) {
    console.error('[bonuses] tax line update failed', { code: error.code })
    return NextResponse.json({ error: 'Failed to update tax line' }, { status: 500 })
  }
  if (!data) return NextResponse.json({ error: 'Tax line not found' }, { status: 404 })
  return NextResponse.json({ line: data })
}

export async function DELETE(_request: NextRequest, { params }: Context) {
  const { id, lineId } = await params
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let bonusId: string
  let line: string
  try {
    bonusId = validateUUID(id, 'bonus_id')
    line = validateUUID(lineId, 'line_id')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const owner = await ownsBonus(supabase, user.id, bonusId)
  const { data, error } = owner.error || !owner.owns
    ? { data: null, error: owner.error }
    : await supabase.from('bonus_tax_lines').delete().eq('line_id', line).eq('bonus_id', bonusId).select('line_id').maybeSingle()
  if (error) {
    console.error('[bonuses] tax line delete failed', { code: error.code })
    return NextResponse.json({ error: 'Failed to delete tax line' }, { status: 500 })
  }
  if (!data) return NextResponse.json({ error: 'Tax line not found' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
