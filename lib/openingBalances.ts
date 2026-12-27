import type { RealizedRecurringContribution } from './finance'

/** A past month of a recurring saving that counts as saved without a deposit (recurring_opening_balances). */
export interface OpeningBalanceRow {
  id: string
  saving_id: string | null
  goal_id: string | null
  name: string
  month: string // 'YYYY-MM-01'
  amount_vnd: number
}

export const OPENING_BALANCE_COLUMNS = 'id, saving_id, goal_id, name, month, amount_vnd'

/**
 * The rows as contributions. A finished goal is no longer fed: its completion
 * froze these months into what it achieved (#722).
 */
export function openingContributions(rows: OpeningBalanceRow[], completedGoalIds: ReadonlySet<string> = new Set()): RealizedRecurringContribution[] {
  return rows
    .filter((r) => !(r.goal_id && completedGoalIds.has(r.goal_id)))
    .map((r) => ({ balanceId: r.id, savingId: r.saving_id ?? r.id, goalId: r.goal_id, name: r.name, amount: r.amount_vnd, date: r.month }))
}
