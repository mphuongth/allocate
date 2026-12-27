'use client'

import { useTranslations } from 'next-intl'
import { fmt, fmtCompact, fmtPct } from '@/lib/formatters'
import { gainTone } from '@/lib/gainTone'
import { GoalExcessNote, OverdueBadge, ProgressCreditNote } from './goalDetailShared'
import { GoalOutlookBadge } from './GoalStatusBadge'
import { isGoalOverdue } from './goalDetailModel'
import { progressCredit } from '@/lib/withdrawalProgress'
import { goalCompletion } from '@/lib/finishGoal'
import type { PlannedLine } from '@/lib/goalForecast'
import { fmtProgressPct, goalExcess } from '@/lib/goalProgress'

interface Props {
  goalName: string
  targetAmount: number | null
  targetDate?: string | null
  currentValue: number
  progressValue?: number
  locale: string
  profitLoss: number
  profitLossPercentage: number
  progressPercentage: number | null
  transactionCount: number
  plannedLines?: PlannedLine[]
  // The completion snapshot (#650) — spread in from GoalData by the dashboard.
  completedAt?: string | null
  completionValue?: number | null
  completionPercentage?: number | null
  onClick: () => void
}

export default function GoalCard({
  goalName, targetAmount, targetDate, currentValue, progressValue, locale,
  profitLoss, profitLossPercentage, progressPercentage, transactionCount, plannedLines,
  completedAt, completionValue, completionPercentage,
  onClick,
}: Props) {
  const t = useTranslations('dashboard')
  const creditedWithdrawn = progressCredit(currentValue, progressValue)
  // A finished goal reads its snapshot: the holdings it is "worth" are gone, so
  // deriving the bar from them would show a completed goal at 0%.
  const completion = goalCompletion({ completedAt, completionValue, completionPercentage })
  const progress = Math.min(completion ? completion.percentage : (progressPercentage ?? 0), 100)
  const excess = goalExcess(completion ? completion.value : (progressValue ?? currentValue), targetAmount)
  const isComplete = completion !== null || (progressPercentage !== null && progressPercentage >= 100)

  return (
    <button
      onClick={onClick}
      style={{
        width: '100%', textAlign: 'left', cursor: 'pointer',
        background: 'var(--c-card)',
        border: '1px solid var(--c-line)',
        borderRadius: 'var(--r-card)',
        boxShadow: 'var(--shadow-card)',
        padding: '16px',
        display: 'block',
        fontFamily: 'inherit',
        transition: 'box-shadow 120ms, border-color 120ms',
      }}
      onMouseEnter={(e) => (e.currentTarget.style.boxShadow = 'var(--shadow-pop)')}
      onMouseLeave={(e) => (e.currentTarget.style.boxShadow = 'var(--shadow-card)')}
    >
      {/* Header: name + progress % chip */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{
            fontSize: 14, fontWeight: 600, color: 'var(--c-ink)',
            letterSpacing: '-0.005em',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {goalName}
          </div>
          {targetAmount != null && (
            <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
              {t('goalTarget', { amount: fmtCompact(targetAmount, locale) })}
            </div>
          )}
        </div>
        {isGoalOverdue({ targetDate, progressPercentage, completedAt }) && <OverdueBadge isVi={locale === 'vi'} />}
        {(progressPercentage !== null || completion) && (
          <span data-testid={completion ? 'goal-completed-badge' : undefined} style={{
            display: 'inline-flex', alignItems: 'center',
            fontSize: 11, fontWeight: 500, padding: '3px 8px', borderRadius: 999,
            background: isComplete ? 'var(--c-pos-tint)' : 'var(--c-navy-tint)',
            color: isComplete ? 'var(--c-pos)' : 'var(--c-navy)',
            flexShrink: 0,
            fontVariantNumeric: 'tabular-nums',
          }}>
            {completion ? `${locale === 'vi' ? 'Hoàn thành' : 'Completed'} · ` : ''}{fmtProgressPct(progress, locale === 'vi')}
          </span>
        )}
      </div>

      {/* Current value */}
      <div style={{
        fontSize: 18, fontWeight: 600, letterSpacing: '-0.02em',
        marginTop: 10, fontVariantNumeric: 'tabular-nums',
        overflowWrap: 'break-word', wordBreak: 'break-word', lineHeight: 1.2,
      }}>
        {fmt(completion ? completion.value : currentValue)}
      </div>

      {/* Progress bar */}
      {(targetAmount != null || completion) && (
        <div style={{ marginTop: 10 }}>
          <div style={{
            width: '100%', height: 6,
            background: 'var(--c-track-soft)', borderRadius: 999, overflow: 'hidden',
          }}>
            <div style={{
              height: '100%', borderRadius: 999,
              width: `${progress}%`,
              background: isComplete ? 'var(--c-pos)' : 'var(--c-progress)',
              transition: 'width 400ms ease',
            }} />
          </div>
          <GoalOutlookBadge goal={{ targetAmount, targetDate: targetDate ?? null, currentValue, progressValue, progressPercentage, completedAt, plannedLines }} isVi={locale === 'vi'} style={{ marginTop: 8 }} />
          <GoalExcessNote amount={excess} isVi={locale === 'vi'} style={{ marginTop: 6 }} />
          {targetAmount != null && creditedWithdrawn > 0 && (
            <ProgressCreditNote amount={creditedWithdrawn} isVi={locale === 'vi'} style={{ marginTop: 6 }} />
          )}
        </div>
      )}

      {/* Footer: P&L. Withheld once the goal is finished — every one of these
          numbers describes LIVE holdings, and a completed goal has none, so the
          overview recomputes them to zero. "+0 ₫ · 0.00% · 0 transactions" under
          a goal with years of profitable history is worse than saying nothing
          (#650). What the goal achieved is the snapshot above. */}
      {!completion && (
      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        marginTop: 10, fontSize: 11, color: 'var(--c-muted)',
      }}>
        <span style={{
          color: gainTone(profitLossPercentage).color,
          fontWeight: 500, fontVariantNumeric: 'tabular-nums',
        }}>
          {profitLoss >= 0 ? '+' : ''}{fmtCompact(profitLoss, locale)} · {fmtPct(profitLossPercentage, locale === 'vi')}
        </span>
        <span>{t('transactions', { count: transactionCount })}</span>
      </div>
      )}
    </button>
  )
}
