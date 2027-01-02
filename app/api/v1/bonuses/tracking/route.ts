import { NextRequest, NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/apiBody'
import { parseTrackingInput } from '@/lib/bonuses'
import { must, ownRoute } from '@/lib/bonusesServer'

// From which year the money is followed, and what was left then. Moving it later than a
// use already recorded is refused: nothing is deleted to make it fit.
export const PUT = (request: NextRequest) => ownRoute('bonus tracking', async ({ supabase, userId, today }) => {
  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  must(await supabase.from('bonus_tracking').upsert({ user_id: userId, ...parseTrackingInput(parsed.body, today), updated_at: new Date().toISOString() }))
  return NextResponse.json({ ok: true })
})
