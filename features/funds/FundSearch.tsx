'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { fmtNav } from '@/lib/formatters'
import type { SupportedFund } from './useSupportedFunds'

const SHOWN = 6

/** Letters without accents, so "trai phieu" finds "Trái phiếu". */
function plain(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
}

export function searchFunds(funds: SupportedFund[], query: string): SupportedFund[] {
  const words = plain(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  return funds.filter((f) => {
    const text = `${plain(f.code)} ${plain(f.code).replace(/[^a-z0-9]/g, '')} ${plain(f.name ?? '')}`
    return words.every((w) => text.includes(w))
  })
}

/**
 * Finds a fund by code or name in the one list the price source supports. Shared by
 * "Add fund" and by a purchase of a fund not added yet, so both know the same funds.
 */
export default function FundSearch({ funds, onPick, inputStyle, className }: {
  funds: SupportedFund[]
  onPick: (fund: SupportedFund) => void
  inputStyle?: React.CSSProperties
  className?: string
}) {
  const t = useTranslations('funds')
  const listId = useId()
  const [query, setQuery] = useState('')
  const found = searchFunds(funds, query)
  const pick = (fund: SupportedFund) => { setQuery(''); onPick(fund) }

  return (
    <div>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        // Enter takes the first match; it must not send the form around it.
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (found[0]) pick(found[0]) } }}
        aria-label={t('searchSupported')}
        aria-controls={listId}
        placeholder={t('searchSupported')}
        className={className}
        style={inputStyle}
      />
      <div id={listId} aria-live="polite">
        {query.trim() !== '' && found.length === 0 && (
          <p style={{ margin: '6px 0 0', fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>{t('searchSupportedNone')}</p>
        )}
        {found.length > 0 && (
          <div style={{ marginTop: 6, border: '1px solid var(--c-line)', borderRadius: 10, overflow: 'hidden' }}>
            {found.slice(0, SHOWN).map((f, i) => (
              <button
                key={f.code} type="button" onClick={() => pick(f)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 44, padding: '6px 12px', textAlign: 'left',
                  background: 'var(--c-card)', border: 'none', borderTop: i === 0 ? 'none' : '1px solid var(--c-line)',
                  cursor: 'pointer', fontFamily: 'inherit', color: 'var(--c-ink)',
                }}
              >
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 13, fontWeight: 600 }}>{f.code}</span>
                  {f.name && <span style={{ display: 'block', fontSize: 12, color: 'var(--c-muted)' }}>{f.name}</span>}
                </span>
                <span style={{ fontSize: 12, color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums' }}>{fmtNav(f.nav)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
