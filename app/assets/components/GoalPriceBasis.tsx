'use client'

import { fmtCompact } from '@/lib/formatters'
import type { GoalInflationOutlook } from '@/lib/inflation'

export type PriceBasis = 'today' | 'future'

/** What the calculator saves towards. It changes nothing else about the goal. */
export function calculatorGoal<G extends { targetAmount: number | null }>(
  goal: G, outlook: GoalInflationOutlook | null, basis: PriceBasis,
): G {
  return basis === 'future' && outlook ? { ...goal, targetAmount: outlook.targetInFutureMoney } : goal
}

/** Today's prices or the prices at the deadline, for the calculator tab (#854). */
export default function GoalPriceBasis({ targetAmount, outlook, value, onChange, isVi }: {
  targetAmount: number | null
  /** Null without a target or an open deadline: then there is no future price. */
  outlook: GoalInflationOutlook | null
  value: PriceBasis
  onChange: (basis: PriceBasis) => void
  isVi: boolean
}) {
  if (!outlook || !targetAmount) return null
  const choices = [
    { v: 'today' as const, l: isVi ? 'Giá hôm nay' : "Today's prices", amount: targetAmount },
    { v: 'future' as const, l: isVi ? 'Giá tương lai' : 'Future prices', amount: outlook.targetInFutureMoney },
  ]
  return (
    <fieldset style={{ border: 'none', margin: 0, padding: 0, minWidth: 0 }}>
      <legend style={{ padding: 0, fontSize: 11, color: 'var(--c-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
        {isVi ? 'Tính theo' : 'Work it out in'}
      </legend>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 18px' }}>
        {choices.map((c) => (
          <label key={c.v} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 36, fontSize: 13, color: 'var(--c-ink)', cursor: 'pointer', fontVariantNumeric: 'tabular-nums' }}>
            <input type="radio" name="goal-price-basis" checked={value === c.v} onChange={() => onChange(c.v)} />
            <span>{c.l} <span style={{ color: 'var(--c-muted)' }}>· {fmtCompact(c.amount, isVi ? 'vi' : 'en')}</span></span>
          </label>
        ))}
      </div>
      {value === 'future' && (
        <p style={{ margin: 0, fontSize: 11, color: 'var(--c-muted)' }}>
          {isVi ? `Giả định lạm phát ${outlook.ratePct}%/năm.` : `Assumes ${outlook.ratePct}%/yr inflation.`}
        </p>
      )}
    </fieldset>
  )
}
