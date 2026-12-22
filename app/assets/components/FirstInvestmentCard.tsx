'use client'

import { useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'

/** The next step for an account that has a goal but nothing in it yet (#900). */
export default function FirstInvestmentCard({ onAdd, style }: { onAdd: () => void; style?: React.CSSProperties }) {
  const t = useTranslations('dashboard')
  return (
    <section data-testid="first-investment" className="cn-card" style={{ padding: 16, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, ...style }}>
      <div style={{ flex: '1 1 200px', minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{t('firstInvestmentTitle')}</div>
        <div style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 2, lineHeight: 1.5 }}>{t('firstInvestmentDesc')}</div>
      </div>
      <button type="button" onClick={onAdd} className="cn-btn primary" style={{ gap: 6 }}>
        <Plus size={14} strokeWidth={2.4} />
        {t('firstInvestmentBtn')}
      </button>
    </section>
  )
}
