'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronRight, CreditCard, Plus } from 'lucide-react'
import type { DebtData } from '@/features/dashboard/contracts'
import { fmt } from '@/lib/formatters'
import DebtFormDialog from './DebtFormDialog'
import DebtDetailDialog from './DebtDetailDialog'
import { DEBT_STATUS_COLOR, DEBT_STATUS_KEY, fmtIsoDate } from './debtShared'

interface Props {
  debts: DebtData[]
  /** Dialogs open as a centred modal on desktop, a bottom sheet on a phone. */
  desktop: boolean
  /** Refetch the overview after a write — balances are derived server-side. */
  onChanged: () => void
  /** One to open from elsewhere on the page (an alert); reported back as null when closed. */
  openId?: string | null
  onOpenChange?: (id: string | null) => void
}

/**
 * The dashboard's debts section — loans and installment purchases: a list card
 * per debt, a dialog for one debt's detail and payments, a dialog to add or
 * edit. The list is the same everywhere; the dialogs wear the viewport's chrome. What is still owed here is the Net Worth
 * card's "Liabilities" line.
 */
export default function DebtsSection({ debts, desktop, onChanged, openId = null, onOpenChange }: Props) {
  const t = useTranslations('debts')
  const [ownId, setOwnId] = useState<string | null>(null)
  const selectedId = openId ?? ownId
  const setSelectedId = (id: string | null) => { setOwnId(id); onOpenChange?.(id) }
  const [form, setForm] = useState<{ debt?: DebtData } | null>(null)
  // Derived from props so the open detail shows the refreshed balance.
  const selected = debts.find((d) => d.debtId === selectedId) ?? null
  const total = debts.reduce((s, d) => s + d.outstanding, 0)

  return (
    <section data-testid="debts-section">
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>{t('section')}</h2>
          {debts.length > 0 && (
            <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>
              {t('count', { count: debts.length })} · {t('totalOutstanding')}{' '}
              <span data-testid="debts-total" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(total)}</span>
            </p>
          )}
        </div>
        <button type="button" onClick={() => setForm({})} className="cn-btn ghost"
          style={{ fontSize: 12, padding: '4px 8px', gap: 4 }}>
          <Plus size={12} strokeWidth={2.4} />
          {t('add')}
        </button>
      </div>

      {debts.length === 0 ? (
        <p style={{
          margin: 0, padding: 16, fontSize: 13, color: 'var(--c-muted)', lineHeight: 1.5,
          background: 'var(--c-card)', border: '1px dashed var(--c-line)', borderRadius: 'var(--r-card)',
        }}>
          {t('empty')}
        </p>
      ) : (
        <div style={{ background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 'var(--r-card)', boxShadow: 'var(--shadow-card)', overflow: 'hidden' }}>
          {debts.map((d, i) => {
            const color = DEBT_STATUS_COLOR[d.status]
            return (
              <button key={d.debtId} type="button" onClick={() => setSelectedId(d.debtId)}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px',
                  border: 'none', borderBottom: i === debts.length - 1 ? 'none' : '1px solid var(--c-line)',
                  background: 'transparent', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', color: 'inherit',
                }}>
                <span style={{ width: 32, height: 32, borderRadius: 8, flexShrink: 0, background: 'var(--c-card-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--c-muted)' }}>
                  <CreditCard size={16} color="var(--c-accent-debt)" />
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {d.debtName}
                    {d.lender && <span style={{ fontSize: 11, color: 'var(--c-muted)' }}> · {d.lender}</span>}
                  </span>
                  <span style={{ display: 'block', fontSize: 11, color: 'var(--c-muted)', marginTop: 2 }}>
                    <span>{t('period', { paid: d.paidCount, total: d.termMonths })}</span>
                    {d.nextDueDate && <span> · {t('nextDue', { date: fmtIsoDate(d.nextDueDate) })}</span>}
                  </span>
                  <span style={{ display: 'block', height: 4, background: 'var(--c-track-soft)', borderRadius: 999, overflow: 'hidden', marginTop: 6 }}>
                    <span style={{ display: 'block', height: '100%', width: `${Math.min(d.progressPct, 100)}%`, background: color }} />
                  </span>
                </span>
                <span style={{ textAlign: 'right', flexShrink: 0 }}>
                  <span style={{ display: 'block', fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(d.outstanding)}</span>
                  <span style={{ display: 'block', fontSize: 11, fontWeight: 500, color, marginTop: 2 }}>{t(DEBT_STATUS_KEY[d.status])}</span>
                </span>
                <ChevronRight size={16} style={{ flexShrink: 0, color: 'var(--c-muted)' }} />
              </button>
            )
          })}
        </div>
      )}

      {selected && !form && (
        <DebtDetailDialog
          debt={selected}
          desktop={desktop}
          onClose={() => setSelectedId(null)}
          onEdit={() => setForm({ debt: selected })}
          onChanged={onChanged}
        />
      )}
      {form && <DebtFormDialog debt={form.debt} desktop={desktop} onClose={() => setForm(null)} onSaved={onChanged} />}
    </section>
  )
}
