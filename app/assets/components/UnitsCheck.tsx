'use client'

import { useTranslations } from 'next-intl'
import { fundUnitRule, isFinerThanRule, type FundKind } from '@/lib/fundUnits'

/**
 * Marks units recorded finer than their fund trades in. It asks the user to look
 * at the confirmation; the figure itself is left as it was entered or imported.
 */
export default function UnitsCheck({ units, fund, brief }: {
  units: number | null | undefined
  fund: FundKind
  /** Only the mark, where the sentence is already on the screen. */
  brief?: boolean
}) {
  const t = useTranslations('fundUnits')
  const rule = fundUnitRule(fund)
  if (units == null || !isFinerThanRule(units, rule)) return null
  const why = t(rule.decimals ? 'checkWhy' : 'checkWhyWhole', { count: rule.decimals })
  return (
    <span data-testid="units-check" title={brief ? why : undefined} style={{ display: brief ? 'inline' : 'block', fontSize: 11.5, lineHeight: 1.45, fontWeight: 400, whiteSpace: 'normal', color: 'var(--c-warn)' }}>
      <span style={{ fontWeight: 600 }}>{t('check')}</span>{!brief && ` · ${why}`}
    </span>
  )
}
