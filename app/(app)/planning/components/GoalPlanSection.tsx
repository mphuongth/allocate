'use client'

import { useId, useRef, useState } from 'react'
import { ArrowUpDown, ChevronDown, ChevronUp, History, MoreHorizontal, PiggyBank, Plus, RefreshCw, Target, X } from 'lucide-react'
import TermHint from '@/components/ui/TermHint'
import { useCloseOnScroll } from '@/components/ui/useDialogA11y'
import { fmt } from '@/lib/formatters'
import type { GoalItem, GoalRow } from '@/lib/planning'
import type { Goal } from '@/features/planning/contracts'
import { lineAction, lineActionLabel, lineState, lineStatusLabel, percentText, type GoalPlan, type LineState, type LineStatus } from '@/features/planning/goalPlan'
import { EditIcon } from './planningIcons'
import { LinkLostBadge } from './LinkLostBadge'

// The plan by goal, once for both layouts: every goal is one row with the same
// figures (planned, in, missing, share), and opens into its lines. The two layouts
// differ in how the row is laid out, never in what it says or offers.

export interface GoalPlanHandlers {
  /** Record money for a line: the first time, what is missing, or more. */
  record: (goal: GoalRow, item: GoalItem) => void
  /** Money for the goal that no line planned. */
  contribute: (goal: GoalRow) => void
  /** The line's transactions of the month on screen. */
  transactions: (item: GoalItem) => void
  /** …and of every month. */
  history: (item: GoalItem) => void
  /** This month's own amount. */
  adjust: (item: GoalItem) => void
  /** The recurring amount. */
  editPlan: (item: GoalItem) => void
  restoreAmount: (item: GoalItem) => void
  skip: (item: GoalItem) => void
  /** Take up a paused item again. */
  resume: (item: GoalItem) => void
  /** Plan a skipped month again. */
  include: (item: GoalItem) => void
  park: (goal: GoalRow, item: GoalItem) => void
  unpark: (goal: GoalRow, item: GoalItem) => void
  /** Start a recurring plan for a goal that has none. */
  setUp: (goal: Goal) => void
}

interface Shared { desktop: boolean; isVI: boolean; when: string; h: GoalPlanHandlers }

const TONE: Record<LineStatus, { color: string; background: string }> = {
  none: { color: 'var(--c-ink-2)', background: 'var(--c-card-2)' },
  upcoming: { color: 'var(--c-ink-2)', background: 'var(--c-card-2)' },
  partial: { color: 'var(--c-warn)', background: 'var(--c-warn-tint)' },
  full: { color: 'var(--c-pos)', background: 'var(--c-pos-tint)' },
  over: { color: 'var(--c-navy)', background: 'var(--c-navy-tint)' },
  skipped: { color: 'var(--c-muted)', background: 'var(--c-card-2)' },
  paused: { color: 'var(--c-muted)', background: 'var(--c-card-2)' },
  parked: { color: 'var(--c-navy)', background: 'var(--c-navy-tint)' },
}
const num = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } as const
const small = { fontSize: 11, lineHeight: 1.45, color: 'var(--c-muted)' } as const

function StatusPill({ status, isVI, when }: { status: LineStatus; isVI: boolean; when: string }) {
  return (
    <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap', ...TONE[status] }}>
      {lineStatusLabel(status, isVI, when)}
    </span>
  )
}

function Bar({ pct, done, label }: { pct: number; done: boolean; label: string }) {
  return (
    <span role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}
      style={{ display: 'block', flex: 1, minWidth: 40, height: 5, borderRadius: 999, background: 'var(--c-track)', overflow: 'hidden' }}>
      <span style={{ display: 'block', height: '100%', width: `${pct}%`, borderRadius: 999, background: done ? 'var(--c-pos)' : 'var(--c-progress)', transition: 'width 200ms' }} />
    </span>
  )
}

export default function GoalPlanSection({ plans, noPlan, isOpen, onToggle, future, onCreateGoal, ...shared }: Shared & {
  plans: GoalPlan[]
  /** Goals with nothing planned: named apart, so they never read as unfinished work. */
  noPlan: Goal[]
  isOpen: (goalId: string) => boolean
  onToggle: (goalId: string) => void
  /** The month on screen has not come yet. */
  future: boolean
  /** Create a goal without leaving the plan. */
  onCreateGoal: () => void
}) {
  const { desktop, isVI } = shared
  return (
    <div>
      {plans.length === 0 && noPlan.length === 0 && (
        <div data-testid="plan-no-goals" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: desktop ? 16 : 14, background: 'var(--c-card)' }}>
          <div style={{ flex: '1 1 220px', minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{isVI ? 'Bạn muốn dành tiền cho mục tiêu nào?' : 'What are you saving for?'}</div>
            <div style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)', marginTop: 2 }}>{isVI ? 'Tạo mục tiêu để lên kế hoạch tiết kiệm hoặc đầu tư hàng tháng.' : 'Create a goal to plan what you save or invest each month.'}</div>
          </div>
          <button type="button" className="cn-btn primary" onClick={onCreateGoal} style={{ minHeight: 44, gap: 6 }}><Plus size={14} strokeWidth={2.4} />{isVI ? 'Tạo mục tiêu' : 'Create a goal'}</button>
        </div>
      )}
      {plans.length === 0 && noPlan.length > 0 && (
        <p style={{ margin: 0, padding: 14, fontSize: 13, lineHeight: 1.5, color: 'var(--c-muted)', background: 'var(--c-card)' }}>
          {isVI ? 'Chưa có khoản góp nào trong kế hoạch.' : 'No allocations yet'}
        </p>
      )}
      {plans.map((p, i) => (
        <GoalBlock key={p.goal.goalId} p={p} first={i === 0} open={isOpen(p.goal.goalId)} onToggle={() => onToggle(p.goal.goalId)} future={future} {...shared} />
      ))}
      {noPlan.length > 0 && <NoPlanGoals key={plans.length === 0 ? 'only' : 'rest'} startOpen={plans.length === 0} goals={noPlan} desktop={desktop} isVI={isVI} setUp={shared.h.setUp} />}
    </div>
  )
}

function GoalBlock({ p, first, open, onToggle, future, ...shared }: Shared & { p: GoalPlan; first: boolean; open: boolean; onToggle: () => void; future: boolean }) {
  const { desktop, isVI, when, h } = shared
  const id = useId()
  const { goal } = p
  const count = goal.items.length
  const facts = [
    { key: 'planned', l: isVI ? 'Kế hoạch' : 'Planned', v: p.planned, c: 'var(--c-ink)', attrs: { 'data-testid': `plan-goal-planned-${goal.goalId}`, 'data-planned': p.planned } },
    { key: 'in', l: isVI ? 'Đã góp' : 'In', v: p.contributed, c: p.contributed > 0 ? 'var(--c-pos)' : 'var(--c-ink)', attrs: { 'data-testid': `plan-goal-contributed-${goal.goalId}`, 'data-contributed': p.contributed } },
  ]
  const factLabel = { fontSize: 11, color: 'var(--c-muted)', display: 'block' } as const
  const factValue = { fontSize: 'clamp(12px, 3.5vw, 13px)', fontWeight: 600, ...num } as const
  const missing = p.missing > 0
    ? <><span style={factLabel}>{isVI ? 'Còn thiếu' : 'Missing'}</span><span data-testid={`plan-goal-missing-${goal.goalId}`} data-missing={p.missing} style={{ ...factValue, color: 'var(--c-warn)' }}>{fmt(p.missing)}</span></>
    : <><span style={factLabel}>{isVI ? 'Trạng thái' : 'Status'}</span><span data-testid={`plan-goal-missing-${goal.goalId}`} data-missing={0} style={{ fontSize: 12, fontWeight: 600, color: TONE[p.status].color }}>{count === 0 ? (isVI ? 'Góp ngoài kế hoạch' : 'Not planned') : lineStatusLabel(p.status, isVI, when)}</span></>
  const progress = p.planned > 0 && (
    <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
      <Bar pct={p.pct} done={p.missing <= 0} label={isVI ? `Tiến độ ${goal.goalName}` : `${goal.goalName} progress`} />
      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-ink-2)', minWidth: 40, textAlign: 'right', ...num }}>{percentText(p.pct, isVI)}</span>
    </span>
  )
  const title = (
    <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
      <span aria-hidden style={{ width: 28, height: 28, borderRadius: 6, background: 'var(--c-navy-tint)', color: 'var(--c-navy)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Target size={14} /></span>
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 14, fontWeight: 600, lineHeight: 1.35, color: 'var(--c-ink)', overflowWrap: 'anywhere' }}>{goal.goalName}</span>
        <span style={factLabel}>{count === 0 ? (isVI ? 'Chưa có khoản trong kế hoạch' : 'Nothing planned') : <>{count} {isVI ? 'khoản góp' : count === 1 ? 'item' : 'items'}</>}</span>
      </span>
    </span>
  )
  const chevron = <span aria-hidden style={{ color: 'var(--c-muted)', display: 'flex' }}>{open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</span>

  return (
    <section data-testid={`plan-goal-${goal.goalId}`} data-status={p.status} style={{ background: 'var(--c-card)', borderTop: first ? undefined : '1px solid var(--c-line)' }}>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={id}
        style={{ width: '100%', display: 'grid', gap: desktop ? 16 : 10, padding: desktop ? '12px 16px' : 14, alignItems: 'center', textAlign: 'left', background: open ? 'var(--c-card-2)' : 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit', color: 'inherit',
          gridTemplateColumns: desktop ? 'minmax(0, 1.5fr) repeat(3, minmax(88px, auto)) minmax(96px, 0.8fr) 16px' : 'minmax(0, 1fr)' }}>
        {desktop ? (
          <>
            {title}
            {facts.map((f) => <span key={f.key}><span style={factLabel}>{f.l}</span><span {...f.attrs} style={{ ...factValue, color: f.c }}>{fmt(f.v)}</span></span>)}
            <span>{missing}</span>
            {progress || <span />}
            {chevron}
          </>
        ) : (
          <>
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>{title}{chevron}</span>
            <span style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
              {facts.map((f) => <span key={f.key} style={{ minWidth: 0 }}><span style={factLabel}>{f.l}</span><span {...f.attrs} style={{ ...factValue, color: f.c }}>{fmt(f.v)}</span></span>)}
              <span style={{ minWidth: 0 }}>{missing}</span>
            </span>
            {progress}
          </>
        )}
      </button>
      {open && (
        <div id={id} style={{ borderTop: '1px solid var(--c-line)' }}>
          {p.beyond > 0 && (
            <p style={{ ...small, margin: 0, padding: desktop ? '8px 16px 0 54px' : '8px 14px 0' }}>
              {isVI ? `Đã góp gồm ${fmt(p.beyond)} ngoài hoặc vượt kế hoạch. Số này không bù cho khoản còn thiếu.` : `${fmt(p.beyond)} of what is in was not planned, or went beyond it. It does not cover what another item misses.`}
            </p>
          )}
          {goal.items.map((item, i) => <LineRow key={item.recurringId ?? item.fundId ?? i} goal={goal} item={item} s={lineState(item, future)} {...shared} />)}
          <button type="button" onClick={() => h.contribute(goal)}
            style={{ width: '100%', minHeight: 44, padding: desktop ? '0 16px 0 54px' : '0 14px', border: 'none', borderTop: '1px solid var(--c-line)', background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, color: 'var(--c-navy)', fontSize: 13, fontWeight: 500, fontFamily: 'inherit', textAlign: 'left' }}>
            <Plus size={14} strokeWidth={2.4} style={{ flexShrink: 0 }} />
            {isVI ? 'Đóng góp ngoài kế hoạch' : 'Add money outside the plan'}
          </button>
        </div>
      )}
    </section>
  )
}

function LineRow({ goal, item, s, desktop, isVI, when, h }: Shared & { goal: GoalRow; item: GoalItem; s: LineState }) {
  const out = s.status === 'skipped' || s.status === 'paused'
  const action = lineAction(s.status)
  const planLine = !!(item.recurringId ?? item.fundId)
  const run = { record: () => h.record(goal, item), record_rest: () => h.record(goal, item), view: () => h.transactions(item), restore: () => h.include(item), resume: () => h.resume(item) }[action]
  const recording = action === 'record' || action === 'record_rest'
  const type = item.isRecurring ? (isVI ? 'Tiết kiệm định kỳ' : 'Recurring saving') : item.isDCA ? (isVI ? 'Đầu tư định kỳ' : 'Regular investing') : (isVI ? 'Tiết kiệm' : 'Direct saving')

  const amounts = (
    <span style={{ fontSize: 13, color: 'var(--c-muted)', textDecoration: out ? 'line-through' : undefined, ...num }}>
      {out ? fmt(item.baseAmount ?? item.amount) : <><b style={{ fontWeight: 600, color: s.contributed > 0 ? 'var(--c-ink)' : 'var(--c-muted)' }}>{fmt(s.contributed)}</b> / {fmt(s.planned)}</>}
    </span>
  )
  const status = (
    <span data-testid="plan-line-progress" data-status={s.status} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 8px', fontSize: 12 }}>
      <StatusPill status={s.status} isVI={isVI} when={when} />
      {s.status === 'partial' && <span style={{ color: 'var(--c-warn)', fontWeight: 600, ...num }}>{isVI ? 'Thiếu' : 'Missing'} {fmt(s.missing)}</span>}
      {s.status === 'over' && <span style={{ color: 'var(--c-navy)', fontWeight: 600, ...num }}>+{fmt(s.over)}</span>}
    </span>
  )
  const buttons = planLine && (
    <span style={{ display: 'flex', alignItems: 'center', gap: 2, justifyContent: 'flex-end', marginLeft: 'auto' }}>
      <button type="button" onClick={run} className="cn-btn"
        style={{ minHeight: desktop ? 34 : 44, padding: '6px 12px', fontSize: 12, fontWeight: 600, ...(recording ? { color: 'var(--c-navy)', background: 'var(--c-navy-tint)', borderColor: 'transparent' } : { color: 'var(--c-navy)' }) }}>
        {lineActionLabel(action, item, isVI)}
      </button>
      <LineMenu goal={goal} item={item} s={s} desktop={desktop} isVI={isVI} when={when} h={h} />
    </span>
  )
  const name = (
    <span style={{ minWidth: 0 }}>
      <span style={{ display: 'block', fontSize: 13, fontWeight: 500, lineHeight: 1.4, overflowWrap: 'anywhere', color: out ? 'var(--c-muted)' : 'var(--c-ink)' }}>{item.name}</span>
      <span style={{ ...small, display: 'block' }}>
        {type}{item.isDCA && <> (<TermHint term="dca" />)</>}
        {item.parkedIn?.name && <> · {item.parkedIn.name}</>}
        {item.linkLost && <> <LinkLostBadge item={item} isVI={isVI} /></>}
      </span>
      {item.overridden && !out && (
        <span style={{ ...small, display: 'block', color: 'var(--c-navy)' }}>
          {isVI ? `Đã điều chỉnh riêng ${when}` : `Own amount ${when}`}{item.baseAmount != null && <> · {isVI ? 'mặc định' : 'default'} {fmt(item.baseAmount)}</>}
        </span>
      )}
    </span>
  )
  const partial = s.status === 'partial' && (
    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <Bar pct={s.pct} done={false} label={isVI ? `Tiến độ ${item.name}` : `${item.name} progress`} />
      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-ink-2)', ...num }}>{percentText(s.pct, isVI)}</span>
    </span>
  )

  const attrs = {
    'data-testid': item.recurringId ? `plan-recurring-${item.recurringId}` : item.fundId ? `plan-dca-${item.fundId}` : undefined,
    'data-recorded': item.recorded ? 'true' : 'false',
  }
  if (desktop) {
    return (
      <div {...attrs} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(190px, 0.8fr) 220px', gap: 16, alignItems: 'center', padding: '10px 12px 10px 54px', borderTop: '1px solid var(--c-line)' }}>
        {name}
        <span style={{ display: 'grid', gap: 5 }}>{amounts}{status}{partial}</span>
        {buttons || <span />}
      </div>
    )
  }
  return (
    <div {...attrs} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 6, padding: '10px 6px 8px 14px', borderTop: '1px solid var(--c-line)' }}>
      <span style={{ paddingRight: 8 }}>{name}</span>
      <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '4px 10px', paddingRight: 8 }}>{amounts}{status}</span>
      {partial && <span style={{ paddingRight: 8 }}>{partial}</span>}
      {buttons}
    </div>
  )
}

interface MenuEntry { key: string; icon: React.ReactNode; label: string; run: () => void; danger?: boolean }

function menuOf({ goal, item, s, isVI, when, h }: Omit<Shared, 'desktop'> & { goal: GoalRow; item: GoalItem; s: LineState }): MenuEntry[] {
  const out = s.status === 'skipped' || s.status === 'paused'
  const done = s.status === 'full' || s.status === 'over'
  const planned = !out && s.status !== 'parked'
  const untouched = planned && s.contributed <= 0
  const entries: (MenuEntry | false | undefined)[] = [
    done && { key: 'topup', icon: <Plus size={14} />, label: isVI ? 'Góp thêm vào khoản này' : 'Add more to this item', run: () => h.record(goal, item) },
    { key: 'history', icon: <History size={14} />, label: isVI ? 'Xem lịch sử đóng góp' : 'Contribution history', run: () => h.history(item) },
    planned && { key: 'adjust', icon: <ArrowUpDown size={14} />, label: isVI ? `Điều chỉnh riêng ${when}` : `Change ${when} only`, run: () => h.adjust(item) },
    { key: 'edit', icon: <EditIcon size={14} />, label: isVI ? 'Sửa mức định kỳ' : 'Edit the recurring plan', run: () => h.editPlan(item) },
    planned && item.overridden && { key: 'restore', icon: <RefreshCw size={14} />, label: isVI ? 'Khôi phục mức mặc định' : 'Restore default', run: () => h.restoreAmount(item) },
    untouched && item.isFundDca && { key: 'park', icon: <PiggyBank size={14} />, label: isVI ? 'Gửi tiết kiệm thay' : 'Park in a deposit instead', run: () => h.park(goal, item) },
    s.status === 'parked' && { key: 'unpark', icon: <X size={14} />, label: isVI ? 'Huỷ gửi tiết kiệm (xoá sổ)' : 'Undo — delete the deposit', run: () => h.unpark(goal, item), danger: true },
    untouched && { key: 'skip', icon: <X size={14} />, label: isVI ? `Bỏ qua ${when}` : `Skip ${when}`, run: () => h.skip(item), danger: true },
  ]
  return entries.filter((m) => !!m)
}

function LineMenu({ desktop, ...rest }: Shared & { goal: GoalRow; item: GoalItem; s: LineState }) {
  const { item, isVI } = rest
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  useCloseOnScroll(pos !== null, () => setPos(null))
  const menu = menuOf(rest)
  const rowHeight = desktop ? 38 : 44

  function toggle() {
    const r = btnRef.current?.getBoundingClientRect()
    if (pos || !r) { setPos(null); return }
    // Below its button, or as low as still fits (above the phone's tab bar).
    const lowest = window.innerHeight - (desktop ? 8 : 88) - menu.length * rowHeight
    setPos({ top: Math.max(8, Math.min(r.bottom + 4, lowest)), right: Math.max(8, window.innerWidth - r.right) })
  }

  return (
    <>
      <button ref={btnRef} type="button" onClick={toggle} aria-haspopup="menu" aria-expanded={pos !== null}
        aria-label={isVI ? `Tùy chọn ${item.name}` : `${item.name} options`}
        style={{ minWidth: desktop ? 34 : 44, minHeight: desktop ? 34 : 44, border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 6, color: 'var(--c-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <MoreHorizontal size={16} />
      </button>
      {pos && (
        <>
          <div onClick={() => setPos(null)} style={{ position: 'fixed', inset: 0, zIndex: 50 }} />
          <div role="menu" style={{ position: 'fixed', ...pos, zIndex: 51, minWidth: 210, background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 8, boxShadow: 'var(--shadow-pop)', overflow: 'hidden' }}>
            {menu.map((m, i) => (
              <button key={m.key} type="button" role="menuitem" onClick={() => { setPos(null); m.run() }}
                style={{ width: '100%', minHeight: rowHeight, padding: '0 12px', display: 'flex', alignItems: 'center', gap: 8, textAlign: 'left', fontSize: 13, fontFamily: 'inherit', background: 'transparent', border: 'none', borderTop: i > 0 ? '1px solid var(--c-line)' : 'none', cursor: 'pointer', color: m.danger ? 'var(--c-neg)' : 'var(--c-ink)' }}>
                <span aria-hidden style={{ display: 'flex', color: m.danger ? 'var(--c-neg)' : 'var(--c-muted)' }}>{m.icon}</span>{m.label}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  )
}

function NoPlanGoals({ startOpen, goals, desktop, isVI, setUp }: { startOpen: boolean; goals: Goal[]; desktop: boolean; isVI: boolean; setUp: (goal: Goal) => void }) {
  const [open, setOpen] = useState(startOpen)
  const pad = desktop ? '0 16px' : '0 14px'
  return (
    <section data-testid="goals-without-plan" style={{ background: 'var(--c-card)', borderTop: '1px solid var(--c-line)' }}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        style={{ width: '100%', minHeight: 44, padding: pad, display: 'flex', alignItems: 'center', gap: 8, background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, color: 'var(--c-muted)', textAlign: 'left' }}>
        <span style={{ flex: 1 }}>{isVI ? `${goals.length} mục tiêu chưa có khoản góp trong kế hoạch` : `${goals.length} ${goals.length === 1 ? 'goal has' : 'goals have'} nothing planned`}</span>
        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
      {open && goals.map((g) => (
        <div key={g.goal_id} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 52, padding: pad, borderTop: '1px solid var(--c-line)' }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: 13, overflowWrap: 'anywhere' }}>{g.goal_name}</span>
          <button type="button" className="cn-btn" onClick={() => setUp(g)} aria-label={isVI ? `Lập kế hoạch góp cho ${g.goal_name}` : `Plan contributions for ${g.goal_name}`} style={{ minHeight: desktop ? 34 : 44, fontSize: 12, color: 'var(--c-navy)' }}>
            {isVI ? 'Lập kế hoạch' : 'Set up a plan'}
          </button>
        </div>
      ))}
    </section>
  )
}
