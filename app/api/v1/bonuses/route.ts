import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'
import { parseBonusInput, type Bonus } from '@/lib/bonuses'
import { tableMissing } from '@/lib/recurringPeriods'
import { todayIso } from '@/lib/dates'

export async function GET() {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data, error } = await supabase
    .from('bonuses')
    .select('bonus_id, name, amount_vnd, received_date, note')
    .eq('user_id', user.id)
    .order('received_date', { ascending: false })

  // A deploy goes live a few minutes before its migration.
  if (error && !tableMissing(error)) {
    console.error('[bonuses] list failed', { code: error.code })
    return NextResponse.json({ error: 'Failed to load bonuses' }, { status: 500 })
  }
  const bonuses: Bonus[] = (data ?? []).map((r) => ({ id: r.bonus_id, name: r.name, amount: Number(r.amount_vnd), receivedDate: r.received_date, note: r.note }))
  return NextResponse.json({ bonuses })
}

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response

  let input
  try {
    input = parseBonusInput(parsed.body, todayIso())
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const { data: bonus, error } = await supabase.from('bonuses').insert({ ...input, user_id: user.id }).select('bonus_id').single()
  if (error) {
    console.error('[bonuses] create failed', { code: error.code })
    return NextResponse.json({ error: 'Failed to create bonus' }, { status: 500 })
  }
  return NextResponse.json({ bonus }, { status: 201 })
}
