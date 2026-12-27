'use client'

import { useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'

/** Where the goals would be, for an account that has none: not yet, or `done` with every one. */
export default function FirstGoalCard({ onCreate, done = false, style }: { onCreate: () => void; done?: boolean; style?: React.CSSProperties }) {
  const t = useTranslations('dashboard')
  const key = done ? 'nextGoal' : 'firstGoal'
  return (
    <section data-testid="first-goal" style={style}>
      <h2 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>{t('sectionGoals')}</h2>
      <div className="cn-card" style={{ padding: 16, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <div style={{ flex: '1 1 200px', minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{t(`${key}Title`)}</div>
          <div style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 2, lineHeight: 1.5 }}>{t(`${key}Desc`)}</div>
        </div>
        <button type="button" onClick={onCreate} className="cn-btn primary" style={{ gap: 6 }}>
          <Plus size={14} strokeWidth={2.4} />
          {t(`${key}Btn`)}
        </button>
      </div>
    </section>
  )
}
