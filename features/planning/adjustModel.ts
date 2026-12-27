// The lines of a month the "adjust the allocation" dialog can change, and what a
// set of new amounts does to the month. Pure: the writes are in adjustActions.

import type { GoalRow } from '@/lib/planning'
import type { OtherExpense } from './contracts'

type AdjustKind = 'rec' | 'dca' | 'other'

export interface AdjustLine {
  key: string
  kind: AdjustKind
  /** The saving, fund or one-off expense the line stands for. */
  id: string
  name: string
  goalName: string | null
  /** Planned for this month now. */
  amount: number
  /** The recurring amount every month follows; the amount itself for a one-off. */
  base: number
  /** Already in this month: the plan cannot go below it. */
  contributed: number
}

/** What the user may lower: savings, DCA and one-offs. Never fixed costs, debts or insurance. */
export function adjustableLines(byGoal: GoalRow[], otherExpenses: OtherExpense[]): AdjustLine[] {
  const planned = byGoal.flatMap((g) => g.items.flatMap((i): AdjustLine[] => {
    const id = i.isFundDca ? i.fundId : i.isRecurring ? i.recurringId : null
    if (!id || i.skipped || i.parkedIn || i.amount <= 0) return []
    const kind = i.isFundDca ? 'dca' : 'rec'
    return [{
      key: `${kind}:${id}`, kind, id, name: i.name, goalName: g.isUnallocated ? null : g.goalName,
      amount: i.amount, base: i.baseAmount ?? i.amount, contributed: i.contributed ?? 0,
    }]
  }))
  return [...planned, ...otherExpenses.map((o): AdjustLine => ({
    key: `other:${o.id}`, kind: 'other', id: o.id, name: o.description, goalName: null,
    amount: o.amount_vnd, base: o.amount_vnd, contributed: 0,
  }))]
}

/** What a line can still give up: never below what is already in. */
const roomOf = (line: AdjustLine, amount = line.amount) => Math.max(0, amount - line.contributed)

/**
 * `cut` taken from a group of lines, each by its share of what it can give. The last
 * đồng land on the line with the most room, so the group gives exactly `cut`. Null
 * when the group cannot give that much.
 */
export function spreadCut(lines: AdjustLine[], amounts: Record<string, number>, cut: number, keepAboveZero: boolean): Record<string, number> | null {
  const now = (l: AdjustLine) => amounts[l.key] ?? l.amount
  const room = (l: AdjustLine) => Math.max(0, roomOf(l, now(l)) - (keepAboveZero && l.contributed === 0 && l.kind !== 'other' ? 1 : 0))
  const total = lines.reduce((s, l) => s + room(l), 0)
  if (cut <= 0 || total < cut) return null
  const cuts = lines.map((l) => ({ l, cut: Math.floor((cut * room(l)) / total) }))
  let left = cut - cuts.reduce((s, c) => s + c.cut, 0)
  for (const c of [...cuts].sort((a, b) => room(b.l) - room(a.l))) {
    const more = Math.min(left, room(c.l) - c.cut)
    c.cut += more
    left -= more
  }
  return Object.fromEntries(cuts.map((c) => [c.l.key, now(c.l) - c.cut]))
}

export type AdjustScope = 'month' | 'from'
export interface AdjustChange { line: AdjustLine; amount: number }
type LineError = 'below_contributed' | 'zero_recurring'

/** Raw typed amounts by line key; a key left out is a line left as it is. */
export function adjustmentOf(lines: AdjustLine[], typed: Record<string, string>, scope: AdjustScope, remaining: number) {
  const changes: AdjustChange[] = []
  const errors: Record<string, LineError> = {}
  let freed = 0
  for (const line of lines) {
    if (typed[line.key] === undefined) continue
    const amount = Math.max(0, Math.round(Number(typed[line.key]) || 0))
    freed += line.amount - amount
    if (amount === line.amount) continue
    changes.push({ line, amount })
    if (amount < line.contributed) errors[line.key] = 'below_contributed'
    // Stopping a recurring plan for good is its own decision, made where it is managed.
    else if (amount === 0 && scope === 'from' && line.kind !== 'other') errors[line.key] = 'zero_recurring'
  }
  return { changes, errors, remainingAfter: remaining + freed }
}
