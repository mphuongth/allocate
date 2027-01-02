import { todayIso } from './dates'
import { calcProjectedInterest, type RealizedRecurringContribution } from './finance'

/** A past month of a recurring saving that counts as saved without a deposit (recurring_opening_balances). */
export interface OpeningBalanceRow {
  id: string
  saving_id: string | null
  goal_id: string | null
  name: string
  month: string // 'YYYY-MM-01'
  /** What is still there: the part recorded as deposits is out of it. */
  amount_vnd: number
}

export const OPENING_BALANCE_COLUMNS = 'id, saving_id, goal_id, name, month, amount_vnd'

/**
 * The rows as contributions. A finished goal is no longer fed: its completion
 * froze these months into what it achieved (#722).
 */
export function openingContributions(rows: OpeningBalanceRow[], completedGoalIds: ReadonlySet<string> = new Set()): RealizedRecurringContribution[] {
  return rows
    .filter((r) => r.amount_vnd > 0 && !(r.goal_id && completedGoalIds.has(r.goal_id)))
    .map((r) => ({ balanceId: r.id, savingId: r.saving_id ?? r.id, goalId: r.goal_id, name: r.name, amount: r.amount_vnd, date: r.month }))
}

/** Why a write to a deposit and its month did nothing, for the client. Null for any other error. */
export function openingBalanceRefusal(error: { message?: string } | null): { error: string; code: string } | null {
  const why = error?.message?.match(/^opening balance: (.+)$/)?.[1]
  if (!why) return null
  return why === 'linked'
    ? { error: 'This deposit stands for an opening balance. Delete it and record it again to change this.', code: 'opening_balance_linked' }
    : { error: 'This month of the opening balance cannot be replaced by this deposit.', code: 'opening_balance_changed' }
}

/** What can be said about a deposit's balance: the fields that move its value. */
export interface DepositFigures {
  amount: number
  rate: number | null
  date: string
  expiry: string | null
}

/** A deposit recorded over the opening balance, with everything its edit or deletion touches. */
export interface RecordedBalance {
  balanceId: string
  /** The opening balance's month, 'YYYY-MM'. */
  month: string
  /** How much of the deposit is money the opening balance already counted. */
  part: number
  /** What is still in the opening balance of that month. */
  left: number
  deposit: DepositFigures
  /** The plan month the deposit counts for, 'YYYY-MM', and all that is recorded for it. */
  countedYm: string
  contributed: number
  /** Its amount is no longer the one recorded: renewed since, or made of several months. */
  fixed: 'renewed' | 'several' | null
  /** What was recorded on it since. */
  dependents: { kind: 'withdrawal' | 'move' | 'renewal' | 'topup'; date: string; amount: number }[]
}

const drawn = (rec: RecordedBalance) => rec.dependents.filter((d) => d.kind === 'withdrawal' || d.kind === 'move')
const withdrawn = (rec: RecordedBalance) => drawn(rec).reduce((s, d) => s + d.amount, 0)

/**
 * How much of the deposit is the opening balance's money at a new amount. What it
 * stands for already stays first; more is only taken when the user says so.
 */
export function partAt(rec: RecordedBalance, amount: number, takesMore: boolean): number {
  if (amount === rec.deposit.amount) return rec.part
  return Math.min(amount, takesMore ? rec.part + rec.left : rec.part)
}

/** Whether the new amount can be read two ways: new money, or more of the month's. */
export const canTakeMore = (rec: RecordedBalance, amount: number) => amount !== rec.deposit.amount && partAt(rec, amount, true) > partAt(rec, amount, false)

/** Why the deposit cannot become this (null: deleted) while what rests on it stands. */
export function recordedProblem(rec: RecordedBalance, next: DepositFigures | null): 'withdrawn' | 'dated' | 'fixed' | 'dependents' | null {
  if (!next) return rec.dependents.length > 0 ? 'dependents' : null
  if (rec.fixed && next.amount !== rec.deposit.amount) return 'fixed'
  if (next.amount < withdrawn(rec)) return 'withdrawn'
  if (next.date > rec.deposit.date && drawn(rec).some((d) => d.date < next.date)) return 'dated'
  return null
}

/**
 * What an edit does, or a deletion (`next` null). The money moved between the deposit
 * and the opening balance changes nothing; only new money and interest do. Interest is
 * counted up to the same moment of the day as the dashboard's (dashboardOverview).
 */
export function recordedImpact(rec: RecordedBalance, next: DepositFigures | null, part: number, now = Date.parse(todayIso())) {
  const interest = (d: DepositFigures | null) => (d ? calcProjectedInterest(d.amount - withdrawn(rec), d.rate, d.date, d.expiry, now) : 0)
  const amount = next?.amount ?? 0
  const capital = amount - part - (rec.deposit.amount - rec.part)
  const interestChange = Math.round(interest(next) - interest(rec.deposit))
  return {
    /** The opening balance afterwards. */
    left: rec.left + rec.part - part,
    contributed: rec.contributed + amount - rec.deposit.amount,
    capital,
    interest: interestChange,
    netWorth: capital + interestChange,
  }
}
