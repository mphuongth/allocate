import { NextRequest, NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/apiBody'
import { parseUseInput } from '@/lib/bonuses'
import { must, ownRoute } from '@/lib/bonusesServer'
import { validateAmount, validateUUID } from '@/lib/validation'

type Ctx = { params: Promise<{ useId: string }> }
const missing = () => NextResponse.json({ error: 'Use not found' }, { status: 404 })

// A linked use only has its part to change: the day and the kind are its purchase's.
export const PUT = (request: NextRequest, { params }: Ctx) => ownRoute('bonus uses', async ({ supabase, userId, today }) => {
  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  const id = validateUUID((await params).useId, 'use_id')
  const stored = must(await supabase.from('bonus_uses').select('transaction_id, payment_id').eq('use_id', id).eq('user_id', userId).maybeSingle())
  if (!stored) return missing()
  const change = stored.transaction_id || stored.payment_id
    ? { amount_vnd: validateAmount(parsed.body.amount_vnd, 'amount_vnd', { positive: true, integer: true }) }
    : parseUseInput(parsed.body, today)
  const use = must(await supabase.from('bonus_uses').update({ ...change, updated_at: new Date().toISOString() }).eq('use_id', id).eq('user_id', userId).select('use_id').maybeSingle())
  return use ? NextResponse.json({ use }) : missing()
})

// Gives its amount back. A linked purchase or payment stays as it is.
export const DELETE = (_request: NextRequest, { params }: Ctx) => ownRoute('bonus uses', async ({ supabase, userId }) => {
  const id = validateUUID((await params).useId, 'use_id')
  const gone = must(await supabase.from('bonus_uses').delete().eq('use_id', id).eq('user_id', userId).select('use_id'))
  return gone?.length ? NextResponse.json({ ok: true }) : missing()
})
