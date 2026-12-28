'use client'

import { useState, type Ref } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowLeftRight, Plus } from 'lucide-react'
import type { Profit } from '@/lib/profit'
import { fmt } from '@/lib/formatters'
import AssetKindPicker, { type AssetKind } from './AssetKindPicker'

/** Nothing is held any more, but what was put in, taken out and made is still known. */
export default function SoldEverythingCard({ ref, profit, onAdd, onHistory, style }: {
  /** To bring it into view when the last asset has just gone. */
  ref?: Ref<HTMLElement>
  profit: Profit
  onAdd: (assetType: AssetKind) => void
  onHistory: () => void
  style?: React.CSSProperties
}) {
  const t = useTranslations('dashboard')
  const [picking, setPicking] = useState(false)
  return (
    <section ref={ref} tabIndex={-1} data-testid="sold-everything" aria-label={t('soldAllTitle')} className="cn-card" style={{ padding: 16, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12, outline: 'none', ...style }}>
      <div>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{t('soldAllTitle')}</div>
        <div style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 2, lineHeight: 1.5 }}>{t('soldAllDesc')}</div>
      </div>
      <dl style={{ margin: 0, display: 'grid', gap: 6, fontSize: 13 }}>
        {([['soldAllContributed', profit.contributed], ['soldAllWithdrawn', profit.withdrawn]] as const).map(([key, value]) => (
          <div key={key} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0 12px' }}>
            <dt style={{ color: 'var(--c-muted)' }}>{t(key)}</dt>
            <dd style={{ margin: '0 0 0 auto', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(value)}</dd>
          </div>
        ))}
      </dl>
      {picking && <AssetKindPicker label={t('emptyPickAsset')} onPick={onAdd} />}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {!picking && (
          <button type="button" onClick={() => setPicking(true)} className="cn-btn primary" style={{ flex: '1 1 160px', justifyContent: 'center', gap: 6, minHeight: 44 }}>
            <Plus size={14} strokeWidth={2.4} /> {t('soldAllAdd')}
          </button>
        )}
        <button type="button" onClick={onHistory} aria-haspopup="dialog" className="cn-btn" style={{ flex: '1 1 160px', justifyContent: 'center', gap: 6, minHeight: 44 }}>
          <ArrowLeftRight size={14} /> {t('soldAllHistory')}
        </button>
      </div>
    </section>
  )
}
