import { NextRequest, NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/apiBody'
import { must, ownRoute } from '@/lib/bonusesServer'
import { parseSettlementInput } from '@/lib/taxSettlements'

// A yearly tax settlement taken from, or paid with, a salary. It can name the bonus it is the
// tax of, whose balance it never moves. Read
// with the bonuses (GET /bonuses) and with its month's plan.
export const POST = (request: NextRequest) => ownRoute('tax settlements', async ({ supabase, userId, today }) => {
  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  const settlement = must(await supabase.from('tax_settlements').insert({ ...parseSettlementInput(parsed.body, today), user_id: userId }).select('settlement_id').single())
  return NextResponse.json({ settlement }, { status: 201 })
})
