'use client'

// The desktop planning view's shell + summary cards (#467): the DModal dialog
// wrapper, the collapsible PlanTable section + its THead, the AllocationCard budget
// summary and its StackedBar. Prop-driven and layout-only — DesktopPlanningView
// owns the data and passes it in.
import { useState, useRef } from 'react'
import { useLocale } from 'next-intl'
import { ChevronUp, ChevronDown, X } from 'lucide-react'
import { fmtCompact } from '@/lib/formatters'
import { useDialogA11y } from '@/components/ui/useDialogA11y'
import { clickAway } from '@/components/ui/clickAway'
import { planRemaining } from '@/features/planning/planModel'

export function DModal({ onClose, title, width = 400, children }: {
  onClose: () => void; title: string; width?: number; children: React.ReactNode
}) {
  const isVI = useLocale() === 'vi'
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogA11y(dialogRef, true, onClose)
  return (
    <div
      // clickAway, not a bare onClick: a selection dragged out of the panel
      // releases on this element and would otherwise read as a click-away.
      {...clickAway(onClose)}
      style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.4)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, backdropFilter: 'blur(2px)', animation: 'fade-in 150ms ease' }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={e => e.stopPropagation()}
        style={{ width: '100%', maxWidth: width, maxHeight: 'calc(100vh - 48px)', background: 'var(--c-card)', borderRadius: 16, boxShadow: '0 24px 48px rgba(15,23,42,0.18), 0 8px 16px rgba(15,23,42,0.08)', display: 'flex', flexDirection: 'column', overflow: 'hidden', animation: 'modal-in 200ms cubic-bezier(0.2,0.8,0.2,1)', outline: 'none' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 20px 14px', borderBottom: '1px solid var(--c-line)', flexShrink: 0 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>{title}</h3>
          <button onClick={onClose} aria-label={isVI ? 'Đóng' : 'Close'} style={{ padding: 6, border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 6, color: 'var(--c-muted)', display: 'flex' }}>
            <X size={18} />
          </button>
        </div>
        <div style={{ flex: 1, padding: '18px 20px', overflowY: 'auto' }}>{children}</div>
      </div>
    </div>
  )
}

// ─── PlanTable — collapsible section ─────────────────────────────────────────

export function PlanTable({ icon, iconColor, title, total, defaultOpen = true, action, rows, testId, children }: {
  icon: React.ReactNode; iconColor: string; title: string; total: number
  defaultOpen?: boolean; action?: React.ReactNode; children: React.ReactNode
  /** The children lay themselves out: no table around them. */
  rows?: boolean
  testId?: string
}) {
  const locale = useLocale()
  const [open, setOpen] = useState(defaultOpen)
  const toggle = () => setOpen(o => !o)
  return (
    <div data-testid={testId} style={{ background: 'var(--c-card)', borderRadius: 16, border: '1px solid var(--c-line)', boxShadow: 'var(--shadow-card)', overflow: 'hidden', marginBottom: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '13px 16px', borderBottom: open ? '1px solid var(--c-line)' : 'none' }}>
        <button
          onClick={toggle}
          style={{ flex: 1, minWidth: 0, textAlign: 'left', border: 'none', cursor: 'pointer', background: 'transparent', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 12, padding: 0 }}
        >
          <div style={{ width: 32, height: 32, borderRadius: 8, background: 'var(--c-card-2)', color: iconColor, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {icon}
          </div>
          <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--c-ink)', flex: 1 }}>{title}</span>
          {/* Compact like every other total on the page; line items stay exact (#768). */}
          <span data-testid="budget-section-total" style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-ink)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{fmtCompact(total, locale)}</span>
        </button>
        {action}
        <button onClick={toggle} aria-expanded={open} aria-label={locale === 'vi' ? 'Thu gọn hoặc mở rộng' : 'Toggle section'} style={{ border: 'none', cursor: 'pointer', background: 'transparent', display: 'flex', color: 'var(--c-muted)', padding: 0 }}>
          {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>
      {open && (rows ? children :
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          {children}
        </table>
      )}
    </div>
  )
}

// ─── Table header row ─────────────────────────────────────────────────────────

export function THead({ col1, col2, colRel, colDefault }: { col1: string; col2: string; colRel?: string; colDefault?: string }) {
  const thBase = { fontSize: 11, fontWeight: 600 as const, letterSpacing: '0.06em', textTransform: 'uppercase' as const, color: 'var(--c-muted)' }
  return (
    <thead>
      <tr style={{ background: 'var(--c-card-2)', borderBottom: '1px solid var(--c-line)' }}>
        <th style={{ padding: '8px 16px', textAlign: 'left', ...thBase }}>{col1}</th>
        {colRel != null && <th style={{ padding: '8px 12px', textAlign: 'left', ...thBase }}>{colRel}</th>}
        {colDefault != null && <th style={{ padding: '8px 12px', textAlign: 'right', ...thBase }}>{colDefault}</th>}
        <th style={{ padding: '8px 12px', textAlign: 'right', ...thBase }}>{col2}</th>
        <th style={{ width: 40 }} />
      </tr>
    </thead>
  )
}

function StackedBar({ segments, total }: { segments: { color: string; value: number }[]; total: number }) {
  if (total <= 0) return <div style={{ height: 8, borderRadius: 999, background: 'rgba(255,255,255,0.15)' }} />
  return (
    <div style={{ height: 8, borderRadius: 999, display: 'flex', overflow: 'hidden' }}>
      {segments.map((s, i) => (
        <div key={i} style={{ width: `${Math.min(100, (s.value / total) * 100)}%`, background: s.color, flexShrink: 0 }} />
      ))}
    </div>
  )
}

// ─── Allocation card (navy sidebar) ──────────────────────────────────────────

export function AllocationCard({ month, salary, totalGoalAmount, fixedTotal, insTotal, otherTotal, contributedTotal, challengeSaved = 0, isVI }: {
  /** The month on screen, by its own name. */
  month: string
  salary: number; totalGoalAmount: number; fixedTotal: number; insTotal: number; otherTotal: number; contributedTotal: number
  // Set aside in this month's savings challenge — off "Còn lại", as on the strip.
  challengeSaved?: number
  isVI: boolean
}) {
  const locale = isVI ? 'vi' : 'en'
  const totalAllocated = totalGoalAmount + fixedTotal + insTotal + otherTotal
  const remaining = planRemaining(salary, totalAllocated, challengeSaved)
  const pct = (v: number) => salary > 0 ? `${Math.round(v / salary * 100)}%` : '—'

  const rows = [
    { l: isVI ? 'Đầu tư & tiết kiệm' : 'Invest & save', v: totalGoalAmount, c: 'var(--c-on-navy-fund)' },
    ...(fixedTotal > 0 ? [{ l: isVI ? 'Chi phí cố định' : 'Fixed expenses', v: fixedTotal, c: 'var(--c-on-navy-fixed)' }] : []),
    ...(insTotal > 0   ? [{ l: isVI ? 'Bảo hiểm' : 'Insurance',      v: insTotal,  c: 'var(--c-on-navy-insurance)' }] : []),
    ...(otherTotal > 0 ? [{ l: isVI ? 'Khoản khác' : 'Other',         v: otherTotal,c: 'var(--c-on-navy-other)' }] : []),
  ]

  return (
    <div data-testid="planning-alloc-card" style={{ padding: '18px 20px', background: 'var(--c-btn-primary)', color: '#fff', borderRadius: 16, boxShadow: 'var(--shadow-card)' }}>
      <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-on-navy-muted)', marginBottom: 4 }}>
        {isVI ? `Phân bổ ${month}` : `${month} allocation`}
      </div>
      <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
        {fmtCompact(totalAllocated, locale)}
      </div>
      {/* Over budget, say how much over rather than a rounded share (#767). */}
      <div data-testid="planning-alloc-headline" style={{ fontSize: 11, color: 'var(--c-on-navy-muted)', marginTop: 2 }}>
        {remaining < 0
          ? <span style={{ color: 'var(--c-on-navy-neg)' }}>⚠ {isVI ? 'Vượt thu nhập' : 'Over budget by'} {fmtCompact(-remaining, locale)}</span>
          : <>{pct(totalAllocated)} {isVI ? 'thu nhập' : 'of income'}</>}
      </div>
      <div style={{ marginTop: 14, padding: 2, background: 'rgba(255,255,255,0.08)', borderRadius: 999 }}>
        <StackedBar segments={rows.map(r => ({ color: r.c, value: r.v }))} total={salary} />
      </div>
      <div style={{ marginTop: 14, display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 7 }}>
        {rows.map((r, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: r.c, flexShrink: 0 }} />
            <span style={{ flex: 1, minWidth: 0, fontSize: 12, lineHeight: 1.35, color: 'var(--c-on-navy-muted)' }}>{r.l}</span>
            <span style={{ fontSize: 12, fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{fmtCompact(r.v, locale)}</span>
            <span style={{ fontSize: 11, color: 'var(--c-on-navy-muted)', minWidth: 26, textAlign: 'right', flexShrink: 0, whiteSpace: 'nowrap' }}>{pct(r.v)}</span>
          </div>
        ))}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 8, borderTop: '1px solid rgba(255,255,255,0.12)', marginTop: 2 }}>
          <span style={{ width: 8, height: 8, borderRadius: 2, background: remaining >= 0 ? 'var(--c-on-navy-muted)' : 'var(--c-on-navy-neg)', flexShrink: 0 }} />
          <span style={{ flex: 1, fontSize: 12, fontWeight: 600, color: remaining >= 0 ? 'var(--c-on-navy-muted)' : 'var(--c-on-navy-neg)' }}>
            {isVI ? 'Còn lại chưa phân bổ' : 'Remaining'}
          </span>
          <span style={{ fontSize: 13, fontWeight: 700, color: remaining >= 0 ? 'var(--c-on-navy-pos)' : 'var(--c-on-navy-neg)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
            {remaining >= 0 ? '+' : ''}{fmtCompact(remaining, locale)}
          </span>
        </div>
      </div>

      {totalGoalAmount > 0 && (
        <div data-testid="planning-contributed" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid rgba(255,255,255,0.12)' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 11, color: 'var(--c-on-navy-muted)' }}>{isVI ? 'Đã góp cho mục tiêu' : 'Contributed to goals'}</span>
            <span style={{ fontSize: 12, fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
              {fmtCompact(contributedTotal, locale)} <span style={{ color: 'var(--c-on-navy-muted)' }}>/ {fmtCompact(totalGoalAmount, locale)}</span>
            </span>
          </div>
          <div style={{ marginTop: 8, height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${Math.min(100, totalGoalAmount > 0 ? Math.round(contributedTotal / totalGoalAmount * 100) : 0)}%`, background: 'var(--c-on-navy-pos)', borderRadius: 999, transition: 'width 200ms' }} />
          </div>
        </div>
      )}
    </div>
  )
}
