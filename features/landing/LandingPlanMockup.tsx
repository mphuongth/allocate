import { useLocale, useTranslations } from 'next-intl'
import { fmt, fmtCompact } from '@/lib/formatters'
import { CANVAS, INK, LINE, MUTED, NAVY, NAVY_TINT, PLAN } from './landingSample'

// Scaled-down still of the real Monthly plan screen for the landing spotlight. Same rule as
// LandingAppMockup: copy comes from the screen's own i18n keys (planning.*) and money from
// the app's own formatter, so it follows the page locale and stays honest as the app moves.

export function LandingPlanMockup() {
  const locale = useLocale()
  const t = useTranslations('landing')
  const tPlan = useTranslations('planning')

  return (
    <div style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 16, boxShadow: '0 8px 24px rgba(15,42,74,0.12)', overflow: 'hidden' }}>
      {/* Header — screen name + the month it is planning */}
      <div style={{ background: CANVAS, borderBottom: `1px solid ${LINE}`, padding: '14px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: INK, letterSpacing: '-0.02em' }}>{tPlan('title')}</div>
        <div style={{ fontSize: 11, color: MUTED, fontWeight: 500 }}>{t('mockPlanMonth')} · {t('sampleFigures')}</div>
      </div>

      <div style={{ padding: '16px 18px' }}>
        {/* Summary — the two figures the real plan header leads with */}
        <div style={{ background: NAVY_TINT, borderRadius: 10, padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: NAVY }}>{tPlan('rowTotal')}</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: NAVY, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}>{fmtCompact(PLAN.allocated, locale)}</div>
            <div style={{ fontSize: 11, color: 'rgba(15,42,74,0.6)', marginTop: 2 }}>{tPlan('salaryRow', { amount: fmt(PLAN.salary) })}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: NAVY }}>{tPlan('rowRemaining')}</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: NAVY, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}>{fmtCompact(PLAN.remaining, locale)}</div>
          </div>
        </div>

        {/* Per-goal allocation — the real plan's "Mục tiêu" column */}
        <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 600, color: MUTED, marginBottom: 8 }}>{tPlan('colGoal')}</div>
        {PLAN.goals.map((row) => (
          <div key={row.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 0', borderBottom: `1px solid ${LINE}` }}>
            <div>
              <div style={{ fontSize: 12, fontWeight: 600, color: INK }}>{t(row.key)}</div>
              <div style={{ fontSize: 11, color: MUTED, marginTop: 1 }}>{row.sub}</div>
            </div>
            <div style={{ fontSize: 13, fontWeight: 700, color: INK, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.02em' }}>{fmtCompact(row.amount, locale)}</div>
          </div>
        ))}

        {/* What the month costs before any goal: without these the total does not add up. */}
        {([['rowFixedExpenses', PLAN.fixedExpenses], ['rowInsurance', PLAN.insurance]] as const).map(([key, amount], i) => (
          <div key={key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 0', borderBottom: i === 0 ? `1px solid ${LINE}` : 'none' }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: INK }}>{tPlan(key)}</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: INK, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.02em' }}>{fmtCompact(amount, locale)}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
