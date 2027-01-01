import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'
import { parseTaxLineInput } from '@/lib/bonuses'
import { ownsBonus } from '@/lib/bonusesServer'
import { todayIso } from '@/lib/dates'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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
    input = parseTaxLineInput(parsed.body, todayIso())
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const owner = await ownsBonus(supabase, user.id, bonusId)
  if (!owner.error && !owner.owns) return NextResponse.json({ error: 'Bonus not found' }, { status: 404 })
  const { data: line, error } = owner.error
    ? { data: null, error: owner.error }
    : await supabase.from('bonus_tax_lines').insert({ ...input, bonus_id: bonusId }).select('line_id').single()
  if (error) {
    console.error('[bonuses] tax line create failed', { code: error.code })
    return NextResponse.json({ error: 'Failed to create tax line' }, { status: 500 })
  }
  return NextResponse.json({ line }, { status: 201 })
}
