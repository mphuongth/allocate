'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronRight, HandCoins, Plus } from 'lucide-react'
import type { LoanGivenData } from '@/features/dashboard/contracts'
import { fmt } from '@/lib/formatters'
import LoanGivenFormDialog from './LoanGivenFormDialog'
import LoanGivenDetailDialog from './LoanGivenDetailDialog'
import { DEBT_STATUS_COLOR, DEBT_STATUS_KEY, fmtIsoDate } from './debtShared'

interface Props {
  loans: LoanGivenData[]
  /** Dialogs open as a centred modal on desktop, a bottom sheet on a phone. */
  desktop: boolean
  /** Refetch the overview after a write — balances are derived server-side. */
  onChanged: () => void
  /** One to open from elsewhere on the page (an alert); reported back as null when closed. */
  openId?: string | null
  onOpenChange?: (id: string | null) => void
}

/**
 * The dashboard's "Cho vay" section — money the user lent out: a row per loan,
 * a dialog for one loan's detail and money received, a dialog to add or edit.
 * The principal not yet back is the Net Worth card's "Lent out" line. Shares
 * the debts section's chrome and status colours (debtShared): same four states.
 */
export default function LoansGivenSection({ loans, desktop, onChanged, openId = null, onOpenChange }: Props) {
  const t = useTranslations('loansGiven')
  const [ownId, setOwnId] = useState<string | null>(null)
  const selectedId = openId ?? ownId
  const setSelectedId = (id: string | null) => { setOwnId(id); onOpenChange?.(id) }
  const [form, setForm] = useState<{ loan?: LoanGivenData } | null>(null)
  // Derived from props so the open detail shows the refreshed figures.
  const selected = loans.find((l) => l.loanId === selectedId) ?? null
  const total = loans.reduce((s, l) => s + l.principalOutstanding, 0)

  return (
    <section data-testid="loans-given-section">
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>{t('section')}</h2>
          {loans.length > 0 && (
            <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>
              {t('count', { count: loans.length })} · {t('totalOutstanding')}{' '}
              <span data-testid="loans-given-total" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(total)}</span>
            </p>
          )}
        </div>
        <button type="button" onClick={() => setForm({})} className="cn-btn ghost"
          style={{ fontSize: 12, padding: '4px 8px', gap: 4 }}>
          <Plus size={12} strokeWidth={2.4} />
          {t('add')}
        </button>
      </div>

      {loans.length === 0 ? (
        <p style={{
          margin: 0, padding: 16, fontSize: 13, color: 'var(--c-muted)', lineHeight: 1.5,
          background: 'var(--c-card)', border: '1px dashed var(--c-line)', borderRadius: 'var(--r-card)',
        }}>
          {t('empty')}
        </p>
      ) : (
        <div style={{ background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 'var(--r-card)', boxShadow: 'var(--shadow-card)', overflow: 'hidden' }}>
          {loans.map((l, i) => {
            const color = DEBT_STATUS_COLOR[l.status]
            return (
              <button key={l.loanId} type="button" onClick={() => setSelectedId(l.loanId)}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px',
                  border: 'none', borderBottom: i === loans.length - 1 ? 'none' : '1px solid var(--c-line)',
                  background: 'transparent', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', color: 'inherit',
                }}>
                <span style={{ width: 32, height: 32, borderRadius: 8, flexShrink: 0, background: 'var(--c-card-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--c-muted)' }}>
                  <HandCoins size={16} color="var(--c-accent-debt)" />
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {l.borrowerName}
                  </span>
                  {l.status !== 'paid_off' && (
                    <span style={{ display: 'block', fontSize: 11, color: l.status === 'overdue' ? color : 'var(--c-muted)', marginTop: 2 }}>
                      {l.status === 'overdue' && l.daysUntilDue !== null
                        ? t('overdueBy', { days: -l.daysUntilDue })
                        : t('dueOn', { date: fmtIsoDate(l.dueDate) })}
                    </span>
                  )}
                  <span style={{ display: 'block', height: 4, background: 'var(--c-track-soft)', borderRadius: 999, overflow: 'hidden', marginTop: 6 }}>
                    <span style={{ display: 'block', height: '100%', width: `${Math.min(l.progressPct, 100)}%`, background: color }} />
                  </span>
                </span>
                <span style={{ textAlign: 'right', flexShrink: 0 }}>
                  <span style={{ display: 'block', fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(l.remaining)}</span>
                  <span style={{ display: 'block', fontSize: 11, fontWeight: 500, color, marginTop: 2 }}>{t(DEBT_STATUS_KEY[l.status])}</span>
                </span>
                <ChevronRight size={16} style={{ flexShrink: 0, color: 'var(--c-muted)' }} />
              </button>
            )
          })}
        </div>
      )}

      {selected && !form && (
        <LoanGivenDetailDialog
          loan={selected}
          desktop={desktop}
          onClose={() => setSelectedId(null)}
          onEdit={() => setForm({ loan: selected })}
          onChanged={onChanged}
        />
      )}
      {form && <LoanGivenFormDialog loan={form.loan} desktop={desktop} onClose={() => setForm(null)} onSaved={onChanged} />}
    </section>
  )
}
