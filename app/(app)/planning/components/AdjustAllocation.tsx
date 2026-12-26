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
import { monthLabel } from '@/features/planning/planModel'
import { adjustableLines, adjustmentOf, type AdjustKind, type AdjustLine, type AdjustScope } from '@/features/planning/adjustModel'
import { saveAdjustments } from '../adjustActions'

interface Props {
  desktop: boolean
  isVI: boolean
  planId: string
  month: number
  year: number
  income: number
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

/** A month planned past its income: how much is missing, and the way to fix it. */
export default function AdjustAllocation(props: Props) {
  const { isVI, remaining, income } = props
  // The dashboard's alert links straight to the dialog. Both layouts are mounted, so
  // only the visible one answers; then the address forgets it, or Back would reopen it.
  const [open, setOpen] = useState(() => remaining < 0 && linkedHere(props.desktop))
  useEffect(() => { if (open && linkedHere(props.desktop)) window.history.replaceState(null, '', '/planning') }, [open, props.desktop])
  if (remaining >= 0 && !open) return null
  return (
    <>
      {remaining < 0 && (
        <div data-testid="plan-deficit" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 12px', padding: '12px 14px', borderRadius: 12, background: 'var(--c-neg-tint)' }}>
          <div style={{ flex: '1 1 200px', minWidth: 0, display: 'flex', gap: 10 }}>
            <AlertTriangle size={18} color="var(--c-neg)" style={{ flexShrink: 0, marginTop: 1 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--c-neg)', fontVariantNumeric: 'tabular-nums' }}>
                {isVI ? `Kế hoạch đang thiếu ${fmt(-remaining)}` : `This plan is ${fmt(-remaining)} short`}
              </div>
              <div style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--c-ink-2)', fontVariantNumeric: 'tabular-nums' }}>
                {isVI ? `Đã phân bổ ${fmt(income - remaining)} trên thu nhập ${fmt(income)}.` : `${fmt(income - remaining)} allocated from an income of ${fmt(income)}.`}
              </div>
            </div>
          </div>
          <button type="button" onClick={() => setOpen(true)} className="cn-btn primary" style={{ flex: '0 0 auto', minHeight: 44, padding: '10px 16px', fontSize: 13 }}>
            {isVI ? 'Điều chỉnh phân bổ' : 'Adjust allocation'}
          </button>
        </div>
      )}
      {open && <AdjustDialog {...props} onClose={() => setOpen(false)} />}
    </>
  )
}

const GROUPS: { kind: AdjustKind; vi: string; en: string }[] = [
  { kind: 'rec', vi: 'Góp cho mục tiêu', en: 'Goal contributions' },
  { kind: 'dca', vi: 'Đầu tư định kỳ (DCA)', en: 'Regular investing (DCA)' },
  { kind: 'other', vi: 'Khoản khác trong tháng', en: 'One-off items' },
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
      ? (isVI ? 'Kế hoạch định kỳ phải lớn hơn 0. Muốn bỏ một tháng, chọn “Chỉ tháng này”.' : 'A recurring amount must be above 0. To skip one month, choose “This month only”.')
      : null

  const lockedRows = [
    { l: isVI ? 'Chi phí cố định' : 'Fixed expenses', v: locked.fixed },
    { l: isVI ? 'Trả nợ' : 'Debt repayment', v: locked.debt },
    { l: isVI ? 'Khoản dự phòng bảo hiểm' : 'Insurance set-aside', v: locked.insurance },
    { l: isVI ? 'Thử thách tiết kiệm' : 'Savings challenge', v: locked.challenge },
  ].filter((r) => r.v > 0)

  return (
    <DebtDialog desktop={desktop} titleId={`${id}-title`} title={isVI ? `Điều chỉnh phân bổ ${name}` : `Adjust ${name}`} closeLabel={isVI ? 'Đóng' : 'Close'} onClose={onClose} dismissOnClickAway={!saving && changes.length === 0} gap={16}>
      {start.lines.length === 0 && (
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: 'var(--c-ink-2)' }}>
          {isVI ? 'Tháng này không có khoản linh hoạt nào để giảm. Hãy xem lại thu nhập hoặc chi phí cố định.' : 'Nothing flexible to lower this month. Review the income or the fixed expenses instead.'}
        </p>
      )}

      {GROUPS.map((g) => {
        const lines = start.lines.filter((l) => l.kind === g.kind)
        if (lines.length === 0) return null
        return (
          <section key={g.kind} style={{ display: 'grid', gap: 10 }}>
            <h4 style={heading}>{isVI ? g.vi : g.en}</h4>
            {lines.map((line) => {
              const value = typed[line.key] ?? String(line.amount)
              const amount = Number(value) || 0
              const missing = -remainingAfter
              const error = errorText(line)
              return (
                <div key={line.key} data-testid={`adjust-${line.key}`} style={{ display: 'grid', gap: 4 }}>
                  <label htmlFor={`${id}-${line.key}`} style={{ fontSize: 13, fontWeight: 600, overflowWrap: 'anywhere' }}>
                    {line.name}
                    {line.goalName && <span style={{ fontWeight: 400, color: 'var(--c-muted)' }}> · {line.goalName}</span>}
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <AmountInput
                      id={`${id}-${line.key}`}
                      className="cn-input"
                      value={value}
                      onChange={(raw) => setTyped((t) => ({ ...t, [line.key]: raw }))}
                      aria-invalid={!!error}
                      aria-describedby={`${id}-${line.key}-note`}
                      style={{ flex: 1, minWidth: 0, minHeight: 44, fontSize: 16, fontVariantNumeric: 'tabular-nums' }}
                    />
                    {missing > 0 && amount - missing >= line.contributed && (amount > missing || scope === 'month') && (
                      <button type="button" className="cn-btn" style={{ flexShrink: 0, minHeight: 44, fontSize: 12 }}
                        onClick={() => setTyped((t) => ({ ...t, [line.key]: String(amount - missing) }))}>
                        {isVI ? 'Giảm đủ' : 'Cover it'}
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
            {([['month', isVI ? 'Chỉ tháng này' : 'This month only'], ['from', isVI ? 'Từ tháng này trở đi' : 'From this month on']] as const).map(([v, l]) => (
              <label key={v} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, fontSize: 14, cursor: 'pointer' }}>
                <input type="radio" name={`${id}-scope`} checked={scope === v} onChange={() => setScope(v)} />{l}
              </label>
            ))}
          </div>
          <p role="status" style={{ margin: 0, fontSize: 12, lineHeight: 1.45, color: 'var(--c-muted)' }}>
            {scope === 'month'
              ? (isVI ? 'Các tháng khác và giao dịch đã ghi nhận giữ nguyên.' : 'Other months and recorded transactions stay as they are.')
              : (isVI ? 'Đổi kế hoạch định kỳ từ tháng này. Các tháng trước, giao dịch đã ghi nhận và tháng đã có số riêng giữ nguyên. Khoản khác chỉ đổi trong tháng này.' : 'Changes the recurring plan from this month. Earlier months, recorded transactions and months with their own amount stay. One-off items change this month only.')}
          </p>
        </fieldset>
      )}

      <div data-testid="adjust-summary" aria-live="polite" style={{ position: 'sticky', bottom: 0, display: 'grid', gap: 10, padding: '12px 0 4px', background: 'var(--c-card)', borderTop: '1px solid var(--c-line)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '2px 12px', fontSize: 12, color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums' }}>
          <span>{isVI ? 'Đã phân bổ trước' : 'Allocated before'}<br /><b style={{ fontSize: 13, color: 'var(--c-ink)' }}>{fmt(income - start.remaining)}</b></span>
          <span>{isVI ? 'Sau điều chỉnh' : 'After'}<br /><b style={{ fontSize: 13, color: 'var(--c-ink)' }}>{fmt(income - remainingAfter)}</b></span>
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
