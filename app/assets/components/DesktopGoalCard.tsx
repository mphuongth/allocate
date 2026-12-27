'use client'

import { fmt, fmtCompact, fmtPct } from '@/lib/formatters'
import { gainTone } from '@/lib/gainTone'
import { GoalExcessNote, OverdueBadge, ProgressCreditNote } from './goalDetailShared'
import { GoalOutlookBadge } from './GoalStatusBadge'
import { isGoalOverdue } from './goalDetailModel'
import { progressCredit } from '@/lib/withdrawalProgress'
import { goalCompletion } from '@/lib/finishGoal'
import { fmtProgressPct, goalExcess } from '@/lib/goalProgress'
import type { GoalData } from '@/features/dashboard/contracts'

interface Props {
  goal: GoalData
  locale: string
  onClick: () => void
}

export default function DesktopGoalCard({ goal, locale, onClick }: Props) {
  const isPos = goal.profitLoss >= 0
  // A finished goal shows what it finished AT (#650). Its live balance is zero —
  // the money bought the thing the goal was for — so the card must read the
  // snapshot, not recompute from holdings that no longer exist.
  const completion = goalCompletion(goal)
  const progress = completion ? completion.percentage : (goal.progressPercentage ?? 0)
  const isComplete = progress >= 100
  const isVi = locale === 'vi'
  const excess = goalExcess(completion ? completion.value : (goal.progressValue ?? goal.currentValue), goal.targetAmount)
  const creditedWithdrawn = progressCredit(goal.currentValue, goal.progressValue)

  return (
    <button
      onClick={onClick}
      className="cn-card"
      style={{
        width: '100%', textAlign: 'left', padding: '16px',
        cursor: 'pointer', display: 'block',
        border: '1px solid var(--c-line)',
        transition: 'box-shadow 120ms',
      }}
      onMouseEnter={(e) => { e.currentTarget.style.boxShadow = '0 4px 12px rgba(18,43,69,0.10)' }}
      onMouseLeave={(e) => { e.currentTarget.style.boxShadow = 'var(--shadow-card)' }}
    >
      {/* Header row */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--c-ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', letterSpacing: '-0.005em' }}>
            {goal.goalName}
          </div>
          {goal.targetAmount && (
            <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 2 }}>
              {isVi ? 'Mục tiêu' : 'Target'} · {fmtCompact(goal.targetAmount, locale)}
            </div>
          )}
        </div>
        {isGoalOverdue(goal) && <OverdueBadge isVi={isVi} />}
        {(goal.progressPercentage !== null || completion) && (
          <span data-testid={completion ? 'goal-completed-badge' : undefined} style={{
            display: 'inline-flex',
            padding: '3px 8px', borderRadius: 999,
            fontSize: 11, fontWeight: 700, flexShrink: 0,
            background: isComplete ? 'var(--c-pos-tint)' : 'var(--c-navy-tint)',
            color: isComplete ? 'var(--c-pos)' : 'var(--c-navy)',
          }}>
            {completion ? `${isVi ? 'Hoàn thành' : 'Completed'} · ` : ''}{fmtProgressPct(progress, isVi)}
          </span>
        )}
      </div>

      {/* Current value — full precision like mobile */}
      <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.025em', lineHeight: 1.1, marginTop: 10, marginBottom: 10, overflowWrap: 'break-word', wordBreak: 'break-word' }}>
        {fmt(completion ? completion.value : goal.currentValue)}
      </div>

      {/* Progress bar */}
      {(goal.progressPercentage !== null || completion) && (
        <div style={{ height: 5, borderRadius: 999, background: 'var(--c-track)', overflow: 'hidden', marginTop: 10 }}>
          <div style={{
            height: '100%',
            width: `${Math.min(progress, 100)}%`,
            borderRadius: 999,
            background: isComplete ? 'var(--c-pos)' : 'var(--c-progress)',
            transition: 'width 400ms ease',
          }} />
        </div>
      )}

      <GoalOutlookBadge goal={goal} isVi={isVi} style={{ marginTop: 8 }} />
      <GoalExcessNote amount={excess} isVi={isVi} style={{ marginTop: 6 }} />
      {goal.progressPercentage !== null && creditedWithdrawn > 0 && (
        <ProgressCreditNote amount={creditedWithdrawn} isVi={isVi} style={{ marginTop: 6 }} />
      )}

      {/* P&L row + transaction count. Withheld once the goal is finished: these
          describe LIVE holdings, which a completed goal has none of, so the
          overview recomputes them to zero (#650). */}
      {!completion && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, fontSize: 11, color: 'var(--c-muted)' }}>
          <span style={{ color: gainTone(goal.profitLossPercentage).color, fontWeight: 500 }}>
            {isPos ? '+' : ''}{fmtCompact(goal.profitLoss, locale)} · {fmtPct(goal.profitLossPercentage, isVi)}
          </span>
          {goal.transactionCount > 0 && (
            <span>{goal.transactionCount} {isVi ? 'giao dịch' : goal.transactionCount === 1 ? 'transaction' : 'transactions'}</span>
          )}
        </div>
      )}
    </button>
  )
}
