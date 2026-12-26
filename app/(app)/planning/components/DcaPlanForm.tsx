'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { formatIntVN, parseIntVN } from '@/lib/numberFormat'
import { todayIso } from '@/lib/dates'
import PendingButton from '@/components/ui/PendingButton'
import AmountScopeField from './AmountScopeField'
import { PeriodFields, ymText } from './recurringPieces'
import { ghostBtn, inputStyle, labelStyle, primaryBtn } from './planningManagerShell'
import type { Goal } from '@/features/planning/contracts'
import type { DcaRow, RecurringEntry } from '@/features/planning/recurringList'

/** The form for one fund's DCA, new or changed. */
export default function DcaPlanForm({ goals, funds, editing, goalId, viewedMonth, onToast, onSaved, onCancel }: {
  goals: Goal[]
  /** Every fund the user has; a new DCA is for one without. */
  funds: DcaRow[]
  editing: { fund: DcaRow; entry: RecurringEntry } | null
  /** A new DCA for this goal. */
  goalId?: string
  viewedMonth: string
  onToast?: (msg: string) => void
  onSaved: () => void
  onCancel: () => void
}) {
  const isVI = useLocale() === 'vi'
  const thisMonth = todayIso().slice(0, 7)
  const free = funds.filter((f) => !f.is_dca)
  const [form, setForm] = useState(() => ({
    goal: editing ? editing.fund.dca_goal_id ?? '' : goalId ?? '',
    fund: editing?.fund.id ?? '',
    amount: editing ? String(editing.fund.dca_monthly_amount_vnd ?? '') : '',
    from: editing ? editing.entry.from ?? '' : viewedMonth > thisMonth ? viewedMonth : thisMonth,
    to: editing?.entry.stops?.kind === 'ended' || editing?.entry.state === 'ended' ? editing.entry.until ?? '' : '',
  }))
  const [firstTo] = useState(form.to)
  const [scope, setScope] = useState<'from' | 'all'>('from')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const oldAmount = editing?.fund.dca_monthly_amount_vnd ?? 0
  const amountChanged = !!editing && Number(form.amount) > 0 && Number(form.amount) !== oldAmount
  const canKeepEarlier = amountChanged && (!form.from || form.from < viewedMonth) && (!form.to || form.to >= viewedMonth)

  async function save() {
    if (!form.fund) return setError(isVI ? 'Cần chọn quỹ' : 'Choose a fund')
    if (!(Number(form.amount) > 0)) return setError(isVI ? 'Cần nhập số tiền' : 'Amount is required')
    if (!editing && !form.from) return setError(isVI ? 'Cần chọn tháng bắt đầu' : 'Choose the first month')
    if (form.from && form.to && form.to < form.from) return setError(isVI ? 'Tháng cuối cùng phải từ tháng bắt đầu trở đi' : 'The last month must not be before the first')
    setError('')
    setSaving(true)
    const res = await fetch(`/api/v1/dca-plans/${form.fund}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount_vnd: Number(form.amount),
        goal_id: form.goal || null,
        from_month: editing ? (canKeepEarlier && scope === 'from' ? viewedMonth : null) : form.from,
        // Left out when untouched: what is there, a pause included, stays.
        ...(form.to !== firstTo && { to_month: form.to || null }),
      }),
    }).catch(() => null)
    setSaving(false)
    if (!res?.ok) {
      const body = await res?.json().catch(() => null)
      return setError(body?.error || (isVI ? 'Chưa lưu được. Vui lòng thử lại.' : 'Not saved. Please try again.'))
    }
    onToast?.(editing ? (isVI ? 'Đã cập nhật' : 'Updated') : (isVI ? 'Đã thêm khoản định kỳ' : 'Recurring item added'))
    onSaved()
  }

  if (!editing && free.length === 0) {
    return (
      <div style={{ display: 'grid', gap: 12, fontSize: 13, lineHeight: 1.5, color: 'var(--c-muted)' }}>
        <p style={{ margin: 0 }}>{funds.length === 0
          ? (isVI ? 'Bạn chưa có quỹ nào. Thêm quỹ trước, rồi đặt DCA cho quỹ đó.' : 'You have no funds yet. Add one first, then set up its DCA.')
          : (isVI ? 'Mọi quỹ của bạn đã có DCA. Muốn DCA quỹ khác thì thêm quỹ đó trước.' : 'All your funds already have a DCA. For another fund, add that fund first.')}</p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" onClick={onCancel} style={ghostBtn}>{isVI ? 'Quay lại' : 'Back'}</button>
          <Link href="/funds" style={{ ...primaryBtn, textDecoration: 'none' }}>{isVI ? 'Thêm quỹ' : 'Add a fund'}</Link>
        </div>
      </div>
    )
  }

  const select = { ...inputStyle, appearance: 'none', cursor: 'pointer' } as const
  return (
    <div data-testid="dca-plan-form" style={{ display: 'grid', gap: 14 }}>
      {error && <p role="alert" style={{ color: 'var(--c-neg)', fontSize: 13, margin: 0 }}>{error}</p>}
      <div>
        <label htmlFor="dca-goal" style={labelStyle}>{isVI ? 'Mục tiêu' : 'Goal'}</label>
        <select id="dca-goal" value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} style={select}>
          {goals.map((g) => <option key={g.goal_id} value={g.goal_id}>{g.goal_name}</option>)}
          <option value="">{isVI ? 'Chưa phân bổ (đầu tư chung)' : 'Unallocated (general)'}</option>
        </select>
      </div>
      <div>
        <label htmlFor="dca-fund" style={labelStyle}>{isVI ? 'Quỹ' : 'Fund'}</label>
        {editing ? <p id="dca-fund" style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{editing.fund.name}</p> : (
          <select id="dca-fund" value={form.fund} onChange={(e) => setForm({ ...form, fund: e.target.value })} style={select}>
            <option value="" disabled>{isVI ? 'Chọn quỹ' : 'Choose a fund'}</option>
            {free.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        )}
      </div>
      <div>
        <label htmlFor="dca-amount" style={labelStyle}>{isVI ? 'Số tiền hàng tháng (VND)' : 'Monthly amount (VND)'}</label>
        <input id="dca-amount" type="text" inputMode="numeric" placeholder="0" value={formatIntVN(form.amount)}
          onChange={(e) => setForm({ ...form, amount: parseIntVN(e.target.value) })} style={{ ...inputStyle, fontVariantNumeric: 'tabular-nums' }} />
      </div>
      {amountChanged && (
        <AmountScopeField isVI={isVI} viewedMonth={viewedMonth} oldAmount={oldAmount} from={form.from} to={form.to}
          scope={canKeepEarlier && scope === 'from' ? 'from' : 'all'} onScopeChange={canKeepEarlier ? setScope : null} />
      )}
      <PeriodFields
        idPrefix="dca" isVI={isVI} viewedMonth={viewedMonth} from={form.from} to={form.to}
        onChange={({ from, to }) => setForm({ ...form, from, to })}
        fromNote={editing ? (form.from ? (isVI ? `Bắt đầu từ ${ymText(form.from)}` : `Started in ${ymText(form.from)}`) : (isVI ? 'Không ghi tháng bắt đầu' : 'No first month on record')) : undefined}
      />
      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.45, color: 'var(--c-muted)' }}>
        {isVI ? 'Mua xong, bấm “Ghi nhận đã mua” ở trang Kế hoạch để nhập giá và số chứng chỉ quỹ.' : 'Once you have bought, press “Record buy” on the Planning page to enter the price and units.'}
      </p>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={onCancel} style={ghostBtn}>{isVI ? 'Hủy' : 'Cancel'}</button>
        <PendingButton pending={saving} pendingLabel={isVI ? 'Đang lưu...' : 'Saving...'} data-testid="dca-save" onClick={save} style={primaryBtn}>{isVI ? 'Lưu' : 'Save'}</PendingButton>
      </div>
    </div>
  )
}
