'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import FundSearch from './FundSearch'
import { useSupportedFunds, type SupportedFund } from './useSupportedFunds'

/**
 * Fills the "Add fund" form from the funds the price source supports (#843).
 * Nothing is shown when the list can't be loaded: the form below it works alone.
 */
export default function SupportedFundSelect({ code, onPick, className, style, labelStyle }: {
  code: string
  onPick: (fund: SupportedFund) => void
  className?: string
  style?: React.CSSProperties
  labelStyle?: React.CSSProperties
}) {
  const t = useTranslations('funds')
  const id = useId()
  const { funds, failed } = useSupportedFunds(true)
  if (!funds || failed) return null

  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <label htmlFor={id} style={labelStyle}>{t('pickSupported')}</label>
      <select
        id={id}
        value={funds.some((f) => f.code === code) ? code : ''}
        onChange={(e) => { const fund = funds.find((f) => f.code === e.target.value); if (fund) onPick(fund) }}
        className={className}
        style={style}
      >
        <option value="">{t('pickSupportedNone')}</option>
        {funds.map((f) => <option key={f.code} value={f.code}>{f.name ? `${f.code} — ${f.name}` : f.code}</option>)}
      </select>
      <FundSearch funds={funds} onPick={onPick} className={className} inputStyle={style} />
    </div>
  )
}
