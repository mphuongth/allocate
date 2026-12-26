import { useLocale, useTranslations } from 'next-intl'
import { fmtCompact, fmtShare } from '@/lib/formatters'
import { CANVAS, GAIN, GAIN_PCT, GOALS, INK, KPI_VALUES, LINE, MUTED, NAVY, NET_WORTH, POS, POS_TINT } from './landingSample'

// The Overview as a phone shows it: one column, no sidebar, no browser frame. The hero
// swaps to this below 640px, where LandingAppMockup would shrink its text to 8px (#910).
// Same sample figures and same i18n keys; nothing here is set smaller than 11px.

export function LandingPhoneMockup() {
  const locale = useLocale()
  const t = useTranslations('landing')
  const tDash = useTranslations('dashboard')

  const kpis = [
    { l: tDash('invested'), v: KPI_VALUES.invested },
    { l: tDash('currentValue'), v: KPI_VALUES.current },
    { l: tDash('totalAssets'), v: KPI_VALUES.assets },
    { l: tDash('liabilities'), v: KPI_VALUES.liabilities },
  ]

  return (
    <div className="lp-phone-mockup" style={{ display: 'none', width: '100%', maxWidth: 400, background: CANVAS, borderRadius: '18px 18px 0 0', padding: '18px 16px 16px', boxShadow: '0 -8px 48px rgba(0,0,0,0.4), 0 0 0 1px rgba(255,255,255,0.08)' }}>
      <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.07em', color: MUTED, fontWeight: 600 }}>{tDash('overview')} · {t('sampleFigures')}</div>
      <div style={{ fontSize: 19, fontWeight: 700, color: INK, letterSpacing: '-0.025em', margin: '2px 0 14px' }}>{tDash('greeting', { name: t('mockUserFirstName') })}</div>

      <div style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 14, padding: 14, marginBottom: 16 }}>
        <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: MUTED }}>{tDash('netWorth')}</div>
        <div style={{ fontSize: 28, fontWeight: 700, color: INK, letterSpacing: '-0.03em', lineHeight: 1.2, margin: '4px 0 6px', fontVariantNumeric: 'tabular-nums' }}>{fmtCompact(NET_WORTH, locale)}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>
          <span style={{ padding: '2px 8px', borderRadius: 999, fontWeight: 600, background: POS_TINT, color: POS }}>+{fmtShare(GAIN_PCT, locale === 'vi')}</span>
          <span style={{ color: POS, fontWeight: 500 }}>+{fmtCompact(GAIN, locale)}</span>
          <span style={{ color: MUTED }}>{tDash('overall')}</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 1, marginTop: 14, background: LINE }}>
          {kpis.map(k => (
            <div key={k.l} style={{ background: '#fff', padding: '8px 4px' }}>
              <div style={{ fontSize: 12, color: MUTED }}>{k.l}</div>
              <div style={{ fontSize: 14, fontWeight: 600, color: INK, fontVariantNumeric: 'tabular-nums' }}>{fmtCompact(k.v, locale)}</div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ fontSize: 14, fontWeight: 600, color: INK, marginBottom: 8 }}>{tDash('sectionGoals')}</div>
      <div style={{ display: 'grid', gap: 8 }}>
        {GOALS.map(g => (
          <div key={g.key} style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 12, padding: '10px 12px' }}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: INK }}>{t(g.key)}</span>
              <span style={{ fontSize: 13, fontWeight: 600, color: INK, fontVariantNumeric: 'tabular-nums' }}>{g.pct.toFixed(0)}%</span>
            </div>
            <div style={{ height: 5, background: LINE, borderRadius: 99, overflow: 'hidden', margin: '7px 0' }}>
              <div style={{ height: '100%', borderRadius: 99, background: NAVY, width: `${Math.min(100, g.pct)}%` }}/>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, color: MUTED, fontVariantNumeric: 'tabular-nums' }}>
              <span>{fmtCompact(g.value, locale)}</span>
              <span>{t('mockGoalTarget', { amount: fmtCompact(g.target, locale) })}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
