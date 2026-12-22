import { NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { fetchSupportedFunds, normalizeFundCode } from '@/lib/fmarket-nav'

export const dynamic = 'force-dynamic'

/**
 * GET /api/funds/supported → `{ funds: { code, nav }[] }`: the funds whose price
 * the app can fetch by itself and this user has not added yet (#843). ETFs are
 * not among them: the exchange is asked one ticker at a time and lists nothing.
 */
export async function GET() {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const [supported, { data: owned, error }] = await Promise.all([
    fetchSupportedFunds().catch(() => null),
    supabase.from('funds').select('code').eq('user_id', user.id),
  ])
  if (error) return NextResponse.json({ error: 'Failed to fetch funds' }, { status: 500 })
  // Not an empty list: the caller falls back to typing the fund in.
  if (!supported) return NextResponse.json({ error: 'The fund list is unavailable right now.' }, { status: 502 })

  const taken = new Set((owned ?? []).map((f) => normalizeFundCode(f.code)))
  return NextResponse.json({ funds: supported.filter((f) => !taken.has(normalizeFundCode(f.code))) })
}
