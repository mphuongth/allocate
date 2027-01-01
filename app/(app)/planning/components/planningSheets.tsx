'use client'

// The mobile planning view's bottom-sheet dialogs (#467): the shared Sheet overlay
// wrapper and the salary / delete-plan / other-expense / simple-override sheets.
// The income/delete/other-expense writes go through planActions; the override sheet
// hands its amount up to the parent. Layout + local form state only.
import type { OverrideType } from '../usePlanningActions'
import { overrideTitle, OverrideScope } from './overrideScope'
import { useState, useRef } from 'react'
import { useLocale } from 'next-intl'
import { toast } from 'sonner'
import { formatIntVN, parseIntVN } from '@/lib/numberFormat'
import { fmtCompact } from '@/lib/formatters'
import { useDialogA11y } from '@/components/ui/useDialogA11y'
import PendingButton from '@/components/ui/PendingButton'
import { TrashIcon } from './planningIcons'
import { saveIncome, deletePlan, saveOtherExpense } from '../planActions'
import type { MonthlyPlan, OtherExpense } from '@/features/planning/contracts'
import { NewPlanNote, DeletePlanNote } from './planNotes'
import { IncomeTaxAnswers, answersOf, answersProblem, incomeFieldLabel } from './IncomeTax'
import type { TaxAnswers } from '@/lib/taxSettlements'
import { monthInText } from '@/features/planning/planModel'
import { X } from 'lucide-react'
import { useDialogMount, useResetOnOpen } from '@/components/ui/useDialogMount'
import { clickAway } from '@/components/ui/clickAway'
import { SHEET_FILL } from '@/components/ui/sheetFill'

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const isVI = useLocale() === 'vi'
  const mounted = useDialogMount(open)
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogA11y(dialogRef, open && mounted, onClose)
  if (!mounted) return null

  return (
    <div
      style={{
        position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.3)',
        zIndex: 200, pointerEvents: open ? 'auto' : 'none',
        display: 'flex', alignItems: 'flex-end',
      }}
      // A selection dragged out of the panel releases here; that is not a
      // click-away, and it used to close the sheet mid-edit.
      {...clickAway(onClose)}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        style={{
          width: '100%', maxHeight: '92dvh', display: 'flex', flexDirection: 'column',
          background: 'var(--c-card)', borderRadius: '16px 16px 0 0',
          // overflow:hidden forces iOS WebKit to clip the rounded top corners —
          // without it the slide-up transform composites the layer and the
          // corners render square (issue #319).
          overflow: 'hidden', outline: 'none',
          paddingBottom: 'env(safe-area-inset-bottom,0)',
          boxShadow: SHEET_FILL,
          animation: open ? 'slide-up 220ms cubic-bezier(0.2,0.8,0.2,1)' : 'slide-down 180ms ease forwards',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ width: 36, height: 4, background: 'var(--c-line-strong)', borderRadius: 999, margin: '8px auto 0', flexShrink: 0 }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 6px 6px 16px', flexShrink: 0 }}>
          <p style={{ flex: 1, minWidth: 0, margin: 0, fontWeight: 700, fontSize: 16, color: 'var(--c-ink)' }}>{title}</p>
          <button type="button" onClick={onClose} aria-label={isVI ? 'Đóng' : 'Close'}
            style={{ minWidth: 44, minHeight: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', border: 'none', background: 'transparent', color: 'var(--c-muted)', cursor: 'pointer' }}>
            <X size={20} />
          </button>
        </div>
        <div style={{ padding: '4px 16px 24px', overflowY: 'auto', overscrollBehavior: 'contain' }}>{children}</div>
      </div>
    </div>
  )
}

/** Says where the income already in the field comes from. */
export function SuggestedIncomeNote({ from, isVI }: { from: string; isVI: boolean }) {
  const month = from.split('-').reverse().join('/')
  return (
    <p data-testid="suggested-income-note" style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>
      {isVI
        ? `Gợi ý từ thu nhập tháng ${month}. Bạn có thể sửa số tiền trước khi lưu.`
        : `Suggested from your ${month} income. You can change it before saving.`}
    </p>
  )
}

// ─── Salary sheet ─────────────────────────────────────────────────────────────

export function SalarySheet({
  open, onClose, plan, suggestedIncome = null, suggestedIncomeFrom = null, month, year, onPlanCreated, onIncomeSaved, onToast,
}: {
  open: boolean
  onClose: () => void
  plan: MonthlyPlan | null
  suggestedIncome?: number | null
  /** The month that income was entered for, YYYY-MM. */
  suggestedIncomeFrom?: string | null
  month: number
  year: number
  onPlanCreated: (p: MonthlyPlan) => void
  onIncomeSaved: (salaryVnd: number, answers?: TaxAnswers) => void
  onToast: (msg: string) => void
}) {
  const isVI = useLocale() === 'vi'
  // null = not touched yet: the field shows the plan's income, or for a month
  // with no plan the last one entered, including one that arrives while open.
  const [typed, setValue] = useState<string | null>(null)
  const seed = plan?.salary_vnd ?? suggestedIncome
  const value = typed ?? (seed ? String(seed) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // `plan` is the sync key, not just an initial seed: the planning screen renders
  // from cache and refetches in the background, so the sheet can be opened on a
  // cached salary and have the server's land underneath it. Re-seeding then is
  // what stops a save writing the stale number back.
  const [answers, setAnswers] = useState<TaxAnswers>({})
  useResetOnOpen(open, () => { setValue(null); setAnswers(answersOf(plan)) }, plan)

  async function handleSave() {
    const num = Number(value)
    if (!value || isNaN(num) || num <= 0) { setError(isVI ? 'Vui lòng nhập thu nhập hợp lệ' : 'Please enter a valid income'); return }
    const problem = answersProblem(plan, num, answers, isVI)
    if (problem) { setError(problem); return }
    setError('')
    setSaving(true)
    const r = await saveIncome({ planId: plan?.id, month, year, salaryVnd: num, taxStatuses: answers })
    if (!r.ok) {
      setError(r.networkError ? (isVI ? 'Lỗi kết nối' : 'Connection error') : (r.error ?? 'Error'))
      setSaving(false)
      return
    }
    if (plan) {
      onIncomeSaved(num, answers)
      onToast(isVI ? 'Đã lưu thu nhập' : 'Income saved')
    } else {
      onPlanCreated(r.data as MonthlyPlan)
      onToast(isVI ? 'Đã thêm thu nhập' : 'Income set')
    }
    onClose()
    setSaving(false)
  }

  const label = `${isVI ? (plan ? 'Sửa thu nhập' : 'Thêm thu nhập') : (plan ? 'Edit income' : 'Set income')} · ${monthInText(month, year, isVI)}`

  return (
    <Sheet open={open} onClose={onClose} title={label}>
      <div style={{ display: 'grid', gap: 14 }}>
        <label style={{ fontSize: 13, color: 'var(--c-muted)', display: 'block' }}>
          {incomeFieldLabel(answers, isVI) ?? (isVI ? 'Thu nhập tháng (VND)' : 'Monthly income (VND)')}
        </label>
        {error && <p style={{ color: 'var(--c-neg)', fontSize: 13 }}>{error}</p>}
        <input
          type="text"
          inputMode="numeric"
          value={formatIntVN(value)}
          onChange={(e) => setValue(parseIntVN(e.target.value))}
          placeholder={isVI ? 'VD: 45.000.000' : 'e.g. 45.000.000'}
          style={{
            width: '100%', padding: '10px 12px', fontSize: 16, fontVariantNumeric: 'tabular-nums',
            border: '1px solid var(--c-field-line)', borderRadius: 10,
            background: 'var(--c-field)', color: 'var(--c-ink)', boxSizing: 'border-box',
          }}
          aria-label={isVI ? 'Thu nhập tháng (VND)' : 'Monthly income (VND)'}
          data-testid="mobile-salary-input"
          autoFocus
        />
        {!plan && suggestedIncome && suggestedIncomeFrom && typed === null && <SuggestedIncomeNote from={suggestedIncomeFrom} isVI={isVI} />}
        <IncomeTaxAnswers plan={plan} salary={Number(value) || 0} answers={answers} onChange={setAnswers} onSalary={setValue} isVI={isVI} />
        {!plan && <NewPlanNote isVI={isVI} />}
        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
          <button
            onClick={onClose}
            style={{
              flex: 1, padding: '10px 0', borderRadius: 10, border: '1px solid var(--c-line)',
              background: 'var(--c-card)', color: 'var(--c-ink)', fontSize: 14, fontWeight: 500,
              cursor: 'pointer', fontFamily: 'inherit',
            }}
          >
            {isVI ? 'Hủy' : 'Cancel'}
          </button>
          {/* Not dimmed while saving: the fill has to stay behind the loader. */}
          <PendingButton
            pending={saving}
            pendingLabel={isVI ? 'Đang lưu...' : 'Saving...'}
            onClick={handleSave}
            style={{
              flex: 2, padding: '10px 0', borderRadius: 10, border: 'none',
              background: 'var(--c-btn-primary)', color: 'var(--c-btn-ink)', fontSize: 14, fontWeight: 600,
              cursor: saving ? 'default' : 'pointer', fontFamily: 'inherit',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
            }}
          >
            {isVI ? 'Lưu' : 'Save'}
          </PendingButton>
        </div>
      </div>
    </Sheet>
  )
}

// ─── Delete plan sheet ────────────────────────────────────────────────────────

export function DeletePlanSheet({
  open, onClose, monthLabel, onPlanDeleted, planId, onToast,
}: {
  open: boolean
  onClose: () => void
  monthLabel: string
  onPlanDeleted: () => void
  planId: string
  onToast: (msg: string) => void
}) {
  const isVI = useLocale() === 'vi'
  const [deleting, setDeleting] = useState(false)

  async function handleDelete() {
    setDeleting(true)
    const r = await deletePlan(planId)
    if (r.ok) { onPlanDeleted(); onClose(); onToast(isVI ? 'Đã xoá kế hoạch' : 'Plan deleted') }
    else toast.error(isVI ? 'Có lỗi, vui lòng thử lại' : 'Something went wrong — please try again')
    setDeleting(false)
  }

  return (
    <Sheet open={open} onClose={onClose} title={isVI ? `Xóa kế hoạch ${monthLabel}?` : `Delete the ${monthLabel} plan?`}>
      <div style={{ display: 'grid', gap: 16 }}>
        <DeletePlanNote month={monthLabel} isVI={isVI} />
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={onClose}
            style={{
              flex: 1, padding: '10px 0', borderRadius: 10, border: '1px solid var(--c-line)',
              background: 'var(--c-card)', color: 'var(--c-ink)', fontSize: 14, fontWeight: 500,
              cursor: 'pointer', fontFamily: 'inherit',
            }}
          >
            {isVI ? 'Huỷ' : 'Cancel'}
          </button>
          <PendingButton
            pending={deleting}
            pendingLabel={isVI ? 'Đang xoá...' : 'Deleting...'}
            icon={<TrashIcon size={14} />}
            onClick={handleDelete}
            style={{
              flex: 2, padding: '10px 0', borderRadius: 10, border: 'none',
              background: 'var(--c-neg-fill)', color: '#fff', fontSize: 14, fontWeight: 600,
              cursor: deleting ? 'default' : 'pointer', fontFamily: 'inherit',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            }}
          >
            {isVI ? 'Xóa kế hoạch' : 'Delete plan'}
          </PendingButton>
        </div>
      </div>
    </Sheet>
  )
}

/** A one-off stays in its month; what comes back every month belongs elsewhere. */
export function OneOffNote({ month, isVI }: { month: string; isVI: boolean }) {
  return (
    <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>
      {isVI ? `Chỉ tính trong ${month}. Khoản lặp lại hằng tháng thì thêm ở Chi phí cố định.` : `Counts in ${month} only. For something that comes back every month, add a fixed expense.`}
    </p>
  )
}

// ─── Other expense sheet ──────────────────────────────────────────────────────

export function OtherExpenseSheet({
  open, onClose, existing, planId, month, onSaved, onToast,
}: {
  open: boolean
  onClose: () => void
  existing: OtherExpense | null
  planId: string
  /** The month on screen, by its own name. */
  month: string
  /** The stored row, or nothing when the server's answer could not be read. */
  onSaved: (row?: OtherExpense) => void
  onToast: (msg: string) => void
}) {
  const isVI = useLocale() === 'vi'
  const [desc, setDesc] = useState(existing?.description ?? '')
  const [amount, setAmount] = useState(existing?.amount_vnd ? String(existing.amount_vnd) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useResetOnOpen(open, () => {
    setDesc(existing?.description ?? '')
    setAmount(existing?.amount_vnd ? String(existing.amount_vnd) : '')
    setError('')
  }, existing)

  async function handleSave() {
    if (!desc.trim()) { setError(isVI ? 'Vui lòng nhập mô tả' : 'Description is required'); return }
    const num = Number(amount)
    if (!amount || isNaN(num) || num <= 0) { setError(isVI ? 'Vui lòng nhập số tiền hợp lệ' : 'Please enter a valid amount'); return }
    setError('')
    setSaving(true)
    const r = await saveOtherExpense({ planId, id: existing?.id, description: desc.trim(), amountVnd: num })
    if (!r.ok) {
      setError(r.networkError ? (isVI ? 'Lỗi kết nối' : 'Connection error') : (r.error ?? 'Error'))
      setSaving(false)
      return
    }
    onSaved(r.data)
    onToast(existing ? (isVI ? 'Đã cập nhật' : 'Updated') : (isVI ? 'Đã thêm' : 'Added'))
    onClose()
    setSaving(false)
  }

  const title = `${isVI ? (existing ? 'Sửa khoản khác' : 'Thêm khoản khác') : (existing ? 'Edit expense' : 'Add expense')} · ${month}`

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div style={{ display: 'grid', gap: 14 }}>
        {error && <p style={{ color: 'var(--c-neg)', fontSize: 13 }}>{error}</p>}
        <OneOffNote month={month} isVI={isVI} />
        <div>
          <label style={{ fontSize: 13, color: 'var(--c-muted)', display: 'block', marginBottom: 4 }}>
            {isVI ? 'Mô tả' : 'Description'}
          </label>
          <input aria-label={isVI ? 'Mô tả' : 'Description'}
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder={isVI ? 'VD. Mua laptop...' : 'e.g. Buy laptop...'}
            style={{
              width: '100%', padding: '10px 12px', fontSize: 16,
              border: '1px solid var(--c-field-line)', borderRadius: 10,
              background: 'var(--c-field)', color: 'var(--c-ink)', boxSizing: 'border-box',
            }}
            autoFocus
          />
        </div>
        <div>
          <label style={{ fontSize: 13, color: 'var(--c-muted)', display: 'block', marginBottom: 4 }}>
            {isVI ? 'Số tiền (VND)' : 'Amount (VND)'}
          </label>
          <input aria-label={isVI ? 'Số tiền (VND)' : 'Amount (VND)'}
            type="text"
            inputMode="numeric"
            value={formatIntVN(amount)}
            onChange={(e) => setAmount(parseIntVN(e.target.value))}
            placeholder="0"
            style={{
              width: '100%', padding: '10px 12px', fontSize: 16, fontVariantNumeric: 'tabular-nums',
              border: '1px solid var(--c-field-line)', borderRadius: 10,
              background: 'var(--c-field)', color: 'var(--c-ink)', boxSizing: 'border-box',
            }}
          />
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
          <button
            onClick={onClose}
            style={{
              flex: 1, padding: '10px 0', borderRadius: 10, border: '1px solid var(--c-line)',
              background: 'var(--c-card)', color: 'var(--c-ink)', fontSize: 14, fontWeight: 500,
              cursor: 'pointer', fontFamily: 'inherit',
            }}
          >
            {isVI ? 'Hủy' : 'Cancel'}
          </button>
          <PendingButton
            pending={saving}
            pendingLabel={isVI ? 'Đang lưu...' : 'Saving...'}
            onClick={handleSave}
            style={{
              flex: 2, padding: '10px 0', borderRadius: 10, border: 'none',
              background: 'var(--c-btn-primary)', color: 'var(--c-btn-ink)', fontSize: 14, fontWeight: 600,
              cursor: saving ? 'default' : 'pointer', fontFamily: 'inherit',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
            }}
          >
            {isVI ? 'Lưu' : 'Save'}
          </PendingButton>
        </div>
      </div>
    </Sheet>
  )
}

// ─── Main MobilePlanningView ──────────────────────────────────────────────────

export function SimpleOverrideSheet({
  open, onClose, type, name, month, defaultAmount, amount = defaultAmount, isVI, onSaved,
}: {
  open: boolean
  onClose: () => void
  type: OverrideType
  name: string
  /** The month on screen, by its own name. */
  month: string
  defaultAmount: number
  /** What the month holds now, when it already has an amount of its own. */
  amount?: number
  isVI: boolean
  // The parent owns the single write (and the failure toast); this sheet only
  // collects + validates the amount, then hands it up.
  onSaved: (amount: number) => void | Promise<void>
}) {
  const locale = isVI ? 'vi' : 'en'
  const [value, setValue] = useState(String(amount))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useResetOnOpen(open, () => { setValue(String(amount)); setError('') }, amount)

  async function handleSave() {
    const num = Number(value)
    if (!value || isNaN(num) || num <= 0) { setError(isVI ? 'Vui lòng nhập số tiền hợp lệ' : 'Please enter a valid amount'); return }
    setError('')
    setSaving(true)
    try { await onSaved(num) } finally { setSaving(false) }
  }

  return (
    <Sheet open={open} onClose={onClose} title={overrideTitle(month, isVI)}>
      <div style={{ display: 'grid', gap: 14 }}>
        <div style={{ fontSize: 13, color: 'var(--c-muted)' }}>{name}</div>
        <OverrideScope type={type} month={month} isVI={isVI} />
        {error && <p style={{ color: 'var(--c-neg)', fontSize: 13 }}>{error}</p>}
        <input
          type="text"
          inputMode="numeric"
          aria-label={isVI ? `Số tiền ${month} (VND)` : `Amount for ${month} (VND)`}
          value={formatIntVN(value)}
          onChange={(e) => setValue(parseIntVN(e.target.value))}
          style={{
            width: '100%', padding: '10px 12px', fontSize: 16,
            border: '1px solid var(--c-field-line)', borderRadius: 10,
            background: 'var(--c-field)', color: 'var(--c-ink)', boxSizing: 'border-box',
          }}
          autoFocus
        />
        <button
          onClick={() => setValue(String(defaultAmount))}
          style={{
            alignSelf: 'flex-start', padding: '4px 8px', fontSize: 11,
            background: 'transparent', border: '1px solid var(--c-line)',
            borderRadius: 6, color: 'var(--c-navy)', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 500,
          }}
        >
          {isVI ? 'Mặc định' : 'Default'}: {fmtCompact(defaultAmount, locale)}
        </button>
        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
          <button onClick={onClose} style={{ flex: 1, padding: '10px 0', borderRadius: 10, border: '1px solid var(--c-line)', background: 'var(--c-card)', color: 'var(--c-ink)', fontSize: 14, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit' }}>
            {isVI ? 'Hủy' : 'Cancel'}
          </button>
          <PendingButton
            pending={saving}
            pendingLabel={isVI ? 'Đang lưu...' : 'Saving...'}
            onClick={handleSave}
            style={{ flex: 2, padding: '10px 0', borderRadius: 10, border: 'none', background: 'var(--c-btn-primary)', color: 'var(--c-btn-ink)', fontSize: 14, fontWeight: 600, cursor: saving ? 'default' : 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
          >
            {isVI ? 'Lưu' : 'Save'}
          </PendingButton>
        </div>
      </div>
    </Sheet>
  )
}
