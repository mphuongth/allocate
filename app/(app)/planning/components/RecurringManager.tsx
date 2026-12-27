'use client'

import { useCallback, useEffect, useState } from 'react'
import { useLocale } from 'next-intl'
import { toast } from 'sonner'
import { ChevronLeft, Plus } from 'lucide-react'
import { fmt } from '@/lib/formatters'
import DeleteConfirm from '@/components/ui/DeleteConfirm'
import { inputStyle, ListLoadError, primaryBtn, type PlanningVariant } from './planningManagerShell'
import RecurringSavingForm, { useLinkTargets } from './RecurringSavingForm'
import DcaPlanForm from './DcaPlanForm'
import RecurringOffDialog, { type OffAction } from './RecurringOffDialog'
import { ymText } from './recurringPieces'
import type { RecurringTarget } from './useGoalPlan'
import type { GoalItem } from '@/lib/planning'
import type { Goal } from '@/features/planning/contracts'
import { monthInText } from '@/features/planning/planModel'
import { dcaEntries, recurringTotals, savingEntries, type DcaRow, type RecurringEntry, type RunState, type SavingRow } from '@/features/planning/recurringList'

type Tab = RecurringTarget['tab']
/** The list, or a form: `id` null for a new item. */
type View = { form: false } | { form: true; id: string | null; goalId?: string }

/** From here on a list is long enough to look through by goal or status. */
const FILTER_FROM = 5

/** Every recurring item in one place: savings, and what goes into funds by DCA. */
export default function RecurringManager({ goals, year, month, lines, target, onChange, onToast, variant = 'modal' }: {
  goals: Goal[]
  year: number
  month: number
  /** The items of the month on screen, or null when it has no plan yet. */
  lines: GoalItem[] | null
  target: RecurringTarget
  onChange: () => void
  onToast?: (msg: string) => void
  variant?: PlanningVariant
}) {
  const isVI = useLocale() === 'vi'
  const ym = `${year}-${String(month).padStart(2, '0')}`
  const monthText = monthInText(month, year, isVI)
  const [tab, setTab] = useState<Tab>(target.tab)
  const [view, setView] = useState<View>(target.editId || target.goalId ? { form: true, id: target.editId ?? null, goalId: target.goalId } : { form: false })
  const [data, setData] = useState<{ savings: SavingRow[]; funds: DcaRow[] } | null>(null)
  const [failed, setFailed] = useState(false)
  const [goalFilter, setGoalFilter] = useState('all')
  const [stateFilter, setStateFilter] = useState<'all' | RunState>('all')
  const [off, setOff] = useState<{ action: OffAction; item: RecurringEntry } | null>(null)
  const [resumeId, setResumeId] = useState(target.resumeId)
  const [mistake, setMistake] = useState<RecurringEntry | null>(null)
  const [deleting, setDeleting] = useState(false)
  const deposits = useLinkTargets()

  const load = useCallback(async () => {
    const read = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    const [savings, funds] = await Promise.all([read('/api/v1/recurring-savings?periods=true'), read('/api/v1/dca-plans')])
    if (savings && funds) setData({ savings: savings.savings ?? [], funds: funds.funds ?? [] })
    setFailed(!savings || !funds)
  }, [])
  useEffect(() => { void load() }, [load])

  const changed = () => { onChange(); void load() }
  const entries = data ? { saving: savingEntries(data.savings, ym, lines), dca: dcaEntries(data.funds, ym, lines) } : { saving: [], dca: [] }
  const listed = entries[tab]
  const resuming = !off && resumeId ? listed.find((e) => e.id === resumeId) : undefined
  const acting = off ?? (resuming ? { action: 'resume' as const, item: resuming } : null)
  const stopActing = () => { setOff(null); setResumeId(undefined) }
  const goalName = (e: RecurringEntry) => e.goalId
    ? goals.find((g) => g.goal_id === e.goalId)?.goal_name ?? e.goalName ?? '—'
    : (isVI ? 'Chưa phân bổ' : 'Unallocated')

  async function remove(e: RecurringEntry) {
    setDeleting(true)
    const res = await fetch(e.kind === 'saving' ? `/api/v1/recurring-savings/${e.id}` : `/api/v1/dca-plans/${e.id}`, { method: 'DELETE' }).catch(() => null)
    setDeleting(false)
    if (!res?.ok) { toast.error(isVI ? 'Không thể xoá, vui lòng thử lại' : "Couldn't delete — please try again"); return }
    setMistake(null)
    onToast?.(isVI ? 'Đã xoá khoản' : 'Item deleted')
    changed()
  }

  const loadError = failed && (
    <ListLoadError isVI={isVI} retryLabel={isVI ? 'Thử lại' : 'Try again'} onRetry={() => { setFailed(false); void load() }} />
  )
  const loading = <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: 13, color: 'var(--c-muted)' }}>{isVI ? 'Đang tải…' : 'Loading…'}</div>

  // ─── Form ───────────────────────────────────────────────────────────────────

  if (view.form) {
    const back = () => setView({ form: false })
    const saving = data?.savings.find((s) => s.saving_id === view.id)
    const fund = data?.funds.find((f) => f.id === view.id)
    const fundEntry = entries.dca.find((e) => e.id === view.id)
    const ready = data && (!view.id || (tab === 'saving' ? saving : fund && fundEntry))
    const saved = () => { back(); changed() }
    return (
      <div data-testid="recurring-saving-manager" style={{ display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button type="button" onClick={back} aria-label={isVI ? 'Về danh sách' : 'Back to list'}
            style={{ minWidth: 40, minHeight: 40, marginLeft: -10, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--c-muted)', background: 'transparent', border: 'none', cursor: 'pointer' }}>
            <ChevronLeft size={18} />
          </button>
          <h4 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>{view.id ? (isVI ? 'Sửa khoản định kỳ' : 'Edit recurring item') : (isVI ? 'Thêm khoản định kỳ' : 'Add recurring item')}</h4>
        </div>
        {/* A new item for a goal can be either kind. */}
        {!view.id && <Tabs tab={tab} onTab={setTab} isVI={isVI} />}
        {loadError || (!data ? loading : !ready ? (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--c-muted)' }}>{isVI ? 'Khoản này không còn nữa.' : 'This item is no longer there.'}</p>
        ) : tab === 'saving' ? (
          <RecurringSavingForm
            goals={goals} editing={saving} goal={goals.find((g) => g.goal_id === view.goalId)} viewedMonth={ym} deposits={deposits} onToast={onToast}
            // The row shows now: the list on hand predates it, and its reload may fail.
            onSaved={(row) => { if (row) setData((d) => d && { ...d, savings: [...d.savings.filter((s) => s.saving_id !== row.saving_id), { ...d.savings.find((s) => s.saving_id === row.saving_id), ...row }] }); saved() }}
            onCancel={back}
          />
        ) : (
          <DcaPlanForm goals={goals} funds={data.funds} editing={fund && fundEntry ? { fund, entry: fundEntry } : null} goalId={view.goalId} viewedMonth={ym} onToast={onToast} onSaved={saved} onCancel={back} />
        ))}
      </div>
    )
  }

  // ─── List ───────────────────────────────────────────────────────────────────

  const filterable = listed.length >= FILTER_FROM
  const shown = filterable
    ? listed.filter((e) => (goalFilter === 'all' || (e.goalId ?? '') === goalFilter) && (stateFilter === 'all' || e.state === stateFilter))
    : listed
  const totals = recurringTotals(listed)
  const stateText = (s: RunState) => ({
    active: isVI ? 'Đang hoạt động' : 'Active',
    upcoming: isVI ? 'Chưa bắt đầu' : 'Not started',
    paused: isVI ? 'Đang tạm dừng' : 'Paused',
    ended: isVI ? 'Đã kết thúc' : 'Ended',
  }[s])

  return (
    <div data-testid="recurring-saving-manager" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 12 }}>
      <Tabs tab={tab} onTab={(t) => { setTab(t); setGoalFilter('all'); setStateFilter('all') }} isVI={isVI} />

      {loadError || (!data ? loading : listed.length === 0 ? (
        <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: 13, color: 'var(--c-muted)', border: '1px dashed var(--c-line-strong)', borderRadius: 10 }}>
          {tab === 'saving' ? (isVI ? 'Chưa có khoản tiết kiệm định kỳ.' : 'No recurring savings yet.') : (isVI ? 'Chưa có quỹ nào được đặt DCA.' : 'No fund has a DCA yet.')}
        </div>
      ) : (
        <>
          <dl data-testid="rs-totals" style={{ margin: 0, padding: '10px 12px', borderRadius: 10, background: 'var(--c-card-2)', display: 'grid', gap: 4, fontSize: 13 }}>
            {[
              { l: isVI ? 'Tổng mức mặc định' : 'Total by default', v: `${fmt(totals.base)}/${isVI ? 'tháng' : 'mo'}` },
              { l: isVI ? `Kế hoạch ${monthText}` : `Planned for ${monthText}`, v: fmt(totals.planned) },
            ].map((r) => (
              <div key={r.l} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0 12px' }}>
                <dt style={{ color: 'var(--c-muted)' }}>{r.l}</dt>
                <dd style={{ margin: 0, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{r.v}</dd>
              </div>
            ))}
          </dl>

          {filterable && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 8 }}>
              <select aria-label={isVI ? 'Lọc theo mục tiêu' : 'Filter by goal'} value={goalFilter} onChange={(e) => setGoalFilter(e.target.value)} style={inputStyle}>
                <option value="all">{isVI ? 'Mọi mục tiêu' : 'All goals'}</option>
                {[...new Map(listed.map((e) => [e.goalId ?? '', goalName(e)]))].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
              <select aria-label={isVI ? 'Lọc theo trạng thái' : 'Filter by status'} value={stateFilter} onChange={(e) => setStateFilter(e.target.value as RunState | 'all')} style={inputStyle}>
                <option value="all">{isVI ? 'Mọi trạng thái' : 'Any status'}</option>
                {(['active', 'upcoming', 'paused', 'ended'] as const).map((s) => <option key={s} value={s}>{stateText(s)}</option>)}
              </select>
            </div>
          )}

          <div style={{ display: 'grid', gap: 8 }}>
            {shown.length === 0 && <p style={{ margin: 0, padding: 12, textAlign: 'center', fontSize: 13, color: 'var(--c-muted)' }}>{isVI ? 'Không có khoản nào khớp bộ lọc.' : 'Nothing matches the filter.'}</p>}
            {shown.map((e) => {
              const s = e.kind === 'saving' ? data.savings.find((x) => x.saving_id === e.id) : undefined
              const book = s?.linked_deposit_tx_id ? deposits.find((d) => d.transaction_id === s.linked_deposit_tx_id) : undefined
              const into = book
                ? (book.kind === 'book' ? (isVI ? `nạp vào sổ ${book.notes ?? ''}` : `into ${book.notes ?? 'a book'}`) : (isVI ? `gộp khi sổ ${book.notes ?? ''} đáo hạn` : `folded into ${book.notes ?? 'a deposit'} at maturity`))
                : null
              const rows = [
                { l: isVI ? 'Mục tiêu' : 'Goal', v: goalName(e) },
                (s?.product || into) && { l: isVI ? 'Nơi gửi' : 'Saved in', v: [s?.product, into].filter(Boolean).join(' · ') },
                { l: isVI ? 'Mặc định' : 'Default', v: `${fmt(e.base)}/${isVI ? 'tháng' : 'mo'}${e.coming ? (isVI ? `, từ ${ymText(e.coming.from)} là ${fmt(e.coming.amount)}` : `, ${fmt(e.coming.amount)} from ${ymText(e.coming.from)}`) : ''}` },
                e.state === 'active' && e.planned !== e.base && { l: monthText[0].toUpperCase() + monthText.slice(1), v: e.planned > 0 ? fmt(e.planned) : (isVI ? 'Bỏ qua' : 'Skipped') },
                { l: isVI ? 'Thời gian' : 'Runs', v: `${e.from ? (isVI ? `Từ ${ymText(e.from)}` : `From ${ymText(e.from)}`) : (isVI ? 'Mọi tháng' : 'Every month')}${e.until ? (isVI ? ` đến ${ymText(e.until)}` : ` to ${ymText(e.until)}`) : e.from ? (isVI ? ', không thời hạn' : ', no end') : ''}` },
              ].filter((r): r is { l: string; v: string } => !!r)
              const act = (label: string, onClick: () => void, extra?: { testId?: string; color?: string }) => (
                <button type="button" className="cn-btn ghost" data-testid={extra?.testId} onClick={onClick}
                  aria-label={`${label}: ${e.name}`}
                  style={{ minHeight: 40, padding: '0 10px', fontSize: 12, fontWeight: 600, color: extra?.color ?? 'var(--c-navy)' }}>{label}</button>
              )
              return (
                <section key={e.id} aria-label={e.name} data-testid={`rs-row-${e.id}`} style={{ padding: '12px 12px 4px', borderRadius: 10, border: '1px solid var(--c-line)', background: 'var(--c-card)' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '2px 10px' }}>
                    <span style={{ fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere' }}>{e.name}</span>
                    <span data-testid="rs-state" style={{ fontSize: 12, fontWeight: 600, color: e.state === 'active' ? 'var(--c-pos)' : e.state === 'paused' ? 'var(--c-ink-2)' : 'var(--c-muted)' }}>
                      {stateText(e.state)}
                      {e.stops && (isVI ? `, ${e.stops.kind === 'paused' ? 'tạm dừng' : 'kết thúc'} từ ${ymText(e.stops.from)}` : `, ${e.stops.kind === 'paused' ? 'pauses' : 'ends'} from ${ymText(e.stops.from)}`)}
                    </span>
                  </div>
                  <dl style={{ margin: '6px 0 4px', display: 'grid', gridTemplateColumns: 'auto minmax(0,1fr)', gap: '2px 12px', fontSize: 12, lineHeight: 1.5 }}>
                    {rows.map((r) => (
                      <div key={r.l} style={{ display: 'contents' }}>
                        <dt style={{ color: 'var(--c-muted)' }}>{r.l}</dt>
                        <dd style={{ margin: 0, overflowWrap: 'anywhere', fontVariantNumeric: 'tabular-nums' }}>{r.v}</dd>
                      </div>
                    ))}
                  </dl>
                  <div style={{ display: 'flex', flexWrap: 'wrap', marginLeft: -10 }}>
                    {act(isVI ? 'Sửa định kỳ' : 'Edit', () => setView({ form: true, id: e.id }), { testId: 'rs-edit' })}
                    {(e.state === 'paused' || e.state === 'ended' || e.stops?.kind === 'paused') && act(isVI ? 'Tiếp tục' : 'Resume', () => setOff({ action: 'resume', item: e }))}
                    {(e.state === 'active' || e.state === 'upcoming') && e.stops?.kind !== 'paused' && act(isVI ? 'Tạm dừng' : 'Pause', () => setOff({ action: 'pause', item: e }))}
                    {e.state !== 'ended' && act(isVI ? 'Kết thúc' : 'End', () => setOff({ action: 'end', item: e }))}
                    {!e.lastRecorded && act(isVI ? 'Xóa khoản tạo nhầm' : 'Delete (made by mistake)', () => setMistake(e), { testId: 'rs-delete', color: 'var(--c-neg)' })}
                  </div>
                </section>
              )
            })}
          </div>
        </>
      ))}

      <button type="button" data-testid="rs-add" onClick={() => setView({ form: true, id: null })}
        style={{ ...primaryBtn, gap: 6, minHeight: 44 }}>
        <Plus size={15} strokeWidth={2.4} />{isVI ? 'Thêm khoản định kỳ' : 'Add recurring item'}
      </button>

      {acting && (
        <RecurringOffDialog
          action={acting.action} item={acting.item} isVI={isVI} viewedMonth={ym} variant={variant}
          onClose={stopActing}
          onDone={(msg) => { stopActing(); onToast?.(msg); changed() }}
        />
      )}
      {mistake && (
        <DeleteConfirm
          variant={variant} testIdPrefix="rs"
          title={isVI ? 'Xóa khoản tạo nhầm?' : 'Delete this recurring item?'}
          description={mistake.name}
          extra={<p style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
            {isVI ? 'Khoản này biến khỏi kế hoạch của mọi tháng. Chưa có giao dịch nào được ghi nhận cho nó. Nếu chỉ muốn ngừng góp, hãy chọn “Kết thúc”.' : 'It leaves the plan of every month. No transaction is recorded for it. To only stop putting money in, choose “End”.'}
          </p>}
          cancelLabel={isVI ? 'Hủy' : 'Cancel'} confirmLabel={isVI ? 'Xóa' : 'Delete'} deletingLabel={isVI ? 'Đang xóa...' : 'Deleting...'}
          deleting={deleting} onCancel={() => setMistake(null)} onConfirm={() => remove(mistake)}
        />
      )}
    </div>
  )
}

function Tabs({ tab, onTab, isVI }: { tab: Tab; onTab: (t: Tab) => void; isVI: boolean }) {
  return (
    <div role="tablist" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3, padding: 3, borderRadius: 10, background: 'var(--c-card-2)', border: '1px solid var(--c-line)' }}>
      {([['saving', isVI ? 'Tiết kiệm' : 'Savings'], ['dca', isVI ? 'Đầu tư (DCA)' : 'Investing (DCA)']] as const).map(([t, label]) => (
        <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => onTab(t)}
          style={{ minHeight: 38, border: 'none', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, background: tab === t ? 'var(--c-card)' : 'transparent', color: tab === t ? 'var(--c-ink)' : 'var(--c-muted)', boxShadow: tab === t ? '0 1px 2px rgba(15,23,42,0.12)' : 'none' }}>
          {label}
        </button>
      ))}
    </div>
  )
}
