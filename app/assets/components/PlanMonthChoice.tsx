import { useId } from 'react'
import { useTranslations } from 'next-intl'
import { displayYm } from '@/lib/planPeriod'

// Asked only when the day typed is not in the plan's month. The day decides until
// the user says otherwise, so no money is filed under another month unseen.
export default function PlanMonthChoice({ dateYm, planYm, keepsPlanYm, onChange, labelStyle }: {
  dateYm: string
  planYm: string
  keepsPlanYm: boolean
  onChange: (keepsPlanYm: boolean) => void
  labelStyle: React.CSSProperties
}) {
  const t = useTranslations('addTx')
  const name = useId()
  const options = [
    { keeps: false, ym: dateYm, hint: t('periodByDate') },
    { keeps: true, ym: planYm, hint: t('periodByPlan') },
  ]
  return (
    <fieldset data-testid="plan-month-choice" style={{ margin: 0, padding: 0, border: 'none', minWidth: 0 }}>
      <legend style={{ ...labelStyle, padding: 0 }}>{t('periodTitle')}</legend>
      <div style={{ display: 'grid', gap: 6 }}>
        {options.map(({ keeps, ym, hint }) => {
          const on = keeps === keepsPlanYm
          return (
            <label key={String(keeps)} style={{
              display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, padding: '8px 12px', cursor: 'pointer',
              background: 'var(--c-card-2)', borderRadius: 10, border: `1.5px solid ${on ? 'var(--c-navy)' : 'transparent'}`,
            }}>
              <input type="radio" name={name} checked={on} onChange={() => onChange(keeps)} style={{ margin: 0 }} />
              <span style={{ fontSize: 13, lineHeight: 1.4 }}>
                <strong style={{ fontWeight: 600 }}>{t('periodMonth', { month: displayYm(ym) })}</strong>
                <span style={{ color: 'var(--c-muted)' }}> · {hint}</span>
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
