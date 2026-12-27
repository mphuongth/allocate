'use client'

import { useId, useState } from 'react'
import DialogShell from '@/components/ui/DialogShell'
import PendingButton from '@/components/ui/PendingButton'
import DateInput from '@/components/ui/DateInput'
import { SHEET_FILL } from '@/components/ui/sheetFill'
import { ghostBtn, inputStyle, labelStyle, primaryBtn, type PlanningVariant } from './planningManagerShell'
import { ymText } from './recurringPieces'
import { earliestStop, type RecurringEntry } from '@/features/planning/recurringList'
import { shiftYm } from '@/lib/recurringPeriods'

export type OffAction = 'pause' | 'end' | 'resume'

/** Pause, end or take up again one recurring item, from a month the user picks. */
export default function RecurringOffDialog({ action, item, isVI, viewedMonth, variant, onDone, onClose }: {
  action: OffAction
  item: RecurringEntry
  isVI: boolean
  viewedMonth: string
  variant: PlanningVariant
  onDone: (message: string) => void
  onClose: () => void
}) {
  const titleId = useId()
  const min = action === 'resume' ? '' : item.lastRecorded ? shiftYm(item.lastRecorded, 1) : item.kind === 'saving' && action === 'end' && item.from ? shiftYm(item.from, 1) : ''
  const [month, setMonth] = useState(() => action === 'resume'
    ? (item.until && shiftYm(item.until, 1) > viewedMonth ? shiftYm(item.until, 1) : viewedMonth)
    : (earliestStop(item, viewedMonth) > min ? earliestStop(item, viewedMonth) : min))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const title = {
    pause: isVI ? 'Tạm dừng khoản định kỳ' : 'Pause this recurring item',
    end: isVI ? 'Kết thúc khoản định kỳ' : 'End this recurring item',
    resume: isVI ? 'Tiếp tục khoản định kỳ' : 'Resume this recurring item',
  }[action]
  const label = {
    pause: isVI ? 'Tạm dừng từ tháng' : 'Pause from',
    end: isVI ? 'Kết thúc từ tháng' : 'End from',
    resume: isVI ? 'Tiếp tục từ tháng' : 'Resume from',
  }[action]
  const confirm = { pause: isVI ? 'Tạm dừng' : 'Pause', end: isVI ? 'Kết thúc' : 'End', resume: isVI ? 'Tiếp tục' : 'Resume' }[action]
  const tooEarly = !!month && !!min && month < min
  const effect = !month ? '' : action === 'resume'
    ? (isVI ? `Khoản này có lại trong kế hoạch từ ${ymText(month)}. Các tháng đã nghỉ trước đó vẫn để trống.` : `Back in the plan from ${ymText(month)}. The months it was off before that stay empty.`)
    : (isVI ? `Tháng cuối trong kế hoạch: ${ymText(shiftYm(month, -1))}. ${action === 'pause' ? 'Bạn tiếp tục lại lúc nào cũng được.' : 'Từ đó về sau không còn trong kế hoạch.'}`
      : `Last month in the plan: ${ymText(shiftYm(month, -1))}. ${action === 'pause' ? 'You can resume it at any time.' : 'After that it is no longer planned.'}`)

  async function save() {
    if (!month || tooEarly) return
    setSaving(true)
    setError('')
    const res = await fetch('/api/v1/recurring-off', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, from_month: month, ...(item.kind === 'saving' ? { saving_id: item.id } : { fund_id: item.id }) }),
    }).catch(() => null)
    setSaving(false)
    if (res?.ok) {
      onDone({
        pause: isVI ? `Đã tạm dừng ${item.name} từ ${ymText(month)}` : `${item.name} paused from ${ymText(month)}`,
        end: isVI ? `${item.name} kết thúc từ ${ymText(month)}` : `${item.name} ends from ${ymText(month)}`,
        resume: isVI ? `${item.name} tiếp tục từ ${ymText(month)}` : `${item.name} resumes from ${ymText(month)}`,
      }[action])
      return
    }
    const body = await res?.json().catch(() => null)
    setError(body?.code === 'month_recorded'
      ? (isVI ? `Tháng ${ymText(body.last_recorded_month)} đã ghi nhận tiền. Chọn tháng sau đó.` : `Money is recorded for ${ymText(body.last_recorded_month)}. Choose a later month.`)
      : (isVI ? 'Chưa lưu được. Vui lòng thử lại.' : 'Not saved. Please try again.'))
  }

  const sheet = variant === 'sheet'
  return (
    <DialogShell
      onClose={onClose} dismissOnClickAway={!saving} labelledBy={titleId}
      overlayStyle={{ zIndex: 300, ...(sheet ? { alignItems: 'flex-end' } : { padding: 24 }) }}
      panelStyle={{
        width: '100%', maxWidth: sheet ? undefined : 400, maxHeight: '92dvh', overflowY: 'auto', boxSizing: 'border-box', background: 'var(--c-card)',
        borderRadius: sheet ? '16px 16px 0 0' : 14, padding: sheet ? '20px 16px 28px' : 20, boxShadow: sheet ? SHEET_FILL : undefined, display: 'grid', gap: 14,
      }}
    >
      <div>
        <h3 id={titleId} style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>{title}</h3>
        <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--c-muted)', overflowWrap: 'anywhere' }}>{item.name}</p>
      </div>
      <div>
        <label htmlFor={`${titleId}-month`} style={labelStyle}>{label}</label>
        <DateInput id={`${titleId}-month`} data-testid="rs-off-month" type="month" min={min || undefined} value={month} onChange={(e) => setMonth(e.target.value)} style={{ ...inputStyle, minWidth: 0 }} />
        <p role="status" style={{ margin: '6px 0 0', fontSize: 12, lineHeight: 1.5, color: tooEarly ? 'var(--c-neg)' : 'var(--c-muted)' }}>
          {tooEarly ? (isVI ? `Sớm nhất là ${ymText(min)}.` : `${ymText(min)} at the earliest.`) : effect}
        </p>
      </div>
      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>
        {isVI ? 'Giao dịch, sổ tiết kiệm và tiến độ đã ghi nhận đều giữ nguyên.' : 'Recorded transactions, deposits and progress all stay.'}
        {action === 'pause' && item.kind === 'dca' && item.stops?.kind === 'ended' && (isVI ? ' Tháng cuối đã đặt trước đó sẽ được bỏ.' : ' The last month set earlier is dropped.')}
      </p>
      {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: 'var(--c-neg)' }}>{error}</p>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={onClose} style={ghostBtn}>{isVI ? 'Hủy' : 'Cancel'}</button>
        <PendingButton pending={saving} pendingLabel={isVI ? 'Đang lưu...' : 'Saving...'} data-testid="rs-off-save" disabled={!month || tooEarly} onClick={save} style={{ ...primaryBtn, opacity: !month || tooEarly ? 0.6 : 1 }}>{confirm}</PendingButton>
      </div>
    </DialogShell>
  )
}
