import type { CSSProperties } from 'react'
import { goalOutlook, type GoalStatus } from '@/lib/goalForecast'
import { isGoalOverdue } from './goalDetailModel'

const LOOK: Record<GoalStatus, { vi: string; en: string; bg: string; fg: string }> = {
  reached: { vi: 'Đã đạt mục tiêu', en: 'Goal reached', bg: 'var(--c-pos-tint)', fg: 'var(--c-pos)' },
  on_track: { vi: 'Đúng tiến độ', en: 'On track', bg: 'var(--c-pos-tint)', fg: 'var(--c-pos)' },
  at_risk: { vi: 'Có nguy cơ chậm', en: 'At risk', bg: 'var(--c-warn-tint)', fg: 'var(--c-warn)' },
  behind: { vi: 'Chậm tiến độ', en: 'Behind', bg: 'var(--c-neg-tint)', fg: 'var(--c-neg)' },
}

/** Where the plan takes a goal by its deadline (lib/goalForecast statusFor). */
export default function GoalStatusBadge({ status, isVi, style }: { status: GoalStatus; isVi: boolean; style?: CSSProperties }) {
  const look = LOOK[status]
  return (
    <span data-testid="goal-status" data-status={status} style={{ display: 'inline-flex', flexShrink: 0, whiteSpace: 'nowrap', fontSize: 11, fontWeight: 600, padding: '3px 8px', borderRadius: 999, background: look.bg, color: look.fg, ...style }}>
      {isVi ? look.vi : look.en}
    </span>
  )
}

/** The status on a goal card or header. An overdue goal already says so. */
export function GoalOutlookBadge({ goal, isVi, style }: {
  goal: Parameters<typeof goalOutlook>[0] & { progressPercentage: number | null }
  isVi: boolean
  style?: CSSProperties
}) {
  const outlook = goalOutlook(goal)
  if (!outlook || (outlook.status !== 'reached' && isGoalOverdue(goal))) return null
  return <GoalStatusBadge status={outlook.status} isVi={isVi} style={style} />
}
