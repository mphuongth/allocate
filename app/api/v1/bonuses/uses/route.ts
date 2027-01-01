import { NextRequest, NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/apiBody'
import { parseLinkInput, parseUseInput } from '@/lib/bonuses'
import { must, ownRoute, Refusal, type Client } from '@/lib/bonusesServer'

interface Linkable { source_kind: 'transaction' | 'payment'; source_id: string; source_date: string; amount_vnd: number; linked_vnd: number; category: string; name: string | null }

async function linkable(supabase: Client): Promise<Linkable[]> {
  return (must(await supabase.rpc('bonus_linkable')) ?? []) as Linkable[]
}

// The purchases and payments already recorded that a bonus can have paid for.
export const GET = () => ownRoute('bonus uses', async ({ supabase, userId, today }) => {
  const [rows, tracking] = await Promise.all([
    linkable(supabase),
    supabase.from('bonus_tracking').select('start_year').eq('user_id', userId).maybeSingle().then(must),
  ])
  const from = tracking ? `${tracking.start_year}-01-01` : null
  return NextResponse.json({
    sources: rows
      .filter((r) => from && r.source_date >= from && r.source_date <= today && Number(r.linked_vnd) < Number(r.amount_vnd))
      .sort((a, b) => b.source_date.localeCompare(a.source_date))
      .map((r) => ({ id: r.source_id, kind: r.source_kind, date: r.source_date, amount: Number(r.amount_vnd), free: Number(r.amount_vnd) - Number(r.linked_vnd), category: r.category, name: r.name })),
  })
})

// Either a use of its own (spending, a gift), or a link to a row already there, which
// is then the only record of the money and is not touched.
export const POST = (request: NextRequest) => ownRoute('bonus uses', async ({ supabase, userId, today }) => {
  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  let row: Record<string, unknown>
  if (parsed.body.source_id !== undefined) {
    const { sourceId, amount_vnd } = parseLinkInput(parsed.body)
    const source = (await linkable(supabase)).find((r) => r.source_id === sourceId)
    if (!source) throw new Refusal(409, 'This cannot have been paid for with a bonus.', 'bonus_source')
    if (amount_vnd > Number(source.amount_vnd) - Number(source.linked_vnd)) throw new Refusal(409, 'The bonus part is more than what is left to link.', 'bonus_part')
    row = { used_date: source.source_date, amount_vnd, category: source.category, [`${source.source_kind}_id`]: sourceId }
  } else {
    row = parseUseInput(parsed.body, today)
  }
  const use = must(await supabase.from('bonus_uses').insert({ ...row, user_id: userId }).select('use_id').single())
  return NextResponse.json({ use }, { status: 201 })
})
