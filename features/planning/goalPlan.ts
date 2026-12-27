// How far a goal, and the month, have come: what was planned, what is in, and what is
// still missing. Missing is counted line by line, so money put in beyond one line, or
// outside the plan, never hides that another line got nothing.

import { contributionProgress, type GoalItem, type GoalRow } from '@/lib/planning'
import type { Goal } from './contracts'

export type LineStatus = 'none' | 'upcoming' | 'partial' | 'full' | 'over' | 'skipped' | 'paused' | 'parked'

export interface LineState {
  status: LineStatus
  planned: number
  contributed: number
  missing: number
  over: number
  /** Share of the plan met, 0–100. */
  pct: number
}

/** `future`: the month on screen has not come yet, so nothing is late. */
export function lineState(item: GoalItem, future = false): LineState {
  if (item.parkedIn) {
    // The deposit it was parked in may hold other lines too; the line itself is done.
    return { status: 'parked', planned: item.amount, contributed: item.amount, missing: 0, over: 0, pct: 100 }
  }
  const contributed = item.contributed ?? 0
  if (item.skipped) {
    return { status: item.off === 'paused' ? 'paused' : 'skipped', planned: 0, contributed, missing: 0, over: contributed, pct: 0 }
  }
  const p = contributionProgress(item.amount, contributed)
  return { status: p.status === 'none' && future ? 'upcoming' : p.status, planned: item.amount, contributed, missing: p.remaining, over: p.over, pct: p.pct }
}

export interface GoalPlan {
  goal: GoalRow
  planned: number
  /** Everything recorded for the goal this month. */
  contributed: number
  missing: number
  /** The part of `contributed` no line asked for. */
  beyond: number
  pct: number
  status: LineStatus
}

const shareDone = (planned: number, missing: number) => (planned > 0 ? ((planned - missing) / planned) * 100 : 0)

export function goalPlan(goal: GoalRow, future = false): GoalPlan {
  const lines = goal.items.map((i) => lineState(i, future))
  const planned = goal.totalAllocated
  const missing = lines.reduce((s, l) => s + l.missing, 0)
  const beyond = Math.max(0, goal.contributed - (planned - missing))
  const status: LineStatus = planned <= 0
    ? (goal.contributed > 0 ? 'over' : lines.length > 0 && lines.every((l) => l.status === 'paused') ? 'paused' : 'skipped')
    : missing <= 0 ? (beyond > 0 ? 'over' : 'full')
    : missing < planned ? 'partial'
    : future ? 'upcoming' : 'none'
  return { goal, planned, contributed: goal.contributed, missing, beyond, pct: shareDone(planned, missing), status }
}

export function monthPlan(goals: GoalPlan[]) {
  const sum = (key: 'planned' | 'contributed' | 'missing' | 'beyond') => goals.reduce((s, g) => s + g[key], 0)
  const planned = sum('planned'), missing = sum('missing')
  return { planned, contributed: sum('contributed'), missing, beyond: sum('beyond'), pct: shareDone(planned, missing) }
}

/** Goals nothing is planned for and nothing went into this month. */
export function goalsWithoutPlan(goals: Goal[], byGoal: GoalRow[]): Goal[] {
  const shown = new Set(byGoal.map((g) => g.goalId))
  return goals.filter((g) => !shown.has(g.goal_id))
}

/** A share with one decimal at most, never rounded up to a whole that is not there yet: 37,5%. */
export function percentText(pct: number, isVI: boolean): string {
  const shown = pct > 0 && pct < 100 ? Math.min(99.9, Math.max(0.1, Math.round(pct * 10) / 10)) : Math.round(pct)
  return `${String(shown).replace('.', isVI ? ',' : '.')}%`
}

/** `when`: the month as planModel's monthPhrase says it. */
export function lineStatusLabel(status: LineStatus, isVI: boolean, when = isVI ? 'tháng này' : 'this month'): string {
  switch (status) {
    case 'none': return isVI ? 'Chưa góp' : 'Nothing yet'
    case 'upcoming': return isVI ? 'Chưa đến kỳ' : 'Not due yet'
    case 'partial': return isVI ? 'Đã góp một phần' : 'Partly in'
    case 'full': return isVI ? 'Đã góp đủ' : 'Fully in'
    case 'over': return isVI ? 'Góp vượt kế hoạch' : 'Beyond the plan'
    case 'skipped': return isVI ? `Bỏ qua ${when}` : `Skipped ${when}`
    case 'paused': return isVI ? 'Đang tạm dừng' : 'Paused'
    case 'parked': return isVI ? 'Đã gửi tiết kiệm thay' : 'Put in a deposit instead'
  }
}

/** The one thing to do next about a line. */
export type LineAction = 'record' | 'record_rest' | 'view' | 'restore' | 'resume'

export function lineAction(status: LineStatus): LineAction {
  switch (status) {
    case 'none': case 'upcoming': return 'record'
    case 'partial': return 'record_rest'
    case 'skipped': return 'restore'
    case 'paused': return 'resume'
    default: return 'view'
  }
}

export function lineActionLabel(action: LineAction, item: Pick<GoalItem, 'type'>, isVI: boolean): string {
  switch (action) {
    case 'record': return item.type === 'fund' ? (isVI ? 'Ghi nhận đã mua' : 'Record buy') : (isVI ? 'Ghi nhận đã gửi' : 'Record deposit')
    case 'record_rest': return isVI ? 'Ghi nhận phần còn thiếu' : 'Record what is missing'
    case 'view': return isVI ? 'Xem giao dịch' : 'View transactions'
    case 'restore': return isVI ? 'Khôi phục kế hoạch tháng' : 'Plan this month again'
    case 'resume': return isVI ? 'Tiếp tục định kỳ' : 'Resume'
  }
}
