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

/**
 * Why record_over_opening_balance wrote nothing, for the client: the month is no
 * longer what the form showed, or the deposit does not fit it. Null for any other error.
 */
export function openingBalanceRefusal(error: { message?: string } | null): { error: string; code: string } | null {
  const why = error?.message?.match(/^opening balance: (.+)$/)?.[1]
  if (!why) return null
  return why === 'too small'
    ? { error: 'The deposit is smaller than the opening balance it replaces.', code: 'opening_balance_too_large' }
    : { error: 'This month of the opening balance cannot be replaced by this deposit.', code: 'opening_balance_changed' }
}
