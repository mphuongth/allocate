'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Search } from 'lucide-react'
import { plain } from '@/lib/plainText'
import { useFormField } from './formFieldError'
import { inputStyle, labelStyle } from './tradeUi'

/**
 * The bank of a deposit. The phone's own list is long to scroll, so beside it is a
 * search by name or short code, listing what matches to tap.
 */
export default function BankSelect({ banks, value, onChange, testId = 'bank-select' }: {
  banks: { code: string; name: string }[]
  value: string
  onChange: (code: string) => void
  testId?: string
}) {
  const t = useTranslations('addTx')
  const field = useFormField('bank')
  const [query, setQuery] = useState<string | null>(null)
  const wanted = plain(query ?? '').trim()
  const found = wanted ? banks.filter((b) => plain(`${b.name} ${b.code}`).includes(wanted)).slice(0, 6) : []
  const pick = (code: string) => { onChange(code); setQuery(null) }
  return (
    <div>
      <label htmlFor={field.id} style={labelStyle}>{t('bank')}</label>
      <div style={{ display: 'flex', gap: 8 }}>
        <select {...field.input} data-testid={testId} value={value} onChange={(e) => pick(e.target.value)} style={{ ...inputStyle, flex: 1, minWidth: 0 }}>
          <option value="">{t('bankNone')}</option>
          {banks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
        </select>
        <button type="button" className="cn-btn" aria-label={t('bankSearch')} aria-expanded={query !== null} onClick={() => setQuery(query === null ? '' : null)}
          style={{ width: 44, minHeight: 44, padding: 0, justifyContent: 'center', flexShrink: 0 }}>
          <Search size={16} />
        </button>
      </div>
      {query !== null && (
        <div style={{ marginTop: 8 }}>
          <input type="search" autoFocus autoComplete="off" aria-label={t('bankSearch')} placeholder={t('bankSearchHint')} value={query} onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (found[0]) pick(found[0].code) } }} style={inputStyle} />
          {wanted !== '' && (
            <div role="group" aria-label={t('bankSearch')} style={{ display: 'grid', marginTop: 6, border: '1px solid var(--c-line)', borderRadius: 10, overflow: 'hidden' }}>
              {found.length === 0 && <p style={{ margin: 0, padding: 12, fontSize: 13, color: 'var(--c-muted)' }}>{t('bankSearchNone')}</p>}
              {found.map((b, i) => (
                <button key={b.code} type="button" onClick={() => pick(b.code)}
                  style={{ minHeight: 44, padding: '8px 12px', border: 'none', borderTop: i ? '1px solid var(--c-line)' : 'none', background: 'var(--c-card)', color: 'var(--c-ink)', textAlign: 'left', fontSize: 14, fontFamily: 'inherit', cursor: 'pointer' }}>
                  {b.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {field.error}
    </div>
  )
}
