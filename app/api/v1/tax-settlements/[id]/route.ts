import { NextRequest, NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/apiBody'
import { must, ownRoute } from '@/lib/bonusesServer'
import { parseSettlementInput } from '@/lib/taxSettlements'
import { ValidationError, validateAmount, validateUUID } from '@/lib/validation'

type Ctx = { params: Promise<{ id: string }> }
const missing = () => NextResponse.json({ error: 'Settlement not found' }, { status: 404 })

// The month's income is worked out from these rows on read, so an edit or a delete has
// nothing else to undo. `plan_income_vnd` is what the month comes to after the save, said
// when the way it counts this settlement changes: the salary then follows from it.
export const PUT = (request: NextRequest, { params }: Ctx) => ownRoute('tax settlements', async ({ supabase, userId, today }) => {
  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  const id = validateUUID((await params).id, 'settlement_id')
  const row = parseSettlementInput(parsed.body, today)
  if (parsed.body.plan_income_vnd !== undefined) {
    const income = validateAmount(parsed.body.plan_income_vnd, 'plan_income_vnd', { positive: true, integer: true })
    if (row.income_status !== 'included' && row.income_status !== 'adjusted') throw new ValidationError('plan_income_vnd goes with a settlement the income counts')
    const saved = must(await supabase.rpc('edit_settlement_with_income', { p_id: id, p_row: row, p_income_vnd: income }))
    return saved ? NextResponse.json({ settlement: { settlement_id: saved } }) : missing()
  }
  const settlement = must(await supabase.from('tax_settlements').update({ ...row, updated_at: new Date().toISOString() })
    .eq('settlement_id', id).eq('user_id', userId).select('settlement_id').maybeSingle())
  return settlement ? NextResponse.json({ settlement }) : missing()
})

export const DELETE = (_request: NextRequest, { params }: Ctx) => ownRoute('tax settlements', async ({ supabase, userId }) => {
  const id = validateUUID((await params).id, 'settlement_id')
  const gone = must(await supabase.from('tax_settlements').delete().eq('settlement_id', id).eq('user_id', userId).select('settlement_id'))
  return gone?.length ? NextResponse.json({ ok: true }) : missing()
})
