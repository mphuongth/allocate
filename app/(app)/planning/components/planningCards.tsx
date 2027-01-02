'use client'

// The mobile planning view's presentational cards, states, and section shell (#467):
// the income (SalaryCard) and allocation-summary cards, the no-plan / error empty
// states, the collapsible BudgetSection wrapper, and the StackedBar. All are
// prop-driven and layout-only — the view owns the data and passes it in.
import { useState } from 'react'
import { useLocale } from 'next-intl'
import { Wallet, RefreshCw, Plus, ChevronUp, ChevronDown, Calendar } from 'lucide-react'
import { fmt, fmtCompact } from '@/lib/formatters'
import { EditIcon } from './planningIcons'
import PlanMenu from './PlanMenu'
import { NewPlanNote } from './planNotes'
import { planRemaining } from '@/features/planning/planModel'

function StackedBar({ segments, total, height = 8 }: {
  segments: Array<{ value: number; color: string }>
  total: number
  height?: number
}) {
  if (total <= 0) return <div style={{ height, borderRadius: 999, background: 'rgba(255,255,255,0.15)' }} />
  return (
    <div style={{ height, borderRadius: 999, overflow: 'hidden', display: 'flex' }}>
      {segments.map((seg, i) => {
        const pct = Math.min(100, (seg.value / total) * 100)
        if (pct <= 0) return null
        return (
          <div key={i} style={{ width: `${pct}%`, background: seg.color, flexShrink: 0 }} />
        )
      })}
    </div>
  )
}

// ─── NoPlanState ─────────────────────────────────────────────────────────────

export function NoPlanState({ monthLabel, onSetSalary, isVI }: { monthLabel: string; onSetSalary: () => void; isVI: boolean }) {
  return (
    <div style={{
      padding: '44px 20px', textAlign: 'center',
      background: 'var(--c-card)', border: '1px dashed var(--c-line-strong)',
      borderRadius: 16,
    }}>
      <div style={{ width: 48, height: 48, borderRadius: 24, background: 'var(--c-card-2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12, color: 'var(--c-muted)' }}>
        <Calendar size={22} />
      </div>
      <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--c-ink)' }}>
        {isVI ? `Chưa có kế hoạch cho ${monthLabel}` : `No plan for ${monthLabel}`}
      </h3>
      <p style={{ margin: '4px 0 12px', fontSize: 12, color: 'var(--c-muted)' }}>
        {isVI ? 'Nhập thu nhập để bắt đầu phân bổ.' : 'Enter your income to start allocating.'}
      </p>
      <div style={{ marginBottom: 16 }}><NewPlanNote isVI={isVI} /></div>
      <button
        onClick={onSetSalary}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 6,
          padding: '9px 16px', borderRadius: 10, border: 'none',
          background: 'var(--c-btn-primary)', color: 'var(--c-btn-ink)', fontSize: 13, fontWeight: 600,
          cursor: 'pointer', fontFamily: 'inherit',
        }}
      >
        <Plus size={14} strokeWidth={2.4} />
        {isVI ? 'Thêm thu nhập' : 'Set income'}
      </button>
    </div>
  )
}

// ─── PlanErrorState ──────────────────────────────────────────────────────────
// A failed load (≠ 404) — distinct from the "no plan yet" empty state, with retry.

export function PlanErrorState({ isVI, onRetry }: { isVI: boolean; onRetry?: () => void }) {
  return (
    <div data-testid="planning-error-state" style={{
      padding: '44px 20px', textAlign: 'center',
      background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 16,
    }}>
      <div style={{ width: 48, height: 48, borderRadius: 24, background: 'var(--c-neg-tint)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12, color: 'var(--c-neg)' }}>
        <svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
        </svg>
      </div>
      <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--c-ink)' }}>
        {isVI ? 'Không tải được kế hoạch' : "Couldn't load this plan"}
      </h3>
      <p style={{ margin: '4px 0 16px', fontSize: 12, color: 'var(--c-muted)' }}>
        {isVI ? 'Đã xảy ra lỗi khi tải. Vui lòng thử lại.' : 'Something went wrong while loading. Please try again.'}
      </p>
      <button
        onClick={onRetry}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 6,
          padding: '9px 16px', borderRadius: 10, border: 'none',
          background: 'var(--c-btn-primary)', color: 'var(--c-btn-ink)', fontSize: 13, fontWeight: 600,
          cursor: 'pointer', fontFamily: 'inherit',
        }}
      >
        <RefreshCw size={14} />
        {isVI ? 'Thử lại' : 'Try again'}
      </button>
    </div>
  )
}

// ─── SalaryCard ───────────────────────────────────────────────────────────────

export function SalaryCard({ amount, details, isVI, onEdit, onDelete }: { amount: number; /** What the figure is made of, when there is more to it. */ details?: React.ReactNode; isVI: boolean; onEdit: () => void; onDelete: () => void }) {
  return (
    <div style={{
      background: 'var(--c-card)', border: '1px solid var(--c-line)',
      borderRadius: 16, boxShadow: 'var(--shadow-card)', padding: '14px 16px',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <div style={{
        width: 36, height: 36, borderRadius: 8,
        background: 'var(--c-navy-tint)', color: 'var(--c-navy)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
      }}>
        <Wallet size={16} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 11, color: 'var(--c-muted)', letterSpacing: '0.06em', textTransform: 'uppercase', fontWeight: 600 }}>
          {isVI ? 'Thu nhập tháng' : 'Monthly income'}
        </div>
        <div style={{ fontSize: 'clamp(16px, 5.3vw, 20px)', fontWeight: 600, fontVariantNumeric: 'tabular-nums', marginTop: 2, whiteSpace: 'nowrap' }}>
          {fmt(amount)}
        </div>
      </div>
      {/* The 44px targets are mostly padding: pulled into the card's own, they
          leave a nine-digit income its line on a 375px phone. */}
      <div style={{ display: 'flex', marginRight: -10 }}>
        <button
          onClick={onEdit}
          aria-label={isVI ? 'Sửa thu nhập' : 'Edit income'}
          style={{ minWidth: 44, minHeight: 44, border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--c-card-2)')}
          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
        >
          <EditIcon size={16} color="var(--c-muted)" />
        </button>
        <PlanMenu isVI={isVI} touch onDelete={onDelete} />
      </div>
      </div>
      {details}
    </div>
  )
}

// ─── AllocationSummaryCard ────────────────────────────────────────────────────

export function AllocationSummaryCard({
  salary, totalGoals, totalFixed, totalInsurance, totalOther, challengeSaved = 0, isVI,
}: {
  salary: number
  totalGoals: number
  totalFixed: number
  totalInsurance: number
  totalOther: number
  // Set aside in this month's savings challenge — off "Còn lại", as on the strip.
  challengeSaved?: number
  isVI: boolean
}) {
  const locale = isVI ? 'vi' : 'en'
  const totalAllocated = totalGoals + totalFixed + totalInsurance + totalOther
  const remaining = planRemaining(salary, totalAllocated, challengeSaved)
  const pct = (v: number) => salary > 0 ? `${Math.round((v / salary) * 100)}%` : '—'

  const rows = [
    ...(totalGoals > 0 ? [{ l: isVI ? 'Đầu tư & tiết kiệm' : 'Invest & save', v: totalGoals, color: 'var(--c-on-navy-fund)' }] : []),
    ...(totalFixed > 0 ? [{ l: isVI ? 'Chi phí cố định' : 'Fixed expenses', v: totalFixed, color: 'var(--c-on-navy-fixed)' }] : []),
    ...(totalInsurance > 0 ? [{ l: isVI ? 'Bảo hiểm' : 'Insurance', v: totalInsurance, color: 'var(--c-on-navy-insurance)' }] : []),
    ...(totalOther > 0 ? [{ l: isVI ? 'Khoản khác' : 'Other', v: totalOther, color: 'var(--c-on-navy-other)' }] : []),
  ]

  const segments = rows.map((r) => ({ value: r.v, color: r.color }))
  // Folded to its bar: on a phone the full chart pushed the goals off the first screen.
  const [open, setOpen] = useState(false)

  return (
    <div data-testid="planning-alloc-card" style={{
      background: 'var(--c-panel)', color: '#fff',
      borderRadius: 16, border: '1px solid var(--c-line)', boxShadow: 'var(--shadow-card)', overflow: 'hidden',
    }}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        style={{ display: 'grid', gap: 8, width: '100%', padding: '12px 16px', border: 'none', background: 'transparent', color: 'inherit', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap' }}>{isVI ? 'Phân bổ' : 'Allocation'} {fmtCompact(totalAllocated, locale)}</span>
            {/* Over budget, the share of income stops being the news — and rounding
                made 100.4% read "100%" beside the warning. Say how much over (#767). */}
            <span data-testid="planning-alloc-headline" style={{ display: 'block', fontSize: 11, color: 'var(--c-on-navy-muted)', marginTop: 2 }}>
              {remaining < 0 ? (
                <span style={{ color: 'var(--c-on-navy-neg)' }}>
                  ⚠ {isVI ? 'Vượt thu nhập' : 'Over budget by'} {fmtCompact(-remaining, locale)}
                </span>
              ) : (
                <>{pct(totalAllocated)} {isVI ? 'thu nhập' : 'of income'}</>
              )}
            </span>
          </span>
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </span>
        <span style={{ display: 'block', padding: 2, background: 'rgba(255,255,255,0.08)', borderRadius: 999 }}>
          <StackedBar segments={segments} total={salary} height={8} />
        </span>
      </button>

      {open && <div style={{ padding: '0 16px 14px', display: 'grid', gap: 7 }}>
        {rows.map((r, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: r.color, flexShrink: 0 }} />
            <span style={{ flex: 1, fontSize: 12, color: 'var(--c-on-navy-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.l}</span>
            <span style={{ fontSize: 12, fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{fmtCompact(r.v, locale)}</span>
            <span style={{ fontSize: 11, color: 'var(--c-on-navy-muted)', minWidth: 30, textAlign: 'right', flexShrink: 0, whiteSpace: 'nowrap' }}>{pct(r.v)}</span>
          </div>
        ))}
        {/* Remaining row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 7, borderTop: '1px solid rgba(255,255,255,0.12)', marginTop: 2 }}>
          <span style={{ width: 8, height: 8, borderRadius: 2, background: remaining >= 0 ? 'var(--c-on-navy-muted)' : 'var(--c-on-navy-neg)', flexShrink: 0 }} />
          <span style={{ flex: 1, fontSize: 12, color: remaining >= 0 ? 'var(--c-on-navy-muted)' : 'var(--c-on-navy-neg)', fontWeight: 600 }}>
            {isVI ? 'Còn lại chưa phân bổ' : 'Remaining'}
          </span>
          <span style={{ fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: remaining >= 0 ? 'var(--c-on-navy-pos)' : 'var(--c-on-navy-neg)', whiteSpace: 'nowrap' }}>
            {remaining >= 0 ? '+' : ''}{fmtCompact(remaining, locale)}
          </span>
        </div>
      </div>}
    </div>
  )
}

export function FixedExpIcon({ size = 16 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="3" width="16" height="18" rx="1" />
      <path d="M9 8h2M13 8h2M9 12h2M13 12h2M9 16h2M13 16h2" />
    </svg>
  )
}

// ─── BudgetSection ────────────────────────────────────────────────────────────

export function BudgetSection({
  icon: Icon, iconColor, title, total, count, defaultOpen = true, children, testId, action,
}: {
  icon: React.ElementType
  iconColor: string
  title: string
  total: number
  count?: string
  defaultOpen?: boolean
  children: React.ReactNode
  testId?: string
  action?: React.ReactNode
}) {
  const locale = useLocale()
  const [open, setOpen] = useState(defaultOpen)
  const toggle = () => setOpen((o) => !o)
  return (
    <div data-testid="budget-section" style={{
      background: 'var(--c-card)', border: '1px solid var(--c-line)',
      borderRadius: 16, boxShadow: 'var(--shadow-card)', overflow: 'hidden',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px' }}>
        <button
          onClick={toggle}
          data-testid={testId}
          style={{
            flex: 1, minWidth: 0, textAlign: 'left',
            background: 'transparent', border: 'none', cursor: 'pointer',
            padding: 0, display: 'flex', alignItems: 'center', gap: 12,
            fontFamily: 'inherit',
          }}
        >
          <div style={{
            width: 36, height: 36, borderRadius: 8,
            background: 'var(--c-card-2)', color: iconColor,
            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>
            <Icon size={16} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.3, color: 'var(--c-ink)' }}>{title}</div>
            {/* The total sits under the title (next to the count) so it doesn't
                collide with the action/chevron on the right. Compact like every
                other total on the page; line items stay exact (#768). */}
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
              <span data-testid="budget-section-total" style={{ fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--c-ink)' }}>{fmtCompact(total, locale)}</span>
              {count && <span style={{ fontSize: 11, color: 'var(--c-muted)' }}>· {count}</span>}
            </div>
          </div>
        </button>
        {action}
        <button onClick={toggle} aria-expanded={open} aria-label={locale === 'vi' ? 'Thu gọn hoặc mở rộng' : 'Toggle section'} className="hit-44" style={{ background: 'transparent', border: 'none', cursor: 'pointer', display: 'flex', color: 'var(--c-muted)', padding: 0 }}>
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      </div>
      {open && (
        <div style={{ borderTop: '1px solid var(--c-line)', background: 'var(--c-card)' }}>
          {children}
        </div>
      )}
    </div>
  )
}
