'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Building2, Coins, Plus, TrendingUp } from 'lucide-react'

const KINDS = [['bank', Building2], ['fund', TrendingUp], ['gold', Coins]] as const

/** The next step for an account that has a goal but nothing in it yet (#900). */
export default function FirstInvestmentCard({ onAdd, style }: { onAdd: (assetType: 'fund' | 'bank' | 'gold') => void; style?: React.CSSProperties }) {
  const t = useTranslations('dashboard')
  // What it is comes first: a form already set to one kind reads as advice to buy it.
  const [picking, setPicking] = useState(false)
  return (
    <section data-testid="first-investment" className="cn-card" style={{ padding: 16, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, ...style }}>
      <div style={{ flex: '1 1 200px', minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{t('firstInvestmentTitle')}</div>
        <div style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 2, lineHeight: 1.5 }}>{t('firstInvestmentDesc')}</div>
      </div>
      {picking ? (
        <div role="group" aria-label={t('firstInvestmentPick')} style={{ flex: '1 1 100%', display: 'grid', gap: 8 }}>
          <div style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('firstInvestmentPick')}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
            {KINDS.map(([kind, Icon]) => (
              <button key={kind} type="button" data-testid={`first-investment-${kind}`} onClick={() => onAdd(kind)} className="cn-btn" style={{ minHeight: 44, gap: 8, justifyContent: 'center' }}>
                <Icon size={15} style={{ flexShrink: 0 }} /> {t(`firstInvestment_${kind}`)}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setPicking(true)} className="cn-btn primary" style={{ gap: 6, minHeight: 44 }}>
          <Plus size={14} strokeWidth={2.4} />
          {t('firstInvestmentBtn')}
        </button>
      )}
    </section>
  )
}
