'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'
import AssetKindPicker, { type AssetKind } from './AssetKindPicker'

/** The next step for an account that has a goal but nothing in it yet (#900). */
export default function FirstInvestmentCard({ onAdd, style }: { onAdd: (assetType: AssetKind) => void; style?: React.CSSProperties }) {
  const t = useTranslations('dashboard')
  const [picking, setPicking] = useState(false)
  return (
    <section data-testid="first-investment" className="cn-card" style={{ padding: 16, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, ...style }}>
      <div style={{ flex: '1 1 200px', minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{t('firstInvestmentTitle')}</div>
        <div style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 2, lineHeight: 1.5 }}>{t('firstInvestmentDesc')}</div>
      </div>
      {picking ? (
        <AssetKindPicker label={t('firstInvestmentPick')} onPick={onAdd} />
      ) : (
        <button type="button" onClick={() => setPicking(true)} className="cn-btn primary" style={{ gap: 6, minHeight: 44 }}>
          <Plus size={14} strokeWidth={2.4} />
          {t('firstInvestmentBtn')}
        </button>
      )}
    </section>
  )
}
