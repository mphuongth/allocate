'use client'

import { useTranslations } from 'next-intl'
import { Building2, Coins, TrendingUp } from 'lucide-react'

const KINDS = [['bank', Building2], ['fund', TrendingUp], ['gold', Coins]] as const
export type AssetKind = (typeof KINDS)[number][0]

/** What it is comes first: a form already set to one kind reads as advice to buy it. */
export default function AssetKindPicker({ label, onPick }: { label: string; onPick: (kind: AssetKind) => void }) {
  const t = useTranslations('dashboard')
  return (
    <div role="group" aria-label={label} style={{ flex: '1 1 100%', display: 'grid', gap: 8 }}>
      <div style={{ fontSize: 12, color: 'var(--c-muted)' }}>{label}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
        {KINDS.map(([kind, Icon]) => (
          <button key={kind} type="button" data-testid={`first-investment-${kind}`} onClick={() => onPick(kind)} className="cn-btn" style={{ minHeight: 44, gap: 8, justifyContent: 'center' }}>
            <Icon size={15} style={{ flexShrink: 0 }} /> {t(`firstInvestment_${kind}`)}
          </button>
        ))}
      </div>
    </div>
  )
}
