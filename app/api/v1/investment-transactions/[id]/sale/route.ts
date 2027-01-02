import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateAmount, validateDate, validateEnum, validateNotes, validateUUID } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'
import { completedGoalError } from '@/lib/assertOwned'
import { contentionError } from '@/lib/contention'
import { buildDashboardOverview } from '@/lib/dashboardOverview'
import { todayIso } from '@/lib/dates'
import { monthStart, movedYm } from '@/lib/planPeriod'
import { editOf, planSale, undoImpact, type SaleContext, type SaleEdit } from '@/lib/saleEdit'
import { loadSale } from '@/lib/saleEditData'

type Params = { params: Promise<{ id: string }> }

const REFUSED = {
  not_found: ['This sale or move was not found.', 404],
  unsupported: ['This withdrawal cannot be edited here.', 409],
  failed: ['Failed to load the sale', 500],
} as const

async function open({ params }: Params) {
  let id: string
  try {
    id = validateUUID((await params).id, 'transaction_id')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const loaded = await loadSale(supabase, user.id, id)
  if (typeof loaded === 'string') {
    const [error, status] = REFUSED[loaded]
    return NextResponse.json({ error, code: loaded }, { status })
  }
  return { supabase, userId: user.id, ...loaded }
}

/** The sale, what it paid for, and the figures an edit would move. */
export async function GET(_request: NextRequest, params: Params) {
  const opened = await open(params)
  if (opened instanceof NextResponse) return opened
  const overview = await buildDashboardOverview(opened.supabase, opened.userId)
  if (!overview.ok) return NextResponse.json({ error: 'Failed to load the sale', code: 'failed' }, { status: 500 })
  const { netWorth, goals } = overview.data
  return NextResponse.json({
    sale: opened.ctx,
    undo: { blocked: opened.undoBlocked, impact: undoImpact(opened.ctx, todayIso(), netWorth.netWorth) },
    now: {
      netWorth: netWorth.netWorth, profit: netWorth.profit,
      goals: goals.filter((g) => !g.completedAt).map((g) => ({ goalId: g.goalId, name: g.goalName, value: g.progressValue ?? g.currentValue, target: g.targetAmount })),
    },
  })
}

const orNull = <T,>(v: unknown, read: (v: unknown) => T): T | null => (v == null || v === '' ? null : read(v))

function parseEdit(body: Record<string, unknown>, ctx: SaleContext): SaleEdit | 'changed' {
  const recorded = editOf(ctx)
  const vnd = (v: unknown, name: string) => orNull(v, (x) => validateAmount(x, name, { integer: true })) ?? 0
  const given = Array.isArray(body.legs) ? body.legs as Record<string, unknown>[] : []
  // The purchases the user was shown are the ones there are.
  if (given.length !== ctx.legs.length || ctx.legs.some((l) => !given.some((g) => g?.purchase_id === l.purchaseId))) return 'changed'
  return {
    date: validateDate(body.date, 'date'),
    units: ctx.type === 'bank' ? null : validateAmount(body.units, 'units', { positive: true }),
    unitPrice: ctx.type === 'bank' ? null : validateAmount(body.unit_price, 'unit_price', { positive: true }),
    fee: ctx.type === 'bank' ? recorded.fee : vnd(body.fee_vnd, 'fee_vnd'),
    tax: ctx.type === 'bank' ? recorded.tax : vnd(body.tax_vnd, 'tax_vnd'),
    received: validateAmount(body.received_vnd, 'received_vnd', { positive: true, integer: true }),
    notes: body.notes === undefined ? recorded.notes : validateNotes(body.notes),
    // Money that moved inside always counts: the purchase brings it back to the bar.
    affectsProgress: ctx.legs.length > 0 || typeof body.affects_progress !== 'boolean' ? recorded.affectsProgress : body.affects_progress,
    difference: orNull(body.difference, (v) => validateEnum(v, ['withdrawn', 'added'] as const, 'difference')),
    legs: ctx.legs.map((l) => {
      const g = given.find((x) => x.purchase_id === l.purchaseId)!
      return {
        amount: validateAmount(g.amount_vnd, 'amount_vnd', { positive: true, integer: true }),
        units: orNull(g.units, (v) => validateAmount(v, 'units', { positive: true })),
        unitPrice: orNull(g.unit_price, (v) => validateAmount(v, 'unit_price', { positive: true })),
      }
    }),
  }
}

/** Saves the sale and its purchases together, or neither. */
export async function PATCH(request: NextRequest, params: Params) {
  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  const opened = await open(params)
  if (opened instanceof NextResponse) return opened
  const { supabase, ctx, rows } = opened

  let edit: SaleEdit | 'changed'
  try {
    edit = parseEdit(parsed.body, ctx)
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }
  const changed = () => NextResponse.json({ error: 'This move changed since you opened it. Nothing was saved: open it again.', code: 'changed' }, { status: 409 })
  if (edit === 'changed') return changed()
  const next = edit
  const plan = planSale(ctx, next, todayIso())
  if (plan.error) return NextResponse.json({ error: `The figures do not add up: ${plan.error}`, code: plan.error, difference_vnd: plan.difference }, { status: 400 })

  const recorded = editOf(ctx)
  // Its figures put right, a trade recorded at an estimated NAV is matched.
  const estimated = rows.estimated && next.units === recorded.units && next.unitPrice === recorded.unitPrice
  const legs = plan.withdrawals.map((w, i) => {
    const leg = ctx.legs[i]
    const to = next.legs[i]
    const bought = leg && rows.purchases.get(leg.purchaseId)
    const ym = bought && movedYm(bought, { date: next.date })
    return {
      withdrawal: {
        transaction_id: w.id, amount_vnd: w.amount, principal_withdrawn: w.principal, investment_date: next.date, notes: next.notes,
        affects_progress: next.affectsProgress, units_estimated: estimated,
        ...(ctx.type === 'bank' ? {} : { units_withdrawn: next.units, unit_price: next.unitPrice, fee_vnd: next.fee || null, tax_vnd: next.tax || null }),
      },
      purchase: !leg ? null : leg.locked ? { transaction_id: leg.purchaseId } : {
        transaction_id: leg.purchaseId, amount_vnd: to.amount, investment_date: next.date,
        ...(ym ? { plan_month: monthStart(ym) } : {}),
        ...(leg.type === 'bank' ? {} : { units: to.units, unit_price: to.unitPrice, units_estimated: bought!.units_estimated && to.unitPrice === leg.unitPrice }),
      },
    }
  })
  const { error } = await supabase.rpc('edit_sale', { p_legs: legs })
  if (!error) return NextResponse.json({ transaction_id: ctx.sale.id })

  if (error.message?.includes('edit sale: the move changed') || error.code === 'P0002') return changed()
  const known = completedGoalError(error) ?? contentionError(error, 'This holding was being changed at the same time. Nothing was saved. Try again.', 'holding_busy')
  if (known) return known
  if (error.message?.includes('withdrawal invariant:')) {
    return NextResponse.json({ error: 'A later sale or withdrawal depends on these figures. Nothing was saved.', code: 'withdrawal_invariant' }, { status: 409 })
  }
  console.error('edit_sale failed', error.message)
  return NextResponse.json({ error: 'Failed to save the sale', code: 'failed' }, { status: 500 })
}
