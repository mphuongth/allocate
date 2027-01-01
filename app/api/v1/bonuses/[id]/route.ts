import { NextRequest, NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/apiBody'
import { parseBonusInput, parseInYearTotal } from '@/lib/bonuses'
import { must, ownRoute } from '@/lib/bonusesServer'
import { validateUUID } from '@/lib/validation'
import { needsYearAnswer } from '../yearAnswer'

type Ctx = { params: Promise<{ id: string }> }
const missing = () => NextResponse.json({ error: 'Bonus not found' }, { status: 404 })

// An edit replaces the whole bonus: the form always sends every field. One that uses
// already rest on is refused by the database, which names the reason.
export const PUT = (request: NextRequest, { params }: Ctx) => ownRoute('bonuses', async ({ supabase, userId, today }) => {
  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  const id = validateUUID((await params).id, 'bonus_id')
  const input = parseBonusInput(parsed.body, today)
  const inTotal = parseInYearTotal(parsed.body)
  if (inTotal === null && input.bonus_year !== undefined) {
    const stored = must(await supabase.from('bonuses').select('bonus_year').eq('bonus_id', id).eq('user_id', userId).maybeSingle())
    if (!stored) return missing()
    if (stored.bonus_year !== input.bonus_year) await needsYearAnswer(supabase, userId, input.bonus_year)
  }
  const bonus = must(await supabase.from('bonuses')
    .update({ ...input, ...(inTotal !== null && { in_year_total: inTotal }), updated_at: new Date().toISOString() })
    .eq('bonus_id', id).eq('user_id', userId).select('bonus_id').maybeSingle())
  return bonus ? NextResponse.json({ bonus }) : missing()
})

export const DELETE = (_request: NextRequest, { params }: Ctx) => ownRoute('bonuses', async ({ supabase, userId }) => {
  const id = validateUUID((await params).id, 'bonus_id')
  const gone = must(await supabase.from('bonuses').delete().eq('bonus_id', id).eq('user_id', userId).select('bonus_id'))
  return gone?.length ? NextResponse.json({ ok: true }) : missing()
})
