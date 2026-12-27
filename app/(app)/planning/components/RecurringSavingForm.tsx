'use client'

import { useState, useEffect } from 'react'
import { fmtIsoDate } from '@/app/assets/components/debtShared'
import { useTranslations, useLocale } from 'next-intl'
import { formatIntVN, parseIntVN } from '@/lib/numberFormat'
import AmountScopeField from './AmountScopeField'
import { PeriodFields } from './recurringPieces'
import PendingButton from '@/components/ui/PendingButton'
import { ghostBtn, inputStyle, labelStyle, primaryBtn, toMonthInput } from './planningManagerShell'
import type { Goal } from '@/features/planning/contracts'
import type { SavingRow } from '@/features/planning/recurringList'
import { todayIso } from '@/lib/dates'
import { newRecurringSaving, postRecurringSaving, recurringSavingBody } from '@/features/planning/recurringSaving'

// A deposit a recurring saving can be hard-linked to. Either a single TERM
// deposit (folded in when it matures — the combine flow) or an accumulating BOOK
// (topped up each month — auto top-up). For a book the target is its anchor row
// (deposit_group_id = transaction_id); non-anchor tranches aren't link targets.
export interface LinkTarget {
  transaction_id: string
  goal_id: string | null
  notes: string | null
  expiry_date: string | null
  kind: 'term' | 'book'
}

/** The deposits a saving can be linked to; empty while loading or when unreadable. */
export function useLinkTargets(): LinkTarget[] {
  const [deposits, setDeposits] = useState<LinkTarget[]>([])
  useEffect(() => {
    fetch('/api/v1/investment-transactions?asset_type=bank&limit=200')
      .then((r) => (r.ok ? r.json() : { transactions: [] }))
      .then((data: { transactions?: Array<LinkTarget & { interest_rate: number | null; transaction_type: string; deposit_group_id: string | null }> }) => {
        setDeposits((data.transactions ?? [])
          .filter((t) => t.transaction_type === 'investment' && t.interest_rate != null && !!t.expiry_date)
          // Term deposit (ungrouped) or a book anchor (group = its own id); drop tranches.
          .filter((t) => t.deposit_group_id == null || t.deposit_group_id === t.transaction_id)
          .map((t) => ({
            transaction_id: t.transaction_id, goal_id: t.goal_id, notes: t.notes, expiry_date: t.expiry_date,
            kind: t.deposit_group_id != null ? 'book' as const : 'term' as const,
          })))
      })
      .catch(() => {})
  }, [])
  return deposits
}

interface Props {
  goals: Goal[]
  /** The saving to change; none: a new one. */
  editing?: SavingRow | null
  /** A new saving for this goal, filled in with its name (#913). */
  goal?: Goal
  /** The month the page shows (YYYY-MM): where an amount edit starts by default. */
  viewedMonth: string
  deposits: LinkTarget[]
  onToast?: (msg: string) => void
  /** Saved; the row as stored, when the server sent it back. */
  onSaved: (row: SavingRow | null) => void
  onCancel: () => void
}

/** The form for one recurring saving, new or changed. */
export default function RecurringSavingForm({ goals, editing = null, goal, viewedMonth, deposits, onToast, onSaved, onCancel }: Props) {
  const tc = useTranslations('common')
  const isVI = useLocale() === 'vi'
  const thisMonth = todayIso().slice(0, 7)

  const [form, setForm] = useState(() => editing ? {
    name: editing.name,
    product: editing.product ?? '',
    goal_id: editing.goal_id ?? '',
    amount_vnd: String(editing.amount_vnd),
    effective_from: toMonthInput(editing.effective_from),
    effective_to: toMonthInput(editing.effective_to),
    linked_deposit_tx_id: editing.linked_deposit_tx_id ?? '',
  } : { ...newRecurringSaving(goal), effective_from: viewedMonth > thisMonth ? viewedMonth : thisMonth })
  const [formError, setFormError] = useState('')
  const [amountScope, setAmountScope] = useState<'from' | 'all'>('from')
  const [saving, setSaving] = useState(false)

  const unallocatedLabel = isVI ? 'Chưa phân bổ (đầu tư chung)' : 'Unallocated (general)'

  // The name and the bank come from the book it goes into, unless already typed.
  const unnamed = !form.name.trim() || (!editing && form.name === goal?.goal_name)
  function link(id: string) {
    const book = deposits.find((d) => d.transaction_id === id)?.notes?.trim()
    setForm((f) => ({
      ...f, linked_deposit_tx_id: id,
      name: !unnamed || !book ? f.name : (isVI ? `Gửi tiết kiệm ${book}` : `${book} savings`),
      product: f.product.trim() || !book ? f.product : book.slice(0, 255),
    }))
  }

  // A new amount starts in the month on screen unless told to replace every one
  // (#905). There is only a choice when the saving runs on both sides of that month.
  const amountChanged = !!editing && Number(form.amount_vnd) > 0 && Number(form.amount_vnd) !== editing.amount_vnd
  const startsEarlier = !form.effective_from || form.effective_from < viewedMonth
  const stillRuns = !form.effective_to || form.effective_to >= viewedMonth
  const canKeepEarlier = amountChanged && startsEarlier && stillRuns
  const fromViewed = canKeepEarlier && amountScope === 'from'

  // Starts before this month, by choice or by clearing the field: said before it is saved.
  const retroactive = (!form.effective_from || form.effective_from < thisMonth)
    && !(editing && form.effective_from === toMonthInput(editing.effective_from))

  async function handleSave() {
    setFormError('')
    if (!form.name.trim()) { setFormError(isVI ? 'Cần nhập tên' : 'Name is required'); return }
    if (!form.amount_vnd || Number(form.amount_vnd) <= 0) { setFormError(isVI ? 'Cần nhập số tiền' : 'Amount is required'); return }

    setSaving(true)
    try {
      const res = editing
        ? await fetch(`/api/v1/recurring-savings/${editing.saving_id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...recurringSavingBody(form), ...(fromViewed && { amount_from: viewedMonth }) }),
        })
        : await postRecurringSaving(form)
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({ error: '' }))
        setFormError(error || tc('error'))
        return
      }
      onToast?.(editing ? (isVI ? 'Đã cập nhật' : 'Updated') : (isVI ? 'Đã thêm khoản định kỳ' : 'Recurring saving added'))
      const row = await res.json().catch(() => null)
      onSaved(row?.saving_id ? row : null)
    } catch {
      setFormError(tc('error'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div data-testid="recurring-saving-form" style={{ display: 'grid', gap: 14 }}>
      {formError && <p style={{ color: 'var(--c-neg)', fontSize: 13, margin: 0 }}>{formError}</p>}

      <div>
        <label htmlFor="rs-goal" style={labelStyle}>{isVI ? 'Mục tiêu' : 'Goal'}</label>
        <select
          id="rs-goal"
          data-testid="rs-goal"
          value={form.goal_id}
          onChange={(e) => setForm({ ...form, goal_id: e.target.value, linked_deposit_tx_id: '' })}
          style={{ ...inputStyle, appearance: 'none', cursor: 'pointer' }}
        >
          {goals.map((g) => <option key={g.goal_id} value={g.goal_id}>{g.goal_name}</option>)}
          <option value="">{unallocatedLabel}</option>
        </select>
      </div>

      {(() => {
        // Deposits in the same goal as this recurring — the only valid link
        // targets. Hidden when there are none to link.
        const linkable = deposits.filter((d) => (d.goal_id ?? null) === (form.goal_id || null))
        if (linkable.length === 0) return null
        const selected = linkable.find((d) => d.transaction_id === form.linked_deposit_tx_id)
        const hint = selected?.kind === 'book'
          ? (isVI ? 'Mỗi lần ghi nhận, tiền được nạp thêm vào sổ này.' : 'Each time you record it, the money is added to this book.')
          : selected?.kind === 'term'
            ? (isVI ? 'Tiền để dành riêng đến khi sổ đáo hạn, rồi gộp vào sổ này khi bạn tái tục.' : 'The money is set aside until this deposit matures, then folded in when you renew it.')
            : (isVI ? 'Mỗi lần ghi nhận là một khoản gửi mới.' : 'Each time you record it is a new deposit.')
        const options = (kind: LinkTarget['kind']) => linkable.filter((d) => d.kind === kind).map((d) => (
          <option key={d.transaction_id} value={d.transaction_id}>
            {(d.notes || (isVI ? 'Sổ ngân hàng' : 'Bank deposit')) + (d.expiry_date ? ` · ${isVI ? 'đáo hạn' : 'matures'} ${fmtIsoDate(d.expiry_date)}` : '')}
          </option>
        ))
        const books = options('book'), terms = options('term')
        return (
          <div>
            <label htmlFor="rs-deposit" style={labelStyle}>{isVI ? 'Cách gửi' : 'How it is saved'}</label>
            <select
              id="rs-deposit"
              data-testid="rs-deposit"
              value={form.linked_deposit_tx_id}
              onChange={(e) => link(e.target.value)}
              style={{ ...inputStyle, appearance: 'none', cursor: 'pointer' }}
            >
              <option value="">{isVI ? 'Mở khoản gửi mới mỗi lần' : 'A new deposit each time'}</option>
              {books.length > 0 && <optgroup label={isVI ? 'Nạp thêm vào sổ tích luỹ' : 'Add to an accumulating book'}>{books}</optgroup>}
              {terms.length > 0 && <optgroup label={isVI ? 'Để dành, gộp khi sổ đáo hạn' : 'Set aside until a deposit matures'}>{terms}</optgroup>}
            </select>
            <div style={{ fontSize: 12, lineHeight: 1.45, color: 'var(--c-muted)', marginTop: 4 }}>{hint}</div>
          </div>
        )
      })()}

      <div>
        <label htmlFor="rs-name" style={labelStyle}>{isVI ? 'Tên khoản tiết kiệm' : 'Saving name'}</label>
        <input
          id="rs-name"
          data-testid="rs-name"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder={isVI ? 'VD. Tiết kiệm mua nhà' : 'e.g. House savings'}
          style={inputStyle}
        />
      </div>

      <div>
        <label htmlFor="rs-product" style={labelStyle}>{isVI ? 'Ngân hàng / sản phẩm (tuỳ chọn)' : 'Bank / product (optional)'}</label>
        <input
          id="rs-product"
          data-testid="rs-product"
          value={form.product}
          maxLength={255}
          onChange={(e) => setForm({ ...form, product: e.target.value })}
          placeholder={isVI ? 'VD. Techcombank – Tích luỹ' : 'e.g. Techcombank savings'}
          style={inputStyle}
        />
      </div>

      <div>
        <label htmlFor="rs-amount" style={labelStyle}>{isVI ? 'Số tiền hàng tháng (VND)' : 'Monthly amount (VND)'}</label>
        <input
          id="rs-amount"
          data-testid="rs-amount"
          type="text"
          inputMode="numeric"
          value={formatIntVN(form.amount_vnd)}
          onChange={(e) => setForm({ ...form, amount_vnd: parseIntVN(e.target.value) })}
          placeholder="0"
          style={{ ...inputStyle, fontVariantNumeric: 'tabular-nums' }}
        />
      </div>

      {amountChanged && (
        <AmountScopeField
          isVI={isVI} viewedMonth={viewedMonth} oldAmount={editing.amount_vnd}
          from={form.effective_from} to={form.effective_to}
          scope={fromViewed ? 'from' : 'all'} onScopeChange={canKeepEarlier ? setAmountScope : null}
        />
      )}

      <PeriodFields
        idPrefix="rs" isVI={isVI} viewedMonth={viewedMonth}
        from={form.effective_from} to={form.effective_to}
        onChange={({ from, to }) => setForm({ ...form, effective_from: from, effective_to: to })}
      />

      {retroactive && (
        <p role="status" data-testid="rs-retroactive" style={{ margin: 0, padding: '9px 11px', borderRadius: 10, fontSize: 12, lineHeight: 1.5, color: 'var(--c-warn)', background: 'var(--c-warn-tint)' }}>
          {form.effective_from
            ? (isVI
              ? `Áp dụng hồi tố: khoản này cũng vào kế hoạch của các tháng đã qua, từ ${form.effective_from.split('-').reverse().join('/')}. Tiền chỉ được tính khi bạn ghi nhận.`
              : `Retroactive: this also enters the plans of past months, from ${form.effective_from.split('-').reverse().join('/')}. Money counts only once you record it.`)
            : (isVI
              ? 'Áp dụng hồi tố: bỏ trống tháng bắt đầu thì khoản này vào kế hoạch của mọi tháng, kể cả các tháng đã qua. Tiền chỉ được tính khi bạn ghi nhận.'
              : 'Retroactive: with no start month this enters every month’s plan, past ones included. Money counts only once you record it.')}
        </p>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
        <button type="button" onClick={onCancel} style={ghostBtn}>{tc('cancel')}</button>
        {/* Not dimmed while saving: the fill has to stay behind the loader. */}
        <PendingButton pending={saving} pendingLabel={tc('saving')} data-testid="rs-save" onClick={handleSave} style={{ ...primaryBtn, cursor: saving ? 'default' : 'pointer' }}>
          {tc('save')}
        </PendingButton>
      </div>
    </div>
  )
}
