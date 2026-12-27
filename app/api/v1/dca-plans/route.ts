import { NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { loadRecurringPeriods } from '@/lib/recurringPeriodsServer'

/** Every fund with its DCA, as the plan page's list of recurring plans shows it. */
export async function GET() {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const [fundsRes, periods] = await Promise.all([
    supabase.from('funds').select('id, name, code, is_dca, dca_monthly_amount_vnd, dca_goal_id').eq('user_id', user.id).order('name'),
    loadRecurringPeriods(supabase, user.id),
  ])
  if (fundsRes.error || !periods) return NextResponse.json({ error: 'Failed to fetch DCA plans' }, { status: 500 })
  return NextResponse.json({ funds: (fundsRes.data ?? []).map((f) => ({ ...f, ...periods.of(f.id) })) })
}
