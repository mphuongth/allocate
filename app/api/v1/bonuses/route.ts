import { NextRequest, NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/apiBody'
import { parseBonusInput, parseInYearTotal, yearOf } from '@/lib/bonuses'
import { loadBonuses, must, ownRoute } from '@/lib/bonusesServer'
import { needsYearAnswer } from './yearAnswer'

export const GET = () => ownRoute('bonuses', async ({ supabase, userId }) => NextResponse.json(await loadBonuses(supabase, userId)))

export const POST = (request: NextRequest) => ownRoute('bonuses', async ({ supabase, userId, today }) => {
  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  const input = parseBonusInput(parsed.body, today)
  const inTotal = parseInYearTotal(parsed.body)
  const row = { bonus_year: yearOf(input.received_date), ...input }
  if (inTotal === null) await needsYearAnswer(supabase, userId, row.bonus_year)
  const bonus = must(await supabase.from('bonuses').insert({ ...row, ...(inTotal && { in_year_total: true }), user_id: userId }).select('bonus_id').single())
  return NextResponse.json({ bonus }, { status: 201 })
})
