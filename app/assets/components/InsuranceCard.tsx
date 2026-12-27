'use client'

import { Shield, ChevronRight } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { fmtCompact } from '@/lib/formatters'
import { STATUS_COLOR, BAR_COLOR, insurancePaidLabel, insurancePaidState, formatInsuranceDueDate, insuranceDueColor, insuranceDueToday, insuranceShort, relationshipLabel } from './insuranceShared'

interface Props {
  insuranceName: string
  coverageType: string | null
  annualPremium: number
  amountSaved: number
  savingsProgressPercentage: number
  status: 'on_track' | 'upcoming' | 'overdue' | 'completed' | 'ready'
  lastPaymentDate?: string | null
  /** The period the last payment settled, by its due date. */
  paidPeriod?: string | null
  /** Next due date (YYYY-MM-DD) the status is judged against. */
  dueDate?: string | null
  /** Stored payment date — the fallback for a cached payload without dueDate. */
  nextPaymentDate?: string | null
  isLast?: boolean
  onClick?: () => void
}

export default function InsuranceCard({
  insuranceName, coverageType, annualPremium, amountSaved,
  savingsProgressPercentage, status, lastPaymentDate, paidPeriod, dueDate, nextPaymentDate, isLast, onClick,
}: Props) {
  const t = useTranslations('dashboard')
  const locale = useLocale()
  const isVi = locale === 'vi'

  const { showsPaid, effectiveStatus } = insurancePaidState({ status, lastPaymentDate, paidPeriod })
  const dotColor = STATUS_COLOR[effectiveStatus] ?? 'var(--c-muted)'
  const bar = BAR_COLOR[effectiveStatus] ?? 'var(--c-warn)'
  const progress = Math.min(savingsProgressPercentage, 100)
  const due = dueDate ?? nextPaymentDate ?? null

  const statusLabel: Record<string, string> = {
    on_track:  t('statusNotDue'),
    upcoming:  t('statusDue'),
    overdue:   t('statusOverdue'),
    completed: t('statusCompleted'),
    ready:     t('statusReady'),
  }
  const label = showsPaid ? insurancePaidLabel(paidPeriod ?? null, isVi)
    : insuranceDueToday(status, due) ? t('statusDueToday') : (statusLabel[status] ?? status)
  const short = insuranceShort(annualPremium, amountSaved)

  return (
    <div
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick() } } : undefined}
      style={{
        padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 12,
        borderBottom: isLast ? 'none' : '1px solid var(--c-line)',
        cursor: onClick ? 'pointer' : undefined,
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <div style={{
        width: 32, height: 32, borderRadius: 8, flexShrink: 0,
        background: 'var(--c-card-2)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: 'var(--c-accent-insurance)',
      }}>
        <Shield size={16} />
      </div>

      {/* The two amounts share the row under the bar with the due date, and drop
          to a line of their own on a narrow phone, so they never squeeze the name. */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ minWidth: 0 }}>
            <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--c-ink)' }}>{insuranceName}</span>
            {coverageType && <span style={{ fontSize: 11, color: 'var(--c-muted)' }}> · {relationshipLabel(coverageType, isVi)}</span>}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            <span style={{ width: 6, height: 6, borderRadius: 3, background: dotColor, display: 'inline-block' }} />
            <span style={{ fontSize: 11, fontWeight: 500, color: dotColor, letterSpacing: '0.02em' }}>
              {label}
            </span>
          </div>
        </div>
        <div style={{ marginTop: 4 }}>
          <div style={{ width: '100%', height: 4, background: 'var(--c-track-soft)', borderRadius: 999, overflow: 'hidden' }}>
            <div style={{ height: '100%', borderRadius: 999, width: `${progress}%`, background: bar, transition: 'width 400ms ease' }} />
          </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 8, marginTop: 4, fontSize: 11, fontVariantNumeric: 'tabular-nums' }}>
          {due && (
            <span data-testid="insurance-due-date" style={{ color: insuranceDueColor(effectiveStatus) }}>
              {t('insuranceDueOn', { date: formatInsuranceDueDate(due) })}
            </span>
          )}
          <span style={{ color: 'var(--c-muted)', whiteSpace: 'nowrap' }}>
            {t('insuranceSetAside', { saved: fmtCompact(amountSaved, locale), premium: fmtCompact(annualPremium, locale) })}
          </span>
          {short > 0 && <span data-testid="insurance-short" style={{ flexBasis: '100%', color: 'var(--c-muted)' }}>{t('insuranceShort', { amount: fmtCompact(short, locale) })}</span>}
        </div>
      </div>

      {onClick && (
        <ChevronRight size={16} style={{ flexShrink: 0, color: 'var(--c-muted)' }} />
      )}
    </div>
  )
}
