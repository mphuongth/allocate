'use client'

import { useId, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Search } from 'lucide-react'
import { plain } from '@/lib/plainText'
import { useFormField, type TxField } from './formFieldError'
import { inputStyle, labelStyle } from './tradeUi'

export interface AssetOption {
  key: string
  name: string
  /** The goal it belongs to; null hides the line. */
  goal: string | null
  /** What is held: units, or the principal of a deposit. */
  held?: string | null
  value?: string | null
  /** Heading it is listed under. */
  group?: string
  /** An action, not an asset: always listed, whatever is searched for. */
  always?: boolean
}

function Lines({ o }: { o: AssetOption }) {
  const second = [o.goal, o.held].filter(Boolean).join(' · ')
  return (
    <span style={{ display: 'grid', gap: 2, minWidth: 0, flex: 1, overflowWrap: 'anywhere' }}>
      <span style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.35, color: 'var(--c-ink)' }}>{o.name}</span>
      {second && <span style={{ fontSize: 12, lineHeight: 1.4, color: 'var(--c-muted)' }}>{second}</span>}
      {o.value && <span className="tabular" style={{ fontSize: 12, lineHeight: 1.4, color: 'var(--c-ink-2, var(--c-muted))' }}>{o.value}</span>}
    </span>
  )
}

/**
 * Choosing one asset out of many: a list to search, several lines to a row, so
 * the same fund held for two goals reads as two different things. Nothing is
 * chosen for the user. Lies in the form itself, so there is no second sheet over
 * the first and nothing for the footer to cover.
 */
export default function AssetPicker({ field, label, options, value, onChange, state, onOpen, testId = 'asset' }: {
  field: TxField
  label: string
  options: AssetOption[]
  value: string
  onChange: (key: string) => void
  /** Shown in place of the list: loading, a failed load, or nothing to choose. */
  state?: ReactNode
  /** The list is on screen: what it shows can be loaded. */
  onOpen?: () => void
  testId?: string
}) {
  const t = useTranslations('addTx')
  const f = useFormField(field)
  const listId = useId()
  const [changing, setChanging] = useState(false)
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const chosen = options.find((o) => o.key === value)
  const open = changing || !chosen

  const words = plain(query).split(/\s+/).filter(Boolean)
  const shown = options.filter((o) => o.always || words.every((w) => plain(`${o.name} ${o.goal ?? ''}`).includes(w)))
  const active = Math.min(at, shown.length - 1)
  const pick = (key: string) => { onChange(key); setChanging(false); setQuery(''); setAt(0) }

  if (!open && chosen) {
    return (
      <div>
        <div id={`${f.id}-label`} style={labelStyle}>{label}</div>
        <div data-testid={`${testId}-picked`} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', background: 'var(--c-card-2)', border: `1px solid ${f.invalid ? 'var(--c-neg)' : 'var(--c-line)'}`, borderRadius: 10 }}>
          <Lines o={chosen} />
          <button {...f.input} type="button" data-testid={`${testId}-change`} onClick={() => { setChanging(true); onOpen?.() }}
            style={{ flexShrink: 0, minHeight: 40, padding: '0 12px', borderRadius: 8, border: '1px solid var(--c-line)', background: 'var(--c-card)', color: 'var(--c-navy)', fontSize: 13, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>{t('pickChange')}</button>
        </div>
        {f.error}
      </div>
    )
  }

  return (
    <div>
      <label htmlFor={f.id} style={labelStyle}>{label}</label>
      {state ?? (
        <div data-field style={{ border: `1px solid ${f.invalid ? 'var(--c-neg)' : 'var(--c-field-line)'}`, borderRadius: 10, overflow: 'hidden' }}>
          <div style={{ position: 'relative' }}>
            <Search size={15} aria-hidden style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--c-muted)' }} />
            <input
              {...f.input} type="search" role="combobox" aria-expanded aria-controls={listId} aria-autocomplete="list"
              aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}
              data-testid={`${testId}-search`} value={query} placeholder={t('pickSearch')} autoComplete="off"
              onChange={(e) => { setQuery(e.target.value); setAt(0) }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  const next = Math.max(0, Math.min(shown.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)))
                  setAt(next)
                  document.getElementById(`${listId}-${next}`)?.scrollIntoView?.({ block: 'nearest' })
                } else if (e.key === 'Enter') {
                  e.preventDefault()
                  if (shown[active]) pick(shown[active].key)
                }
              }}
              style={{ ...inputStyle, border: 'none', borderRadius: 0, paddingLeft: 34 }}
            />
          </div>
          <div id={listId} role="listbox" aria-label={label} data-testid={`${testId}-list`} style={{ maxHeight: 268, overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain', borderTop: '1px solid var(--c-line)' }}>
            {shown.filter((o) => !o.always).length === 0 && <p style={{ margin: 0, padding: '12px', fontSize: 13, color: 'var(--c-muted)' }}>{t('pickNone')}</p>}
            {shown.map((o, i) => (
              <div key={o.key} role="presentation">
                {o.group && o.group !== shown[i - 1]?.group && <div role="presentation" style={{ padding: '8px 12px 4px', fontSize: 11, fontWeight: 600, color: 'var(--c-muted)', background: 'var(--c-card-2)' }}>{o.group}</div>}
                <div
                  id={`${listId}-${i}`} role="option" aria-selected={o.key === value} data-testid={`${testId}-option`}
                  // The search field keeps the focus, and with it the keyboard.
                  onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o.key)}
                  style={{ display: 'flex', alignItems: 'center', minHeight: 48, boxSizing: 'border-box', padding: '8px 12px', cursor: 'pointer', borderTop: i === 0 ? 'none' : '1px solid var(--c-line)', background: i === active && query ? 'var(--c-navy-tint)' : 'var(--c-card)' }}
                >
                  <Lines o={o} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {f.error}
    </div>
  )
}
