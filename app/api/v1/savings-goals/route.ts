import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateAmount, validateEnum, validateText, validateYearMonth } from '@/lib/validation'
import { buildDashboardOverview } from '@/lib/dashboardOverview'
import { readJsonBody } from '@/lib/apiBody'
import { isPastYm } from '@/lib/dates'

export async function GET(request: NextRequest) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = new URL(request.url)
  const withStats = searchParams.get('stats') === 'true'
  // Completed goals are archives (#650): they are not somewhere new money can be
  // put, so every picker that asks "which goal?" must not offer them. That is the
  // default, and it is the default rather than an opt-in because forgetting the
  // parameter in a new picker should fail SAFE. History surfaces — the ledger's
  // goal filter, reports — ask for `all` and get the goal's whole life back.
  const status = searchParams.get('status') ?? 'active'
  if (!['active', 'completed', 'all'].includes(status)) {
    return NextResponse.json({ error: 'status must be active, completed or all' }, { status: 400 })
  }

  let query = supabase
    .from('savings_goals')
    .select('*')
    .eq('user_id', user.id)
  if (status === 'active') query = query.is('completed_at', null)
  if (status === 'completed') query = query.not('completed_at', 'is', null)

  const { data: goals, error } = await query.order('created_at', { ascending: false })

  if (error) return NextResponse.json({ error: 'Failed to fetch goals' }, { status: 500 })

  if (!withStats) return NextResponse.json({ goals })

  // The dashboard's own figures: worked out apart, a picker said 30.9% of a goal the
  // dashboard called 29.7%, for want of its recurring savings, sales and gold prices.
  const overview = await buildDashboardOverview(supabase, user.id)
  if (!overview.ok) return NextResponse.json({ error: 'Failed to fetch goal figures' }, { status: 500 })
  const figures = new Map(overview.data.goals.map((g) => [g.goalId, g]))
  const goalsWithStats = (goals ?? []).map((g) => {
    const f = figures.get(g.goal_id)
    return {
      ...g,
      current_value: f?.currentValue ?? 0,
      progress_value: f?.progressValue ?? f?.currentValue ?? 0,
      progress_percentage: f?.progressPercentage ?? null,
    }
  })

  return NextResponse.json({ goals: goalsWithStats })
}

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const { goal_name, description, target_amount, target_date, icon, priority } = body

  let cleanGoalName: string
  let cleanDescription: string | null = null
  let cleanTargetAmount: number | null = null
  let cleanTargetDate: string | null = null
  let cleanIcon: string = 'target'
  let cleanPriority: string = 'med'

  try {
    cleanGoalName = validateText(goal_name, 'goal_name')
    if (description != null && description !== '') {
      cleanDescription = validateText(description, 'description', { max: 1000 })
    }
    if (target_amount != null && target_amount !== '') {
      const amt = validateAmount(target_amount, 'target_amount')
      if (amt <= 0) throw new ValidationError('target_amount must be positive')
      cleanTargetAmount = amt
    }
    if (target_date) {
      cleanTargetDate = validateYearMonth(target_date, 'target_date')
      if (isPastYm(cleanTargetDate)) throw new ValidationError('target_date must not be in the past')
    }
    if (icon != null && icon !== '') {
      cleanIcon = validateEnum(icon, ['mountains', 'home', 'shield', 'cart', 'target'] as const, 'icon')
    }
    if (priority != null && priority !== '') {
      cleanPriority = validateEnum(priority, ['low', 'med', 'high'] as const, 'priority')
    }
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const { data: goal, error } = await supabase
    .from('savings_goals')
    .insert({
      user_id: user.id,
      goal_name: cleanGoalName,
      description: cleanDescription,
      target_amount: cleanTargetAmount,
      target_date: cleanTargetDate,
      icon: cleanIcon,
      priority: cleanPriority,
    })
    .select()
    .single()

  if (error) {
    if (error.code === '23505') return NextResponse.json({ error: 'Goal name already exists' }, { status: 409 })
    return NextResponse.json({ error: 'Failed to create goal' }, { status: 500 })
  }

  return NextResponse.json(goal, { status: 201 })
}
