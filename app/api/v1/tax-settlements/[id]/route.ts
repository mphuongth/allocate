import { NextRequest, NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/apiBody'
import { must, ownRoute } from '@/lib/bonusesServer'
import { parseSettlementInput } from '@/lib/taxSettlements'
import { validateUUID } from '@/lib/validation'

type Ctx = { params: Promise<{ id: string }> }
const missing = () => NextResponse.json({ error: 'Settlement not found' }, { status: 404 })

// The month's income is worked out from these rows on read, so an edit or a delete has
// nothing else to undo.
export const PUT = (request: NextRequest, { params }: Ctx) => ownRoute('tax settlements', async ({ supabase, userId, today }) => {
  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  const id = validateUUID((await params).id, 'settlement_id')
  const settlement = must(await supabase.from('tax_settlements').update({ ...parseSettlementInput(parsed.body, today), updated_at: new Date().toISOString() })
    .eq('settlement_id', id).eq('user_id', userId).select('settlement_id').maybeSingle())
  return settlement ? NextResponse.json({ settlement }) : missing()
})

export const DELETE = (_request: NextRequest, { params }: Ctx) => ownRoute('tax settlements', async ({ supabase, userId }) => {
  const id = validateUUID((await params).id, 'settlement_id')
  const gone = must(await supabase.from('tax_settlements').delete().eq('settlement_id', id).eq('user_id', userId).select('settlement_id'))
  return gone?.length ? NextResponse.json({ ok: true }) : missing()
})
