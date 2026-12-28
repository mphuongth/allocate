'use client'

import { useLocale, useTranslations } from 'next-intl'
import { FORM_TYPES, TYPE_META } from '@/features/funds/fundListModel'
import { samplePrices } from '@/lib/priceSource'
import FundSearch from '@/features/funds/FundSearch'
import { useSupportedFunds } from '@/features/funds/useSupportedFunds'
import { useFormField } from './formFieldError'

/** A fund to be created together with its first purchase. */
export interface NewFund {
  code: string
  type: string
  /** Today's price when the source lists the fund; null for one typed in. */
  listedNav: number | null
  /** Its full name when the source states one. */
  name?: string
}
export const EMPTY_NEW_FUND: NewFund = { code: '', type: '', listedNav: null }

const OTHER = 'other'

/** Name a fund the library does not have yet, without leaving the purchase (#843). */
export default function NewFundFields({ value, onChange, typing, setTyping, inputStyle, labelStyle }: {
  value: NewFund
  onChange: (fund: NewFund) => void
  /** The user chose to type a code rather than pick one. */
  typing: boolean
  setTyping: (typing: boolean) => void
  inputStyle: React.CSSProperties
  labelStyle: React.CSSProperties
}) {
  const t = useTranslations('addTx')
  const tc = useTranslations('common')
  const isVI = useLocale() === 'vi'
  const codeField = useFormField('fundCode')
  const typeField = useFormField('fundType')
  const { funds, failed } = useSupportedFunds(true)
  const byHand = failed || typing

  return (
    <div data-testid="new-fund" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: 10 }}>
      <div>
        <label htmlFor={codeField.id} style={labelStyle}>{t('newFundCode')}</label>
        {byHand ? (
          <input
            {...codeField.input}
            value={value.code}
            onChange={(e) => onChange({ ...value, code: e.target.value.toUpperCase(), listedNav: null, name: undefined })}
            maxLength={50}
            placeholder="DCDS"
            style={inputStyle}
          />
        ) : (
          <select
            {...codeField.input}
            value={value.code}
            onChange={(e) => {
              if (e.target.value === OTHER) { setTyping(true); onChange({ ...value, code: '', listedNav: null, name: undefined }); return }
              const fund = funds?.find((f) => f.code === e.target.value)
              onChange({ ...value, code: e.target.value, listedNav: fund?.nav ?? null, name: fund?.name, type: fund?.type ?? '' })
            }}
            style={inputStyle}
          >
            <option value="">{funds ? t('fundNone') : tc('loading')}</option>
            {funds?.map((f) => <option key={f.code} value={f.code}>{f.name ? `${f.code} — ${f.name}` : f.code}</option>)}
            <option value={OTHER}>{t('newFundOther')}</option>
          </select>
        )}
        {codeField.error}
      </div>
      <div>
        <label htmlFor={typeField.id} style={labelStyle}>{t('newFundType')}</label>
        <select {...typeField.input} value={value.type} onChange={(e) => onChange({ ...value, type: e.target.value })} style={inputStyle}>
          <option value="">{t('newFundTypeNone')}</option>
          {FORM_TYPES.map((v) => <option key={v} value={v}>{isVI ? TYPE_META[v].labelVi : TYPE_META[v].label}</option>)}
        </select>
        {typeField.error}
      </div>
      {!byHand && funds && (
        <div style={{ gridColumn: '1 / -1' }}>
          <FundSearch funds={funds} inputStyle={inputStyle} onPick={(f) => onChange({ ...value, code: f.code, listedNav: f.nav, name: f.name, type: f.type ?? '' })} />
        </div>
      )}
      <div style={{ gridColumn: '1 / -1', fontSize: 11, lineHeight: 1.5, color: 'var(--c-muted)' }}>
        {byHand && failed && <>{t('newFundListFailed')} </>}
        {t(byHand ? 'newFundByHandHint' : samplePrices() ? 'newFundHintSample' : 'newFundHint')}
        {byHand && !failed && (
          <button type="button" onClick={() => { setTyping(false); onChange({ ...value, code: '', listedNav: null }) }} className="cn-btn ghost" style={{ padding: '4px 6px', fontSize: 11, color: 'var(--c-navy)' }}>{t('newFundPick')}</button>
        )}
      </div>
    </div>
  )
}
