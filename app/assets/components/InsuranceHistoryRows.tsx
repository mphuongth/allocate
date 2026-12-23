'use client'

import type { ReactNode } from 'react'
import { Check, Clock } from 'lucide-react'
import { fmt } from '@/lib/formatters'
import type { InsurancePendingMonth } from '@/lib/finance'
import PendingButton from '@/components/ui/PendingButton'

export interface HistoryEntry {
  id: string
  amount: number
  date: string          // YYYY-MM-DD
}

function Row({ testId, recorded, title, note, amount, children }: {
  testId?: string
  recorded: boolean
  title: string
  note: string
  amount: number
  children?: ReactNode
}) {
  return (
    <div data-testid={testId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 16px', borderBottom: '1px solid var(--c-line)' }}>
      <div style={{
        width: 28, height: 28, borderRadius: 7,
        background: recorded ? 'var(--c-pos-tint)' : 'var(--c-card-2)',
        color: recorded ? 'var(--c-pos)' : 'var(--c-muted)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
      }}>
        {recorded ? <Check size={12} strokeWidth={2.5} /> : <Clock size={12} strokeWidth={2.5} />}
      </div>
      {/* In a narrow column the amount drops below the label; the label never breaks. */}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 10, rowGap: 2 }}>
        <div style={{ whiteSpace: 'nowrap' }}>
          <div style={{ fontSize: 12, fontWeight: 500 }}>{title}</div>
          <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 1 }}>{note}</div>
        </div>
        <span style={{ fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', color: recorded ? 'var(--c-ink)' : 'var(--c-muted)', fontVariantNumeric: 'tabular-nums' }}>
          {fmt(amount)}
        </span>
      </div>
      {children}
    </div>
  )
}

/** Money the user recorded. `children` is the row's own action, if it has one. */
export function RecordedRow({ entry, isVi, children }: { entry: HistoryEntry; isVi: boolean; children?: ReactNode }) {
  // Parse the plain date as a local date so it never shifts across timezones.
  const [yy, mm, dd] = entry.date.split('-').map(Number)
  const title = new Date(yy, (mm ?? 1) - 1, dd ?? 1)
    .toLocaleDateString(isVi ? 'vi-VN' : 'en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
  return <Row recorded title={title} note={isVi ? 'Đã ghi nhận' : 'Logged payment'} amount={entry.amount}>{children}</Row>
}

/** Months the plan set money aside for, each recorded only when confirmed. */
export function PendingMonthRows({ months, isVi, confirming, onConfirm }: {
  months: InsurancePendingMonth[]
  isVi: boolean
  /** The months being recorded right now, by `month`. */
  confirming: string[]
  onConfirm: (months: InsurancePendingMonth[]) => void
}) {
  const busy = confirming.length > 0
  return (
    <>
      {months.length > 1 && (
        <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--c-line)' }}>
          <PendingButton
            pending={busy && months.every((m) => confirming.includes(m.month))}
            loaderVariant="muted"
            pendingLabel={isVi ? 'Đang ghi nhận…' : 'Recording…'}
            disabled={busy}
            onClick={() => onConfirm(months)}
            className="cn-btn"
            style={{ width: '100%', justifyContent: 'center', fontSize: 12 }}
          >
            {isVi ? `Xác nhận cả ${months.length} tháng` : `Confirm all ${months.length} months`}
          </PendingButton>
        </div>
      )}
      {months.map((m) => {
        const [year, month] = m.month.split('-').map(Number)
        const title = isVi
          ? `Tháng ${month}/${year}`
          : new Date(year, month - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
        return (
          <Row key={m.month} testId={`insurance-pending-${m.month}`} recorded={false} title={title} note={isVi ? 'Chưa xác nhận' : 'Not confirmed'} amount={m.amount}>
            <PendingButton
              pending={confirming.length === 1 && confirming[0] === m.month}
              loaderVariant="muted"
              pendingLabel={isVi ? 'Đang ghi…' : 'Saving…'}
              disabled={busy}
              onClick={() => onConfirm([m])}
              aria-label={isVi ? `Xác nhận ${title}` : `Confirm ${title}`}
              className="cn-btn"
              style={{ flexShrink: 0, fontSize: 12, padding: '6px 10px' }}
            >
              {isVi ? 'Xác nhận' : 'Confirm'}
            </PendingButton>
          </Row>
        )
      })}
    </>
  )
}
