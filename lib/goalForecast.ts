// Where a goal is heading: what the plan puts into it every month, what that adds
// up to at the deadline, and the status read off it.
//
// The return is taken as 0%: only what is there today plus what goes in. It is an
// assumption the screens state, not a prediction.

import { isPastYm, monthsUntilYm } from './dates'
import { amountInMonth, offKindIn, plannedUntil, rowsOf, type AmountHistoryRow, type OffPeriodRow } from './recurringPeriods'

/** One line of the plan that pays into a goal every month. */
export interface PlannedLine {
  name: string
  amount: number
  kind: 'fund' | 'bank'
  /** The last month it is paid, "YYYY-MM"; null when it has no end. */
  until: string | null
}

interface DcaFund { id?: string; name: string; code?: string | null; is_dca?: boolean | null; dca_monthly_amount_vnd?: number | null; dca_goal_id?: string | null }
interface Recurring { saving_id?: string; name: string; goal_id: string | null; amount_vnd: number; effective_from?: string | null; effective_to?: string | null }

/**
 * What the plan pays into each goal every month, from the standing definitions:
 * a fund's DCA and the recurring savings in force in `ym`. Never from what one
 * month happened to receive, nor from that month's own adjustment. One that is
 * paused or not started in `ym` pays in nothing.
 */
export function plannedLinesByGoal(
  funds: DcaFund[], recurring: Recurring[], ym: string,
  periods: { history: AmountHistoryRow[]; off: OffPeriodRow[] } = { history: [], off: [] },
): Map<string, PlannedLine[]> {
  const byGoal = new Map<string, PlannedLine[]>()
  const add = (goalId: string | null | undefined, line: PlannedLine) => {
    if (!goalId || !(line.amount > 0)) return
    byGoal.set(goalId, [...(byGoal.get(goalId) ?? []), line])
  }
  const offOf = (id?: string) => (id ? rowsOf(periods.off, id) : [])
  const paused = (id?: string) => offKindIn(offOf(id), ym) != null
  const stops = (id?: string) => plannedUntil(offOf(id))
  const inForce = (id: string | undefined, base: number) => (id ? amountInMonth(rowsOf(periods.history, id), base, ym) : base)
  for (const f of funds) {
    if (!f.is_dca || paused(f.id)) continue
    add(f.dca_goal_id, { name: f.code || f.name, amount: inForce(f.id, f.dca_monthly_amount_vnd ?? 0), kind: 'fund', until: stops(f.id) })
  }
  for (const r of recurring) {
    const from = r.effective_from?.slice(0, 7), to = r.effective_to?.slice(0, 7) ?? null
    if ((from && from > ym) || (to && to < ym) || paused(r.saving_id)) continue
    add(r.goal_id, { name: r.name, amount: inForce(r.saving_id, r.amount_vnd), kind: 'bank', until: to ?? stops(r.saving_id) })
  }
  return byGoal
}

export const plannedMonthly = (lines: PlannedLine[]): number => lines.reduce((s, l) => s + l.amount, 0)

/** A forecast is no exact figure: to the nearest 1,000₫ wherever one is shown. */
export const forecastVnd = (n: number): number => Math.round(n / 1000) * 1000

/** What to put in each month, rounded up: paying it always reaches the target. */
export const perMonthVnd = (n: number): number => Math.ceil(n / 1000) * 1000

export type GoalStatus = 'reached' | 'on_track' | 'at_risk' | 'behind'

/** Below this share of the target at the deadline, a goal is behind, not at risk. */
export const AT_RISK_FROM = 0.9

/**
 * The status rule, stated on screen too: by the deadline the plan reaches the whole
 * target (on track), at least 90% of it (at risk), or less (behind).
 */
export function statusFor(projected: number, target: number): GoalStatus {
  return projected >= target ? 'on_track' : projected >= target * AT_RISK_FROM ? 'at_risk' : 'behind'
}

export interface GoalOutlook {
  status: GoalStatus
  monthly: number
  /** 0 once the deadline has gone by. */
  monthsLeft: number
  projected: number
  /** projected − target; negative is what will be missing. */
  difference: number
  neededPerMonth: number
}

/**
 * A goal's standing, or null when there is nothing to judge it by: no target, no
 * deadline (never called late), already finished, or a plan that is not known.
 */
export function goalOutlook(goal: {
  targetAmount: number | null
  targetDate: string | null
  currentValue: number
  progressValue?: number
  completedAt?: string | null
  plannedLines?: PlannedLine[]
}): GoalOutlook | null {
  const target = goal.targetAmount
  if (!target || target <= 0 || goal.completedAt) return null
  // Off the money still held, as the forecast is. A goal whose bar is full only
  // through money already withdrawn for it is neither reached nor late: no status.
  const current = goal.currentValue
  const monthly = plannedMonthly(goal.plannedLines ?? [])
  if (current >= target) return { status: 'reached', monthly, monthsLeft: 0, projected: current, difference: current - target, neededPerMonth: 0 }
  if ((goal.progressValue ?? 0) >= target || !goal.targetDate || !goal.plannedLines) return null
  const monthsLeft = isPastYm(goal.targetDate) ? 0 : monthsUntilYm(goal.targetDate)
  const projected = current + monthly * monthsLeft
  return {
    status: monthsLeft === 0 ? 'behind' : statusFor(projected, target),
    monthly, monthsLeft, projected, difference: projected - target,
    neededPerMonth: monthsLeft > 0 ? (target - current) / monthsLeft : 0,
  }
}
