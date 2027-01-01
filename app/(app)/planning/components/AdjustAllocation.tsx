'use client'

import { useEffect, useId, useState } from 'react'
import { AlertTriangle, Lock } from 'lucide-react'
import { toast } from 'sonner'
import { DebtDialog } from '@/app/assets/components/debtShared'
import AmountInput from '@/components/ui/AmountInput'
import PendingButton from '@/components/ui/PendingButton'
import { fmt } from '@/lib/formatters'
import { businessYearMonth } from '@/lib/dates'
import type { GoalRow } from '@/lib/planning'
import type { OtherExpense, RecurringSavingOverride } from '@/features/planning/contracts'
import { monthLabel, monthPhrase } from '@/features/planning/planModel'
import { adjustableLines, adjustmentOf, spreadCut, type AdjustLine, type AdjustScope } from '@/features/planning/adjustModel'
import { saveAdjustments } from '../adjustActions'

interface Props {
  desktop: boolean
  isVI: boolean
  planId: string
  month: number
  year: number
  income: number
  /** A tax settlement was taken off that income. */
  taxed?: boolean
  remaining: number
  byGoal: GoalRow[]
  otherExpenses: OtherExpense[]
  recurringOverrides: RecurringSavingOverride[]
  /** Counted in the month but never adjusted here. */
  locked: { fixed: number; debt: number; insurance: number; challenge: number }
  onSaved: () => void
}

function linkedHere(desktop: boolean): boolean {
  return new URLSearchParams(window.location.search).has('adjust') && window.matchMedia('(min-width: 48rem)').matches === desktop
}

/** How the month stands against its income, and the way to change it. */
export default function AdjustAllocation(props: Props) {
  const { isVI, remaining, income, taxed } = props
  // The dashboard's alert links straight to the dialog. Both layouts are mounted, so
  // only the visible one answers; then the address forgets it, or Back would reopen it.
  const [open, setOpen] = useState(() => remaining < 0 && linkedHere(props.desktop))
  useEffect(() => { if (open && linkedHere(props.desktop)) window.history.replaceState(null, '', '/planning') }, [open, props.desktop])
  const adjustable = adjustableLines(props.byGoal, props.otherExpenses).length > 0
  if (remaining >= 0 && !adjustable && !open) return null
  return (
    <>
      {remaining < 0 && (
        <div data-testid="plan-deficit" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 12px', padding: '12px 14px', borderRadius: 12, background: 'var(--c-neg-tint)' }}>
          <div style={{ flex: '1 1 200px', minWidth: 0, display: 'flex', gap: 10 }}>
            <AlertTriangle size={18} color="var(--c-neg)" style={{ flexShrink: 0, marginTop: 1 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--c-neg)', fontVariantNumeric: 'tabular-nums' }}>
                {taxed ? (isVI ? `Kế hoạch tháng này đang thiếu ${fmt(-remaining)} sau khi điều chỉnh thuế.` : `This month's plan is ${fmt(-remaining)} short after the tax settlement.`)
                  : isVI ? `Kế hoạch đang thiếu ${fmt(-remaining)}` : `This plan is ${fmt(-remaining)} short`}
              </div>
              <div style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--c-ink-2)', fontVariantNumeric: 'tabular-nums' }}>
                {isVI ? `Đã phân bổ ${fmt(income - remaining)} trên thu nhập ${fmt(income)}.` : `${fmt(income - remaining)} allocated from an income of ${fmt(income)}.`}
              </div>
            </div>
          </div>
          <button type="button" onClick={() => setOpen(true)} className="cn-btn primary" style={{ flex: '0 0 auto', minHeight: 44, padding: '10px 16px', fontSize: 13 }}>
            {taxed ? (isVI ? 'Điều chỉnh kế hoạch' : 'Adjust the plan') : isVI ? 'Điều chỉnh phân bổ' : 'Adjust allocation'}
          </button>
        </div>
      )}
      {remaining >= 0 && adjustable && (
        <div data-testid="plan-balance" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '6px 12px', padding: '6px 8px 6px 14px', borderRadius: 12, background: 'var(--c-card)', border: '1px solid var(--c-line)' }}>
          <span style={{ flex: '1 1 160px', fontSize: 13, color: 'var(--c-ink-2)', fontVariantNumeric: 'tabular-nums' }}>
            {remaining === 0
              ? (isVI ? 'Kế hoạch cân bằng với thu nhập.' : 'The plan matches the income.')
              : (isVI ? `Còn ${fmt(remaining)} chưa phân bổ.` : `${fmt(remaining)} not allocated yet.`)}
          </span>
          <button type="button" onClick={() => setOpen(true)} className="cn-btn ghost" style={{ minHeight: 44, fontSize: 13, fontWeight: 600, color: 'var(--c-navy)' }}>
            {isVI ? 'Điều chỉnh phân bổ' : 'Adjust allocation'}
          </button>
        </div>
      )}
      {open && <AdjustDialog {...props} onClose={() => setOpen(false)} />}
    </>
  )
}

// A line that already met its plan can only go up, so it is kept apart from what can still give.
const isDone = (l: AdjustLine) => l.contributed >= l.amount
const GROUPS: { key: string; has: (l: AdjustLine) => boolean; vi: string; en: string }[] = [
  { key: 'rec', has: (l) => l.kind === 'rec' && !isDone(l), vi: 'Tiết kiệm định kỳ', en: 'Recurring savings' },
  { key: 'dca', has: (l) => l.kind === 'dca' && !isDone(l), vi: 'Đầu tư định kỳ (DCA)', en: 'Regular investing (DCA)' },
  { key: 'other', has: (l) => l.kind === 'other', vi: 'Khoản khác trong tháng', en: 'One-off items' },
  { key: 'done', has: (l) => l.kind !== 'other' && isDone(l), vi: 'Đã góp đủ, chỉ có thể tăng', en: 'Already met, can only go up' },
]

const heading = { margin: 0, fontSize: 11, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--c-muted)' } as const

function AdjustDialog({ desktop, isVI, planId, month, year, income, remaining, byGoal, otherExpenses, recurringOverrides, locked, onSaved, onClose }: Props & { onClose: () => void }) {
  const id = useId()
  // The month as it was on opening: a reload behind the dialog must not move the "before".
  const [start] = useState(() => ({ remaining, lines: adjustableLines(byGoal, otherExpenses) }))
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [scope, setScope] = useState<AdjustScope>('month')
  const [saving, setSaving] = useState(false)
  const { changes, errors, remainingAfter } = adjustmentOf(start.lines, typed, scope, start.remaining)
  const invalid = Object.keys(errors).length > 0
  const name = monthLabel(month, year, isVI)
  const when = monthPhrase(month, year, isVI)
  const own = isVI ? `tháng ${month}/${year}` : name
  const missing = -remainingAfter
  const amounts = Object.fromEntries(Object.entries(typed).map(([k, v]) => [k, Number(v) || 0]))
  const now = businessYearMonth()
  // From a past month on would rewrite the plans of the months since.
  const canRepeat = year * 12 + month >= now.year * 12 + now.month && start.lines.some((l) => l.kind !== 'other')

  async function save() {
    if (saving || invalid || changes.length === 0) return
    setSaving(true)
    const result = await saveAdjustments(changes, { planId, ym: `${year}-${String(month).padStart(2, '0')}`, scope, recurringOverrides })
    setSaving(false)
    onSaved()
    if (!result.ok) {
      toast.error(isVI ? 'Chưa lưu được. Các khoản giữ nguyên như trước.' : 'Not saved. Everything is as it was.')
      return
    }
    onClose()
    toast(isVI ? `Đã điều chỉnh kế hoạch ${name}` : `${name} plan adjusted`, {
      duration: 10_000,
      action: {
        label: isVI ? 'Hoàn tác' : 'Undo',
        onClick: async () => {
          const ok = await result.undo()
          onSaved()
          if (ok) toast(isVI ? 'Đã hoàn tác điều chỉnh' : 'Adjustment undone')
          else toast.error(isVI ? 'Chưa hoàn tác được hết. Vui lòng kiểm tra lại kế hoạch.' : 'Not everything could be undone. Please check the plan.')
        },
      },
    })
  }

  const errorText = (line: AdjustLine) => errors[line.key] === 'below_contributed'
    ? (isVI ? `Đã góp ${fmt(line.contributed)}, không thể đặt thấp hơn.` : `${fmt(line.contributed)} is already in; it cannot go lower.`)
    : errors[line.key] === 'zero_recurring'
      ? (isVI ? `Kế hoạch định kỳ phải lớn hơn 0. Muốn bỏ một tháng, chọn “Chỉ ${own}”.` : `A recurring amount must be above 0. To skip one month, choose “${own} only”.`)
      : null

  const lockedRows = [
    { l: isVI ? 'Chi phí cố định' : 'Fixed expenses', v: locked.fixed },
    { l: isVI ? 'Trả nợ' : 'Debt repayment', v: locked.debt },
    { l: isVI ? 'Khoản dự phòng bảo hiểm' : 'Insurance set-aside', v: locked.insurance },
    { l: isVI ? 'Thử thách tiết kiệm' : 'Savings challenge', v: locked.challenge },
  ].filter((r) => r.v > 0)

  // The dialog body's bottom padding: the bar covers it, so no field shows under Save.
  const edge = desktop ? 18 : 32

  return (
    <DebtDialog desktop={desktop} titleId={`${id}-title`} title={isVI ? `Điều chỉnh phân bổ ${name}` : `Adjust ${name}`} closeLabel={isVI ? 'Đóng' : 'Close'} onClose={onClose} dismissOnClickAway={!saving && changes.length === 0} gap={16}>
      {start.lines.length === 0 && (
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: 'var(--c-ink-2)' }}>
          {isVI ? `Không có khoản linh hoạt nào để đổi trong ${when}. Hãy xem lại thu nhập hoặc chi phí cố định.` : `Nothing flexible to change ${when}. Review the income or the fixed expenses instead.`}
        </p>
      )}

      {GROUPS.map((g) => {
        const lines = start.lines.filter(g.has)
        if (lines.length === 0) return null
        const spread = g.key !== 'done' && lines.length > 1 && missing > 0 ? spreadCut(lines, amounts, missing, scope === 'from') : null
        return (
          <section key={g.key} data-testid={`adjust-group-${g.key}`} style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '4px 8px' }}>
              <h4 style={heading}>{isVI ? g.vi : g.en}</h4>
              {spread && (
                <button type="button" className="cn-btn" style={{ minHeight: 44, fontSize: 12, whiteSpace: 'normal' }}
                  onClick={() => setTyped((t) => ({ ...t, ...Object.fromEntries(Object.entries(spread).map(([k, v]) => [k, String(v)])) }))}>
                  {isVI ? `Giảm đều cả nhóm ${fmt(missing)}` : `Cut ${fmt(missing)} across the group`}
                </button>
              )}
            </div>
            {lines.map((line) => {
              const value = typed[line.key] ?? String(line.amount)
              const amount = Number(value) || 0
              const error = errorText(line)
              return (
                <div key={line.key} data-testid={`adjust-${line.key}`} style={{ display: 'grid', gap: 4 }}>
                  <label htmlFor={`${id}-${line.key}`} style={{ fontSize: 13, fontWeight: 600, overflowWrap: 'anywhere' }}>
                    {line.name}
                    {line.goalName && <span style={{ fontWeight: 400, color: 'var(--c-muted)' }}> · {line.goalName}</span>}
                  </label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <AmountInput
                      id={`${id}-${line.key}`}
                      className="cn-input"
                      value={value}
                      onChange={(raw) => setTyped((t) => ({ ...t, [line.key]: raw }))}
                      aria-invalid={!!error}
                      aria-describedby={`${id}-${line.key}-note`}
                      style={{ flex: '1 1 150px', minWidth: 0, minHeight: 44, fontSize: 16, fontVariantNumeric: 'tabular-nums' }}
                    />
                    {missing > 0 && amount - missing >= line.contributed && (amount > missing || scope === 'month') && (
                      <button type="button" className="cn-btn" style={{ flexShrink: 0, minHeight: 44, fontSize: 12 }}
                        onClick={() => setTyped((t) => ({ ...t, [line.key]: String(amount - missing) }))}>
                        {isVI ? `Giảm đủ ${fmt(missing)}` : `Cut ${fmt(missing)}`}
                      </button>
                    )}
                  </div>
                  <p id={`${id}-${line.key}-note`} style={{ margin: 0, fontSize: 12, lineHeight: 1.45, color: error ? 'var(--c-neg)' : 'var(--c-muted)', fontVariantNumeric: 'tabular-nums' }}>
                    {error ?? (amount === line.amount
                      ? (line.contributed > 0 ? (isVI ? `Đã góp ${fmt(line.contributed)}` : `${fmt(line.contributed)} already in`) : (isVI ? 'Giữ nguyên' : 'No change'))
                      : `${isVI ? 'Trước' : 'Before'} ${fmt(line.amount)} → ${isVI ? 'sau' : 'after'} ${fmt(amount)}`)}
                  </p>
                </div>
              )
            })}
          </section>
        )
      })}

      {lockedRows.length > 0 && (
        <section data-testid="adjust-locked" style={{ display: 'grid', gap: 6, padding: '10px 12px', borderRadius: 10, background: 'var(--c-card-2)' }}>
          <h4 style={{ ...heading, display: 'flex', alignItems: 'center', gap: 6 }}><Lock size={12} />{isVI ? 'Không đổi ở đây' : 'Not changed here'}</h4>
          {lockedRows.map((r) => (
            <div key={r.l} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
              <span>{r.l}</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(r.v)}</span>
            </div>
          ))}
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.45, color: 'var(--c-muted)' }}>
            {isVI ? 'Cairn không tự cắt các khoản này. Muốn đổi, hãy sửa ngay ở dòng của khoản đó trong kế hoạch.' : 'Cairn never cuts these for you. To change one, edit its own line in the plan.'}
          </p>
        </section>
      )}

      {canRepeat && (
        <fieldset style={{ border: 'none', margin: 0, padding: 0, minWidth: 0 }}>
          <legend style={{ ...heading, padding: 0 }}>{isVI ? 'Áp dụng cho' : 'Apply to'}</legend>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 18px' }}>
            {([['month', isVI ? `Chỉ ${own}` : `${own} only`], ['from', isVI ? `Từ ${own} trở đi` : `From ${own} on`]] as const).map(([v, l]) => (
              <label key={v} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, fontSize: 14, cursor: 'pointer' }}>
                <input type="radio" name={`${id}-scope`} checked={scope === v} onChange={() => setScope(v)} />{l}
              </label>
            ))}
          </div>
          <p role="status" style={{ margin: 0, fontSize: 12, lineHeight: 1.45, color: 'var(--c-muted)' }}>
            {scope === 'month'
              ? (isVI ? 'Các tháng khác và giao dịch đã ghi nhận giữ nguyên.' : 'Other months and recorded transactions stay as they are.')
              : (isVI ? `Đổi mức định kỳ bắt đầu từ ${own}. Các tháng trước, giao dịch đã ghi nhận và các tháng sau đã điều chỉnh riêng đều giữ nguyên. Khoản khác chỉ đổi trong ${own}.` : `Changes the recurring amount starting ${own}. Earlier months, recorded transactions and later months with their own amount stay. One-off items change in ${own} only.`)}
          </p>
        </fieldset>
      )}

      <div data-testid="adjust-summary" aria-live="polite" style={{ position: 'sticky', bottom: -edge, marginBottom: -edge, zIndex: 1, display: 'grid', gap: 10, padding: `12px 0 ${desktop ? edge : 20}px`, background: 'var(--c-card)', borderTop: '1px solid var(--c-line)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '2px 12px', fontSize: 12, color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums' }}>
          <span>{isVI ? 'Đã phân bổ trước' : 'Allocated before'}<br /><b style={{ fontSize: 13, color: 'var(--c-ink)' }}>{fmt(income - start.remaining)}</b></span>
          <span>{isVI ? 'Sau điều chỉnh' : 'After'}<br /><b style={{ fontSize: 13, color: 'var(--c-ink)' }}>{fmt(income - remainingAfter)}</b></span>
          {[start.remaining, remainingAfter].map((r, i) => (
            <span key={i} data-testid={i === 0 ? 'adjust-gap-before' : 'adjust-gap-after'} style={{ color: r < 0 ? 'var(--c-neg)' : 'var(--c-muted)' }}>
              {r < 0 ? (isVI ? `Thiếu ${fmt(-r)}` : `${fmt(-r)} short`) : r === 0 ? (isVI ? 'Vừa đủ' : 'Even') : (isVI ? `Dư ${fmt(r)}` : `${fmt(r)} left`)}
            </span>
          ))}
        </div>
        <div style={{ fontSize: 14, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: remainingAfter < 0 ? 'var(--c-neg)' : 'var(--c-pos)' }}>
          {remainingAfter < 0
            ? (isVI ? `Còn cần cân đối ${fmt(-remainingAfter)}` : `${fmt(-remainingAfter)} still to find`)
            : remainingAfter === 0 ? (isVI ? 'Kế hoạch đã cân bằng' : 'The plan balances')
              : (isVI ? `Cân bằng, còn dư ${fmt(remainingAfter)}` : `Balanced, ${fmt(remainingAfter)} left over`)}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="cn-btn" onClick={onClose} disabled={saving} style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}>{isVI ? 'Huỷ' : 'Cancel'}</button>
          <PendingButton pending={saving} pendingLabel={isVI ? 'Đang lưu…' : 'Saving…'} disabled={invalid || changes.length === 0} onClick={save} className="cn-btn primary" style={{ flex: 2, minHeight: 44, justifyContent: 'center' }}>
            {isVI ? 'Xác nhận điều chỉnh' : 'Confirm changes'}
          </PendingButton>
        </div>
      </div>
    </DebtDialog>
  )
}
