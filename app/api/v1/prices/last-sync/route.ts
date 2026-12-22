import { NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { isMissingColumn } from '@/lib/fundPricing'

type ServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>

// When the newest fund price was set. nav_updated_at rather than updated_at, which
// a DCA or name edit moves too (#829). A release is live a few minutes before its
// migration runs; until then the row's own timestamp stands in.
async function latestFundPrice(supabase: ServerClient, userId: string) {
  const priced = await supabase
    .from('funds')
    .select('nav_updated_at')
    .eq('user_id', userId)
    .order('nav_updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!isMissingColumn(priced.error)) return { time: priced.data?.nav_updated_at, error: priced.error }

  const edited = await supabase
    .from('funds')
    .select('updated_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return { time: edited.data?.updated_at, error: edited.error }
}

// Returns the most recent price-sync time for the current user: the latest
// price time across their funds (NAV) and gold price settings. Powers the
// Settings → Price sync card's "Last synced: …" line (replaces a hardcoded
// value). Returns { lastSync: null } when the user has no priced data yet.
export async function GET() {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const [funds, gold] = await Promise.all([
    latestFundPrice(supabase, user.id),
    supabase
      .from('gold_price_settings')
      .select('updated_at')
      .eq('user_id', user.id)
      .maybeSingle(),
  ])

  // Both sources are required to compute a truthful maximum. Skipping a failed
  // one silently reports the surviving source's older timestamp — or "never
  // synced" — as the answer, which reads as a stale/absent sync rather than as
  // the outage it is (#533). Both queries use maybeSingle(), so a user who owns
  // no funds or has no gold settings is `data: null, error: null` and still gets
  // a legitimate 200.
  if (funds.error || gold.error) {
    console.error(
      'prices/last-sync: failed to read —',
      [
        funds.error && `funds: ${funds.error.message}`,
        gold.error && `gold_price_settings: ${gold.error.message}`,
      ]
        .filter(Boolean)
        .join('; '),
    )
    return NextResponse.json({ error: 'Failed to fetch last sync time' }, { status: 500 })
  }

  const times = [funds.time, gold.data?.updated_at].filter(Boolean) as string[]
  const lastSync = times.length
    ? times.reduce((a, b) => (new Date(a) > new Date(b) ? a : b))
    : null

  return NextResponse.json({ lastSync })
}
