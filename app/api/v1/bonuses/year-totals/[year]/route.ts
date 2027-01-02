import { NextRequest, NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/apiBody'
import { parseYearTotalInput } from '@/lib/bonuses'
import { must, ownRoute } from '@/lib/bonusesServer'
import { validateInteger } from '@/lib/validation'

type Ctx = { params: Promise<{ year: string }> }

// The total of a year remembered only as a sum: written, or replaced.
export const PUT = (request: NextRequest, { params }: Ctx) => ownRoute('bonus year', async ({ supabase, today }) => {
  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  must(await supabase.rpc('set_bonus_year_total', parseYearTotalInput((await params).year, parsed.body, today)))
  return NextResponse.json({ ok: true })
})

// The year is then the sum of its bonuses. None of them is deleted.
export const DELETE = (_request: NextRequest, { params }: Ctx) => ownRoute('bonus year', async ({ supabase, userId }) => {
  const year = validateInteger((await params).year, 'bonus_year', { min: 1900, max: 9999 })
  const gone = must(await supabase.from('bonus_year_totals').delete().eq('user_id', userId).eq('bonus_year', year).select('bonus_year'))
  return gone?.length ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Year total not found' }, { status: 404 })
})
