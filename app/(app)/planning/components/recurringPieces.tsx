'use client'

// What the two recurring forms (a saving, a fund's DCA) share: the first and last
// month, and the sentence for a new amount's months.
import DateInput from '@/components/ui/DateInput'
import { inputStyle, labelStyle } from './planningManagerShell'

/** "2026-12" → "12/2026". */
export const ymText = (ym: string) => ym.split('-').reverse().join('/')

/** The months an item runs in. With no last month it goes on until it is ended. */
export function PeriodFields({ idPrefix, isVI, from, to, onChange, viewedMonth, fromNote }: {
  idPrefix: string
  isVI: boolean
  from: string
  to: string
  onChange: (range: { from: string; to: string }) => void
  /** The month the page shows: where a last month starts out. */
  viewedMonth: string
  /** Shown instead of the first month's field when that can no longer be changed. */
  fromNote?: string
}) {
  const month = (which: 'from' | 'to', label: string, value: string) => (
    <div>
      <label htmlFor={`${idPrefix}-${which}`} style={labelStyle}>{label}</label>
      <DateInput
        id={`${idPrefix}-${which}`} data-testid={`${idPrefix}-${which}`} type="month" value={value}
        min={which === 'to' ? from || undefined : undefined}
        onChange={(e) => onChange({ from, to, [which]: e.target.value })}
        style={{ ...inputStyle, fontVariantNumeric: 'tabular-nums', minWidth: 0 }}
      />
    </div>
  )
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {fromNote ? <p style={{ margin: 0, fontSize: 13, color: 'var(--c-muted)' }}>{fromNote}</p> : month('from', isVI ? 'Tháng bắt đầu' : 'First month', from)}
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 40, fontSize: 14, color: 'var(--c-ink)', cursor: 'pointer' }}>
        <input
          type="checkbox" data-testid={`${idPrefix}-no-end`} checked={!to}
          onChange={(e) => onChange({ from, to: e.target.checked ? '' : from > viewedMonth ? from : viewedMonth })}
        />
        {isVI ? 'Không có tháng kết thúc' : 'No last month'}
      </label>
      {to && month('to', isVI ? 'Tháng cuối cùng' : 'Last month', to)}
    </div>
  )
}
