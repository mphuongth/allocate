// The recurring plans (savings and fund DCA) as the list that manages them shows
// each: what it is by default, what the month on screen plans, and whether it runs.

import type { GoalItem } from '@/lib/planning'
import { amountInMonth, comingAmount, offKindIn, shiftYm, startsIn, type AmountHistoryRow, type OffPeriodRow } from '@/lib/recurringPeriods'

export interface SavingRow {
  saving_id: string
  name: string
  product?: string | null
  goal_id: string | null
  amount_vnd: number
  effective_from: string | null
  effective_to: string | null
  linked_deposit_tx_id: string | null
  savings_goals?: { goal_name: string } | null
  history?: AmountHistoryRow[]
  off_periods?: OffPeriodRow[]
  last_recorded_month?: string | null
}

export interface DcaRow {
  id: string
  name: string
  code: string | null
  is_dca: boolean
  dca_monthly_amount_vnd: number | null
  dca_goal_id: string | null
  history: AmountHistoryRow[]
  off_periods: OffPeriodRow[]
  last_recorded_month: string | null
}

export type RunState = 'active' | 'upcoming' | 'paused' | 'ended'

export interface RecurringEntry {
  kind: 'saving' | 'dca'
  id: string
  name: string
  goalId: string | null
  goalName: string | null
  /** The monthly amount in force in the month on screen, before that month's own changes. */
  base: number
  /** The amount it changes to later, and from when. */
  coming: { from: string; amount: number } | null
  /** What the month on screen plans for it. */
  planned: number
  contributed: number
  state: RunState
  /** First month planned (YYYY-MM); null: from the beginning. */
  from: string | null
  /** Last month planned; null: no end. */
  until: string | null
  /** It stops after the month on screen: paused or ended from there. */
  stops: { kind: 'paused' | 'ended'; from: string } | null
  /** Up to which month money is recorded for it. */
  lastRecorded: string | null
}

const ymOf = (date: string | null | undefined) => date?.slice(0, 7) ?? null

/** `line`: the item in the month's plan; undefined when that month has no plan yet. */
function entry(kind: 'saving' | 'dca', r: {
  id: string; name: string; goalId: string | null; goalName: string | null; amount: number
  from: string | null; to: string | null; history: AmountHistoryRow[]; off: OffPeriodRow[]; lastRecorded: string | null
}, ym: string, lines: GoalItem[] | null): RecurringEntry {
  const from = startsIn(r.off) ?? r.from
  const open = r.off.filter((p) => !p.to_month && p.from_month && p.kind !== 'not_started')
    .map((p) => ({ kind: p.kind as 'paused' | 'ended', from: ymOf(p.from_month)! }))
  if (r.to) open.push({ kind: 'ended', from: shiftYm(r.to, 1) })
  open.sort((a, b) => a.from.localeCompare(b.from))
  const offNow = offKindIn(r.off, ym)
  const state: RunState = (from && ym < from) || offNow === 'not_started' ? 'upcoming'
    : (r.to && ym > r.to) || offNow === 'ended' ? 'ended'
    : offNow === 'paused' ? 'paused' : 'active'
  const line = lines?.find((l) => (kind === 'saving' ? l.recurringId === r.id : l.isFundDca && l.fundId === r.id))
  const base = amountInMonth(r.history, r.amount, ym)
  return {
    kind, id: r.id, name: r.name, goalId: r.goalId, goalName: r.goalName, base,
    coming: comingAmount(r.history, r.amount, ym),
    planned: lines ? (line && !line.skipped ? line.amount : 0) : state === 'active' ? base : 0,
    contributed: line?.contributed ?? 0,
    state, from,
    until: open[0] ? shiftYm(open[0].from, -1) : null,
    stops: open.find((s) => s.from > ym) ?? null,
    lastRecorded: r.lastRecorded,
  }
}

/** `lines`: the month's plan by item, or null when it has no plan yet. */
export function savingEntries(rows: SavingRow[], ym: string, lines: GoalItem[] | null): RecurringEntry[] {
  return rows.map((s) => entry('saving', {
    id: s.saving_id, name: s.name, goalId: s.goal_id, goalName: s.savings_goals?.goal_name ?? null, amount: s.amount_vnd,
    from: ymOf(s.effective_from), to: ymOf(s.effective_to), history: s.history ?? [], off: s.off_periods ?? [], lastRecorded: s.last_recorded_month ?? null,
  }, ym, lines))
}

export function dcaEntries(rows: DcaRow[], ym: string, lines: GoalItem[] | null): RecurringEntry[] {
  return rows.filter((f) => f.is_dca).map((f) => entry('dca', {
    id: f.id, name: f.name, goalId: f.dca_goal_id, goalName: null, amount: f.dca_monthly_amount_vnd ?? 0,
    from: null, to: null, history: f.history, off: f.off_periods, lastRecorded: f.last_recorded_month,
  }, ym, lines))
}

/** What the items cost a month by default, and what the month on screen really plans. */
export function recurringTotals(entries: RecurringEntry[]) {
  return {
    base: entries.reduce((s, e) => s + (e.state === 'active' ? e.base : 0), 0),
    planned: entries.reduce((s, e) => s + e.planned, 0),
  }
}

/** The first month a stop can take effect: the one on screen, or after the last one with money in it. */
export function earliestStop(e: Pick<RecurringEntry, 'lastRecorded'>, ym: string): string {
  const free = e.lastRecorded ? shiftYm(e.lastRecorded, 1) : null
  return free && free > ym ? free : ym
}
