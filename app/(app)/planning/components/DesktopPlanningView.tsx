'use client'

import React, { useState } from 'react'
import {
  ChevronLeft, ChevronRight,
  Target, Shield, ShoppingCart,
  RefreshCw, X, Plus, Settings,
} from 'lucide-react'
import { useLocale } from 'next-intl'
import { toast } from 'sonner'
import { fmt, fmtCompact } from '@/lib/formatters'
import { formatIntVN, parseIntVN } from '@/lib/numberFormat'
import PendingButton from '@/components/ui/PendingButton'
import { DesktopPlanningSkeleton } from './PlanningSkeleton'
import FixedExpenseManager from './FixedExpenseManager'
import ChallengeSlot from '@/components/challenge/ChallengeSlot'
import SavingsChallengeCard from '@/components/challenge/SavingsChallengeCard'
import RecurringSavingManager from './RecurringSavingManager'
import AddTransactionSheet, { type EditableTransaction, type PrefillTransaction } from '@/app/assets/components/AddTransactionSheet'
import { useParkDca } from './useParkDca'
import type { RecordContext } from '@/app/assets/components/addTransactionModel'
import AddInsuranceMemberModal from '@/app/assets/components/AddInsuranceMemberModal'
import { EditIcon, TrashIcon } from './planningIcons'
import PlanMenu from './PlanMenu'
import DebtInstallmentNote from './DebtInstallmentNote'
import { DPlanRow, DGoalItemRow } from './desktopPlanningRows'
import { DModal, PlanTable, THead, AllocationCard } from './desktopPlanningCards'
import { type GoalItem, type GoalRow } from '@/lib/planning'
import { usePlanningDerivations } from '../usePlanningDerivations'
import { usePlanningActions, buildBuyEdit, buildContributionPrefill, pendingRecurringOf, depositToast, buildRecordContext } from '../usePlanningActions'
import { monthLabel as formatMonthLabel, goalProgress, fixedExpenseRow, insuranceRow, savedPercent, savedPercentNote } from '@/features/planning/planModel'
import { saveIncome, deletePlan, saveOtherExpense } from '../planActions'
import { useDeleteOtherExpense } from './useDeleteOtherExpense'
import { relationshipLabel } from '@/app/assets/components/insuranceShared'
import InsuranceShortfallNotice from './InsuranceShortfallNotice'
import { businessYearMonth } from '@/lib/dates'
import type {
  MonthlyPlan, FundInvestment, DirectSaving, FixedExpense,
  InsuranceMember, OtherExpense, RecurringSaving, RecurringSavingOverride, RecurringFulfillment, DcaSkip, Fund, Goal, DebtInstallment,
} from '@/features/planning/contracts'
import type { SavingsChallengeState } from '@/features/challenge/useSavingsChallenge'

// ─── Shared button style ──────────────────────────────────────────────────────

const btnBase: React.CSSProperties = {
  border: 'none', cursor: 'pointer', fontFamily: 'inherit', borderRadius: 10,
  fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
}

// ─── Label style ──────────────────────────────────────────────────────────────

const labelStyle: React.CSSProperties = {
  fontSize: 11, fontWeight: 600, letterSpacing: '0.05em',
  textTransform: 'uppercase', color: 'var(--c-muted)',
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  month: number
  year: number
  plan: MonthlyPlan | null
  // The last income before a month with no plan; the income form opens on it.
  suggestedIncome?: number | null
  investments: FundInvestment[]
  savings: DirectSaving[]
  fixedExpenses: FixedExpense[]
  // Open debts' installments due this month — read-only lines (lib/debts).
  debtInstallments?: DebtInstallment[]
  insuranceMembers: InsuranceMember[]
  otherExpenses: OtherExpense[]
  recurringSavings: RecurringSaving[]
  recurringSavingOverrides: RecurringSavingOverride[]
  recurringFulfillments: RecurringFulfillment[]
  dcaSkips: DcaSkip[]
  funds: Fund[]
  goals: Goal[]
  loading: boolean
  error: boolean
  onRetry: () => void
  onPrev: () => void
  onNext: () => void
  onToday: () => void
  onPlanCreated: (p: MonthlyPlan) => void
  onPlanDeleted: () => void
  // The server took the save: show the new figure without waiting for a reload.
  onIncomeSaved: (salaryVnd: number) => void
  onOtherExpenseSaved: (row: OtherExpense) => void
  onOtherExpenseDeleted: (id: string) => void
  onRefresh: () => void
  onToast: (msg: string) => void
  challenge: SavingsChallengeState
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function DesktopPlanningView({
  month, year, plan, suggestedIncome = null, investments, savings, fixedExpenses, debtInstallments = [], insuranceMembers,
  otherExpenses, recurringSavings, recurringSavingOverrides, recurringFulfillments, dcaSkips, funds, goals, loading, error,
  onRetry, onPrev, onNext, onToday, onPlanCreated, onPlanDeleted, onIncomeSaved, onOtherExpenseSaved, onOtherExpenseDeleted, onRefresh: reloadPlan, onToast, challenge,
}: Props) {
  const locale = useLocale()
  const isVI = locale === 'vi'
  const failMsg = isVI ? 'Có lỗi, vui lòng thử lại' : 'Something went wrong — please try again'

  // ── Modal state ──
  const [showIncome, setShowIncome] = useState(false)
  const [showDelete, setShowDelete] = useState(false)
  const [overrideModal, setOverrideModal] = useState<{ id: string; name: string; defaultAmount: number; type: 'fe' | 'ins' | 'rec' } | null>(null)
  const [overrideVal, setOverrideVal] = useState('')
  // null = not touched yet: the field shows the suggestion, including one that
  // arrives while the form is already open.
  const [typedIncome, setIncomeVal] = useState<string | null>(null)
  const incomeVal = typedIncome ?? (suggestedIncome ? String(suggestedIncome) : '')
  const [saving, setSaving] = useState(false)
  const [otherModal, setOtherModal] = useState<OtherExpense | Record<string, never> | null>(null)
  // The line just saved, tinted so it is easy to find in the list.
  const [savedOtherId, setSavedOtherId] = useState<string | null>(null)
  const [otherDesc, setOtherDesc] = useState('')
  const [otherAmt, setOtherAmt] = useState('')
  const [showFEManage, setShowFEManage] = useState(false)
  const [showAddInsurance, setShowAddInsurance] = useState(false)
  const [showRSManage, setShowRSManage] = useState(false)
  // When set, the recurring manager opens straight on this saving's edit form.
  const [rsEditId, setRsEditId] = useState<string | null>(null)
  // Recording a DCA buy opens the canonical Add-Transaction sheet in edit mode,
  // pre-filled from the planned investment. Saving completes the same planned
  // row (PUT), so it never double-counts against the goal.
  const [buyEdit, setBuyEdit] = useState<EditableTransaction | null>(null)
  // Logging a contribution from a goal header, or recording a recurring bank
  // deposit, opens the same sheet in create mode (POST) pre-filled with the goal.
  const [prefillTx, setPrefillTx] = useState<PrefillTransaction | null>(null)
  const [prefillPending, setPrefillPending] = useState<Array<{ name: string; amount: number }>>([])
  // Set when the sheet was opened by a recurring line's "Record".
  const [recordCtx, setRecordCtx] = useState<RecordContext | null>(null)

  // ── Derived values ── (shared with the mobile view via usePlanningDerivations)
  const {
    byGoal,
    totalGoals: totalGoalAmount, contributedTotal,
    totalFixed: fixedTotal, totalInsurance: insTotal, totalOther: otherTotal,
    totalOutflow, remaining,
  } = usePlanningDerivations({
    plan, investments, savings, fixedExpenses, debtInstallments, insuranceMembers, otherExpenses,
    recurringSavings, recurringSavingOverrides, recurringFulfillments, dcaSkips, funds, goals, isVI,
    ym: `${year}-${String(month).padStart(2, '0')}`,
    challengeSavedVnd: challenge.view.savedVnd,
  })
  const saved = { goals: totalGoalAmount, insurance: insTotal, challenge: challenge.view.savedVnd }
  const savedPct = (plan && savedPercent(saved, plan.salary_vnd)) ?? 0

  const monthLabel = formatMonthLabel(month, year, isVI)
  const shortLabel = formatMonthLabel(month, year, isVI, { short: true })
  const today       = businessYearMonth()
  const isCurrentMonth = month === today.month && year === today.year

  // ── API handlers ──
  // Skip/restore/override/record actions are shared with the mobile view via
  // usePlanningActions so a fix lands on both surfaces (#467).
  const actions = usePlanningActions({ plan, isVI, onRefresh: reloadPlan, onToast })
  // Every sheet below reports a save through this, so none can forget the
  // Overview's cached snapshot.
  const onRefresh = actions.refreshAfterWrite
  const otherDelete = useDeleteOtherExpense({ planId: plan?.id, isVI, variant: 'modal', onDeleted: onOtherExpenseDeleted, onToast })
  const park = useParkDca({ planId: plan?.id, isVI, variant: 'modal', onRefresh, onToast, unparkDca: actions.unparkDca })

  async function handleSetIncome() {
    const num = Number(incomeVal)
    if (!incomeVal || isNaN(num) || num <= 0) return
    setSaving(true)
    try {
      const r = await saveIncome({ planId: plan?.id, month, year, salaryVnd: num })
      if (!r.ok) { toast.error(failMsg); return }
      if (plan) {
        setShowIncome(false); onIncomeSaved(num); onToast(isVI ? 'Đã cập nhật thu nhập' : 'Income updated')
      } else {
        const p = r.data as MonthlyPlan
        setShowIncome(false)
        onPlanCreated({ id: p.id, month: p.month, year: p.year, salary_vnd: p.salary_vnd })
      }
    } finally { setSaving(false) }
  }

  async function handleDeletePlan() {
    if (!plan) return
    setSaving(true)
    try {
      const r = await deletePlan(plan.id)
      if (!r.ok) { toast.error(failMsg); return }
      setShowDelete(false)
      onPlanDeleted()
      onToast(isVI ? `Đã xoá kế hoạch ${monthLabel}` : `Plan for ${monthLabel} deleted`)
    } finally { setSaving(false) }
  }

  const handleFESkip = actions.skipFixedExpense
  const handleFERestore = actions.restoreFixedExpense
  const handleInsSkip = actions.skipInsurance
  const handleInsRestore = actions.restoreInsurance
  const handleRecSkip = actions.skipRecurring
  const handleRecRestore = actions.restoreRecurring
  const handleDcaSkip = actions.skipDca
  const handleDcaRestore = actions.restoreDca

  function openBuy(transactionId?: string) {
    const edit = buildBuyEdit(transactionId, investments)
    if (edit) setBuyEdit(edit)
  }

  // Open the Add-Transaction sheet in create mode, pre-filled toward a goal.
  // Used by the goal-header "+" (log any contribution) and the recurring-bank
  // "Saved" pill (record this month's deposit at the planned amount).
  function openContribution(g: GoalRow, prefill?: Partial<PrefillTransaction>, record: RecordContext | null = null) {
    setPrefillTx(buildContributionPrefill(g, plan?.id ?? null, prefill))
    setPrefillPending(pendingRecurringOf(g))
    setRecordCtx(record)
  }

  // A recurring line's "Record": the same deposit sheet, told which saving and
  // month it records — it starts on the linked book and says whether the line
  // will count (#782).
  function recordRecurring(g: GoalRow, item: GoalItem) {
    openContribution(g, { asset_type: 'bank', amount_vnd: item.amount }, buildRecordContext(item, month, year, plan?.id ?? null))
  }

  async function handleSaveOverride() {
    if (!overrideModal || !plan) return
    const num = Number(overrideVal)
    if (!overrideVal || isNaN(num) || num <= 0) return
    setSaving(true)
    try {
      const ok = await actions.saveOverride({ type: overrideModal.type, id: overrideModal.id, amount: num })
      if (ok) setOverrideModal(null)
    } finally { setSaving(false) }
  }

  function openOtherModal(o?: OtherExpense) {
    setOtherModal(o ?? {})
    setOtherDesc(o?.description ?? '')
    setOtherAmt(o ? String(o.amount_vnd) : '')
  }

  async function handleOtherSave() {
    if (!plan || !otherDesc.trim() || !otherAmt || Number(otherAmt) <= 0) return
    setSaving(true)
    try {
      const isEdit = otherModal && 'id' in otherModal && otherModal.id
      const r = await saveOtherExpense({
        planId: plan.id,
        id: isEdit ? (otherModal as OtherExpense).id : null,
        description: otherDesc.trim(),
        amountVnd: Number(otherAmt),
      })
      if (!r.ok) { toast.error(failMsg); return }
      setOtherModal(null)
      if (r.data) { setSavedOtherId(r.data.id); onOtherExpenseSaved(r.data) }
      else onRefresh()
      onToast(isVI ? 'Đã lưu' : 'Saved')
    } finally { setSaving(false) }
  }

  // ─────────────────────────────────────────────────────────────────────────────

  return (
    <div
      data-testid="desktop-planning"
      className="hidden md:flex"
      style={{ flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}
    >
      {/* ── DTopBar ─────────────────────────────────────────────────────────── */}
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 28px 16px', flexShrink: 0, borderBottom: '1px solid var(--c-line)', background: 'var(--c-canvas)' }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-muted)', marginBottom: 3 }}>
            {isVI ? 'Kế hoạch' : 'Planning'}
          </div>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--c-ink)', lineHeight: 1.1 }}>
            {isVI ? 'Kế hoạch Tháng' : 'Monthly Plan'}
          </h1>
        </div>

        {/* Month picker */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {!isCurrentMonth && (
          <button
            onClick={onToday}
            style={{ padding: '6px 12px', border: '1px solid var(--c-line)', background: 'var(--c-card)', cursor: 'pointer', borderRadius: 8, fontSize: 12, fontWeight: 600, color: 'var(--c-navy)', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 5 }}
          >
            <RefreshCw size={13} />
            {isVI ? 'Hôm nay' : 'Today'}
          </button>
        )}
        <div
          data-testid="desktop-month-picker"
          style={{ display: 'flex', alignItems: 'center', gap: 4, padding: 3, background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 10 }}
        >
          <button
            data-testid="prev-month"
            onClick={onPrev}
            aria-label="Previous month"
            style={{ padding: '5px 8px', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 6, color: 'var(--c-muted)', display: 'flex' }}
          >
            <ChevronLeft size={15} />
          </button>
          <button
            onClick={onToday}
            aria-label="Jump to current month"
            style={{ padding: '5px 14px', minWidth: 90, textAlign: 'center', background: 'var(--c-canvas)', border: '1px solid var(--c-line)', borderRadius: 7, fontSize: 13, fontWeight: 600, color: 'var(--c-ink)', cursor: 'pointer', fontFamily: 'inherit' }}
          >
            {shortLabel}
          </button>
          <button
            data-testid="next-month"
            onClick={onNext}
            aria-label="Next month"
            style={{ padding: '5px 8px', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 6, color: 'var(--c-muted)', display: 'flex' }}
          >
            <ChevronRight size={15} />
          </button>
        </div>
        </div>
      </header>

      {/* ── Two-panel body ───────────────────────────────────────────────────── */}
      {/* Two panels from xl (1280px) up. Below that — an iPad in portrait with
          the sidebar open left the plan ~270px beside a fixed 280px rail — the
          rail stacks under the plan and the body scrolls as one. Layout lives in
          classes: an inline style would beat the breakpoint. */}
      <div data-testid="planning-body" className="flex flex-col xl:flex-row overflow-y-auto xl:overflow-hidden" style={{ flex: 1, minHeight: 0 }}>

        {/* Left — main scrollable content */}
        <div className="xl:flex-1 xl:overflow-y-auto" style={{ padding: '20px 24px 40px', minWidth: 0 }}>
          {loading ? (
            <div data-testid="planning-loading">
              <DesktopPlanningSkeleton income={plan?.salary_vnd} isVI={isVI} />
            </div>
          ) : error ? (
            /* Error state — distinct from the "no plan yet" empty state */
            <div
              data-testid="planning-error-state"
              style={{ padding: '60px 20px', textAlign: 'center', background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 16, maxWidth: 480, margin: '0 auto' }}
            >
              <div style={{ width: 52, height: 52, borderRadius: 26, background: 'var(--c-neg-tint,#fef2f2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14, color: 'var(--c-neg)' }}>
                <svg viewBox="0 0 24 24" width={24} height={24} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
                </svg>
              </div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
                {isVI ? 'Không tải được kế hoạch' : "Couldn't load this plan"}
              </h3>
              <p style={{ margin: '6px 0 18px', fontSize: 13, color: 'var(--c-muted)' }}>
                {isVI ? 'Đã xảy ra lỗi khi tải. Vui lòng thử lại.' : 'Something went wrong while loading. Please try again.'}
              </p>
              <button onClick={onRetry} className="cn-btn primary" style={{ padding: '10px 18px' }}>
                <RefreshCw size={14} />
                {isVI ? 'Thử lại' : 'Try again'}
              </button>
            </div>
          ) : !plan ? (
            /* Empty state */
            <div
              data-testid="planning-empty-state"
              style={{ padding: '60px 20px', textAlign: 'center', background: 'var(--c-card)', border: '1px dashed var(--c-line-strong)', borderRadius: 16, maxWidth: 480, margin: '0 auto' }}
            >
              <div style={{ width: 52, height: 52, borderRadius: 26, background: 'var(--c-card-2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14, color: 'var(--c-muted)' }}>
                <svg viewBox="0 0 24 24" width={24} height={24} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="5" width="18" height="16" rx="2" />
                  <path d="M3 9h18M8 3v4M16 3v4" />
                </svg>
              </div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
                {isVI ? `Chưa có kế hoạch cho ${monthLabel}` : `No plan for ${monthLabel}`}
              </h3>
              <p style={{ margin: '6px 0 18px', fontSize: 13, color: 'var(--c-muted)' }}>
                {isVI ? 'Nhập thu nhập để bắt đầu phân bổ.' : 'Enter your income to start allocating.'}
              </p>
              <button
                onClick={() => { setIncomeVal(null); setShowIncome(true) }}
                className="cn-btn primary"
                style={{ padding: '10px 18px' }}
              >
                <Plus size={14} strokeWidth={2.4} />
                {isVI ? 'Thêm thu nhập' : 'Set income'}
              </button>
            </div>
          ) : (
            <>
              {/* Summary strip */}
              <div
                data-testid="planning-summary-strip"
                className="grid grid-cols-2 xl:grid-cols-4"
                style={{ gap: 1, background: 'var(--c-line)', borderRadius: 12, overflow: 'hidden', marginBottom: 20 }}
              >
                {([
                  {
                    l: isVI ? 'Thu nhập' : 'Income',
                    v: plan.salary_vnd,
                    c: 'var(--c-ink)',
                    extra: (
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button onClick={() => { setIncomeVal(String(plan.salary_vnd)); setShowIncome(true) }} aria-label="Edit income" style={{ padding: 6, border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 6, color: 'var(--c-muted)', display: 'flex' }}>
                          <EditIcon size={15} />
                        </button>
                        <PlanMenu isVI={isVI} onDelete={() => setShowDelete(true)} />
                      </div>
                    ),
                  },
                  { l: isVI ? 'Đã phân bổ' : 'Allocated', v: totalOutflow, c: 'var(--c-ink)' },
                  { l: isVI ? 'Còn lại'  : 'Remaining',  v: remaining,    c: remaining >= 0 ? 'var(--c-pos)' : 'var(--c-neg)' },
                  { l: isVI ? '% Tiết kiệm' : 'Saved %', v: null as number | null, c: 'var(--c-navy)', custom: `${savedPct}%` },
                ] as Array<{ l: string; v: number | null; c: string; custom?: string; extra?: React.ReactNode }>).map((k, i) => (
                  <div key={i} style={{ background: 'var(--c-card)', padding: '14px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div>
                      <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>{k.l}</div>
                      <div style={{ fontSize: 18, fontWeight: 700, color: k.c, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
                        {k.custom ?? fmtCompact(k.v!, locale)}
                      </div>
                    </div>
                    {k.extra}
                  </div>
                ))}
                <div style={{ gridColumn: '1 / -1', background: 'var(--c-card)', padding: '8px 18px', fontSize: 11, color: 'var(--c-muted)' }}>
                  {savedPercentNote(saved, isVI)}
                </div>
              </div>

              <div className="empty:hidden" style={{ marginBottom: 20 }}>
                <InsuranceShortfallNotice members={insuranceMembers} month={month} year={year} isVI={isVI} />
              </div>

              {/* By goal */}
              <PlanTable
                icon={<Target size={15} />}
                iconColor="var(--c-navy)"
                title={isVI ? 'Theo mục tiêu' : 'By goal'}
                total={totalGoalAmount}
                action={
                  <button
                    data-testid="desktop-manage-savings"
                    onClick={() => { setRsEditId(null); setShowRSManage(true) }}
                    style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '5px 10px', fontSize: 12, fontWeight: 600, color: 'var(--c-navy)', background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit', borderRadius: 8 }}
                  >
                    <Settings size={14} />
                    {isVI ? 'Quản lý tiết kiệm' : 'Manage savings'}
                  </button>
                }
              >
                <THead col1={isVI ? 'Mục tiêu / Khoản' : 'Goal / Allocation'} col2={isVI ? 'Tháng này' : 'This month'} />
                <tbody>
                  {byGoal.length === 0 ? (
                    <tr><td colSpan={3} style={{ padding: '16px', textAlign: 'center', color: 'var(--c-muted)', fontSize: 12 }}>{isVI ? 'Chưa có phân bổ nào' : 'No allocations yet'}</td></tr>
                  ) : byGoal.map(g => {
                    const { pct, met } = goalProgress(g)
                    return (
                    <React.Fragment key={g.goalId}>
                      <tr style={{ background: 'var(--c-card-2)', borderBottom: '1px solid var(--c-line)' }}>
                        <td style={{ padding: '10px 16px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div style={{ width: 24, height: 24, borderRadius: 6, background: 'var(--c-navy-tint)', color: 'var(--c-navy)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                              <Target size={12} />
                            </div>
                            <span style={{ fontSize: 13, fontWeight: 600 }}>{g.goalName}</span>
                            <span style={{ fontSize: 11, color: 'var(--c-muted)' }}>· {g.items.length} {isVI ? 'khoản' : g.items.length === 1 ? 'item' : 'items'}</span>
                          </div>
                          {g.totalAllocated > 0 && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, paddingLeft: 32 }}>
                              <div style={{ flex: 1, maxWidth: 160, height: 4, borderRadius: 999, background: 'var(--c-line)', overflow: 'hidden' }}>
                                <div style={{ height: '100%', width: `${pct}%`, background: met ? 'var(--c-pos)' : 'var(--c-navy)', borderRadius: 999, transition: 'width 200ms' }} />
                              </div>
                              <span style={{ fontSize: 11, color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums' }}>{pct}%</span>
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'right', verticalAlign: 'top' }}>
                          <div data-testid={`plan-goal-planned-${g.goalId}`} data-planned={g.totalAllocated} style={{ fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{fmt(g.totalAllocated)}</div>
                          <div data-testid={`plan-goal-contributed-${g.goalId}`} data-contributed={g.contributed} style={{ fontSize: 11, color: g.contributed > 0 ? 'var(--c-pos)' : 'var(--c-muted)', marginTop: 2, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                            {g.contributed > 0 ? `${fmt(g.contributed)} ${isVI ? 'đã góp' : 'in'}` : (isVI ? 'Chưa góp' : 'Nothing yet')}
                          </div>
                        </td>
                        <td style={{ padding: '10px 12px 10px 4px', textAlign: 'right', verticalAlign: 'top', width: 96 }}>
                          {/* Words, not a bare "+": next to each line's "Record" it has to
                              say it is a different thing — money beyond the plan (#782). */}
                          <button
                            onClick={() => openContribution(g)}
                            title={isVI ? 'Gửi thêm một khoản vào mục tiêu này' : 'Add money to this goal beyond the plan'}
                            style={{ padding: '4px 10px', border: '1px solid transparent', background: 'var(--c-pos-tint)', cursor: 'pointer', borderRadius: 7, color: 'var(--c-pos)', display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 'auto', fontSize: 11, fontWeight: 600, fontFamily: 'inherit', whiteSpace: 'nowrap' }}
                          >
                            <Plus size={12} strokeWidth={2.4} />{isVI ? 'Gửi thêm' : 'Add more'}
                          </button>
                        </td>
                      </tr>
                      {g.items.map((inv, ii) => (
                        <DGoalItemRow
                          key={g.goalId + '-' + ii}
                          item={inv}
                          isVI={isVI}
                          onSkip={() => handleRecSkip(inv)}
                          onRestore={() => handleRecRestore(inv)}
                          onEdit={() => { setRsEditId(inv.recurringId ?? null); setShowRSManage(true) }}
                          onOverride={() => {
                            setOverrideModal({ id: inv.recurringId!, name: inv.name, defaultAmount: inv.baseAmount ?? inv.amount, type: 'rec' })
                            setOverrideVal(String(inv.baseAmount ?? inv.amount))
                          }}
                          onRecordBuy={() => openBuy(inv.transactionId)}
                          onRecordDeposit={() => recordRecurring(g, inv)}
                          onDcaSkip={() => handleDcaSkip(inv)}
                          onDcaRestore={() => handleDcaRestore(inv)}
                          onDcaPark={() => park.openPark(inv, g.items)}
                          onDcaUnpark={() => park.askUnpark(inv, g.items)}
                        />
                      ))}
                    </React.Fragment>
                    )
                  })}
                </tbody>
              </PlanTable>

              {/* Fixed expenses */}
              <PlanTable
                icon={<svg viewBox="0 0 24 24" width={15} height={15} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="3" width="16" height="18" rx="1" /><path d="M9 8h2M13 8h2M9 12h2M13 12h2M9 16h2M13 16h2" /></svg>}
                iconColor="var(--c-accent-fixed,#b45309)"
                title={isVI ? 'Chi phí cố định' : 'Fixed expenses'}
                total={fixedTotal}
                action={
                  <button
                    data-testid="desktop-manage-fixed"
                    onClick={() => setShowFEManage(true)}
                    style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '5px 10px', fontSize: 12, fontWeight: 600, color: 'var(--c-navy)', background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit', borderRadius: 8 }}
                  >
                    <Settings size={14} />
                    {isVI ? 'Quản lý' : 'Manage'}
                  </button>
                }
              >
                <THead col1={isVI ? 'Chi phí' : 'Expense'} col2={isVI ? 'Số tiền' : 'Amount'} />
                <tbody>
                  {fixedExpenses.length + debtInstallments.length === 0 ? (
                    <tr><td colSpan={3} style={{ padding: '16px', textAlign: 'center', color: 'var(--c-muted)', fontSize: 12 }}>{isVI ? 'Chưa có chi phí cố định nào' : 'No fixed expenses yet'}</td></tr>
                  ) : fixedExpenses.map((fe, i) => {
                    const row = fixedExpenseRow(fe)
                    return (
                      <DPlanRow
                        key={fe.expense_id}
                        primary={fe.expense_name}
                        secondary={row.skipped ? (isVI ? 'Bỏ qua tháng này' : 'Skipped') : row.overridden ? (isVI ? '(đã ghi đè)' : '(overridden)') : null}
                        amount={row.amount}
                        muted={row.skipped}
                        last={i === fixedExpenses.length - 1 && debtInstallments.length === 0}
                        isVI={isVI}
                        onSkip={() => handleFESkip(fe)}
                        onRestore={row.hasStoredOverride ? () => handleFERestore(fe) : undefined}
                        onOverride={() => { setOverrideModal({ id: fe.expense_id, name: fe.expense_name, defaultAmount: fe.amount_vnd, type: 'fe' }); setOverrideVal(String(row.overrideDefault)) }}
                      />
                    )
                  })}
                  {debtInstallments.map((d, i) => (
                    <DPlanRow
                      key={`debt-${d.debt_id}`}
                      primary={d.debt_name}
                      secondary={<DebtInstallmentNote paid={d.paid} isVI={isVI} />}
                      amount={d.amount_vnd}
                      last={i === debtInstallments.length - 1}
                      isVI={isVI}
                      readOnly
                    />
                  ))}
                </tbody>
              </PlanTable>

              {/* Insurance */}
              <PlanTable
                icon={<Shield size={15} />}
                iconColor="var(--c-accent-insurance,#7c3aed)"
                title={isVI ? 'Bảo hiểm' : 'Insurance'}
                total={insTotal}
                action={
                  <button
                    data-testid="desktop-add-insurance"
                    onClick={() => setShowAddInsurance(true)}
                    style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '5px 10px', fontSize: 12, fontWeight: 600, color: 'var(--c-navy)', background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit', borderRadius: 8 }}
                  >
                    <Plus size={14} strokeWidth={2.4} />
                    {isVI ? 'Thêm thành viên' : 'Add member'}
                  </button>
                }
              >
                <THead
                  col1={isVI ? 'Thành viên' : 'Member'}
                  colRel={isVI ? 'Quan hệ' : 'Relationship'}
                  colDefault={isVI ? 'Mặc định' : 'Default'}
                  col2={isVI ? 'Tháng này' : 'This month'}
                />
                <tbody>
                  {insuranceMembers.length === 0 ? (
                    <tr><td colSpan={5} style={{ padding: '16px', textAlign: 'center', color: 'var(--c-muted)', fontSize: 12 }}>{isVI ? 'Chưa có thành viên bảo hiểm nào' : 'No insurance members yet'}</td></tr>
                  ) : insuranceMembers.map((m, i) => {
                    const row = insuranceRow(m)
                    return (
                      <DPlanRow
                        key={m.member_id}
                        primary={m.member_name}
                        relationship={relationshipLabel(m.relationship, isVI)}
                        defaultAmount={row.defaultMonthly}
                        secondary={row.excluded ? (isVI ? 'Bỏ qua tháng này' : 'Skipped') : row.overridden ? (isVI ? '(đã ghi đè)' : '(overridden)') : null}
                        amount={row.amount}
                        muted={row.excluded}
                        last={i === insuranceMembers.length - 1}
                        isVI={isVI}
                        onSkip={() => handleInsSkip(m)}
                        onRestore={row.excluded || row.hasStoredOverride ? () => handleInsRestore(m) : undefined}
                        onOverride={() => { setOverrideModal({ id: m.member_id, name: m.member_name, defaultAmount: row.defaultMonthly, type: 'ins' }); setOverrideVal(String(row.overrideDefault)) }}
                      />
                    )
                  })}
                </tbody>
              </PlanTable>

              {/* Other expenses */}
              <PlanTable icon={<ShoppingCart size={15} />} iconColor="var(--c-accent-other,#475569)" title={isVI ? 'Khoản khác' : 'Other'} total={otherTotal} defaultOpen={false}>
                <tbody>
                  {otherExpenses.map((o, i) => (
                    <tr key={o.id} style={{ borderBottom: i < otherExpenses.length - 1 ? '1px solid var(--c-line)' : 'none', background: o.id === savedOtherId ? 'var(--c-pos-tint)' : 'var(--c-card)' }}>
                      <td style={{ padding: '10px 16px', fontSize: 13, fontWeight: 500 }}>{o.description}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                        <span style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(o.amount_vnd)}</span>
                      </td>
                      <td style={{ padding: '10px 8px 10px 4px', width: 64 }}>
                        <div style={{ display: 'flex', gap: 2 }}>
                          <button aria-label="Edit" onClick={() => openOtherModal(o)} style={{ padding: 5, border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 6, color: 'var(--c-muted)', display: 'flex' }}>
                            <EditIcon size={13} />
                          </button>
                          <button aria-label={isVI ? 'Xoá khoản chi' : 'Delete expense'} onClick={() => otherDelete.askDelete(o)} style={{ padding: 5, border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 6, color: 'var(--c-neg)', display: 'flex' }}>
                            <TrashIcon size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  <tr style={{ background: 'var(--c-card)' }}>
                    <td colSpan={3} style={{ padding: '10px 16px' }}>
                      <button onClick={() => openOtherModal()} style={{ padding: '4px 0', fontSize: 12, color: 'var(--c-navy)', border: 'none', background: 'transparent', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 4, fontWeight: 500 }}>
                        <Plus size={12} strokeWidth={2.4} />
                        {isVI ? 'Thêm khoản' : 'Add item'}
                      </button>
                    </td>
                  </tr>
                </tbody>
              </PlanTable>
            </>
          )}

          {/* Outside the `plan &&` block on purpose: the challenge is a habit
              rather than a line of the budget, so a month with no income entered
              still runs one. */}
          <div style={{ marginTop: 16 }}>
            {/* Below xl the allocation card sits under this one. */}
            <ChallengeSlot key={`${year}-${month}`} year={year} month={month} state={challenge}>
              {(state) => <SavingsChallengeCard year={year} month={month} state={state} />}
            </ChallengeSlot>
          </div>
        </div>

        {/* Right — allocation sidebar */}
        {plan && !error && (
          <div data-testid="planning-alloc-rail" className="w-full px-6 pb-10 xl:w-[280px] xl:shrink-0 xl:overflow-y-auto xl:pt-5 xl:pr-5 xl:pl-1 xl:border-l" style={{ borderColor: 'var(--c-line)' }}>
            <AllocationCard
              salary={plan.salary_vnd}
              totalGoalAmount={totalGoalAmount}
              fixedTotal={fixedTotal}
              insTotal={insTotal}
              otherTotal={otherTotal}
              contributedTotal={contributedTotal}
              challengeSaved={challenge.view.savedVnd}
              isVI={isVI}
            />
          </div>
        )}
      </div>

      {/* ── Modals ──────────────────────────────────────────────────────────── */}

      {showIncome && (
        <DModal
          onClose={() => setShowIncome(false)}
          title={plan ? (isVI ? 'Sửa thu nhập' : 'Edit income') : (isVI ? 'Thêm thu nhập' : 'Set income')}
          width={380}
        >
          <div style={{ display: 'grid', gap: 14 }}>
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={labelStyle}>{isVI ? 'Thu nhập tháng (VND)' : 'Monthly income (VND)'}</span>
              <input
                type="text"
                inputMode="numeric"
                value={formatIntVN(incomeVal)}
                onChange={e => setIncomeVal(parseIntVN(e.target.value))}
                autoFocus
                placeholder={isVI ? 'VD: 45.000.000' : 'e.g. 45.000.000'}
                className="cn-input tabular"
              />
            </label>
            {incomeVal && Number(incomeVal) > 0 && (
              <div style={{ background: 'var(--c-navy-tint)', borderRadius: 8, padding: '6px 10px', fontSize: 12, color: 'var(--c-navy)', fontVariantNumeric: 'tabular-nums' }}>
                {fmt(Number(incomeVal))}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button onClick={() => setShowIncome(false)} style={{ ...btnBase, flex: 1, padding: '10px 14px', background: 'transparent', color: 'var(--c-ink)', border: '1px solid var(--c-line)' }}>{isVI ? 'Hủy' : 'Cancel'}</button>
              <PendingButton pending={saving} pendingLabel={isVI ? 'Đang lưu...' : 'Saving...'} onClick={handleSetIncome} disabled={!incomeVal || Number(incomeVal) <= 0} style={{ ...btnBase, flex: 2, padding: '10px 14px', background: 'var(--c-btn-primary)', color: '#fff', opacity: !incomeVal || Number(incomeVal) <= 0 ? 0.6 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                {isVI ? 'Lưu' : 'Save'}
              </PendingButton>
            </div>
          </div>
        </DModal>
      )}

      {showDelete && (
        <DModal onClose={() => setShowDelete(false)} title={isVI ? 'Xóa kế hoạch tháng?' : 'Delete monthly plan?'} width={400}>
          <div style={{ display: 'grid', gap: 16 }}>
            <div style={{ padding: '12px 14px', background: 'var(--c-neg-tint,#fef2f2)', borderRadius: 10, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <X size={16} color="var(--c-neg)" strokeWidth={2.2} style={{ flexShrink: 0, marginTop: 1 }} />
              <p style={{ margin: 0, fontSize: 13, color: 'var(--c-neg)', lineHeight: 1.5 }}>
                {isVI ? `Toàn bộ dữ liệu kế hoạch cho ${monthLabel} sẽ bị xoá vĩnh viễn.` : `All plan data for ${monthLabel} will be permanently deleted.`}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setShowDelete(false)} style={{ ...btnBase, flex: 1, padding: '10px 14px', background: 'transparent', color: 'var(--c-ink)', border: '1px solid var(--c-line)' }}>{isVI ? 'Huỷ' : 'Cancel'}</button>
              <PendingButton pending={saving} pendingLabel={isVI ? 'Đang xoá...' : 'Deleting...'} icon={<TrashIcon size={14} />} onClick={handleDeletePlan} style={{ ...btnBase, flex: 2, padding: '10px 14px', background: 'var(--c-neg-fill)', color: '#fff' }}>
                {isVI ? 'Xóa kế hoạch' : 'Delete plan'}
              </PendingButton>
            </div>
          </div>
        </DModal>
      )}

      {overrideModal && (
        <DModal onClose={() => setOverrideModal(null)} title={isVI ? 'Ghi đè số tiền' : 'Override amount'} width={340}>
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ fontSize: 13, color: 'var(--c-muted)', fontWeight: 500 }}>{overrideModal.name}</div>
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={labelStyle}>{isVI ? 'Số tiền tháng này (VND)' : 'Amount this month (VND)'}</span>
              <input type="text" inputMode="numeric" value={formatIntVN(overrideVal)} onChange={e => setOverrideVal(parseIntVN(e.target.value))} autoFocus className="cn-input tabular" />
            </label>
            {overrideVal && Number(overrideVal) > 0 && (
              <div style={{ background: 'var(--c-navy-tint)', borderRadius: 8, padding: '6px 10px', fontSize: 12, color: 'var(--c-navy)', fontVariantNumeric: 'tabular-nums' }}>
                {fmt(Number(overrideVal))}
              </div>
            )}
            <button onClick={() => setOverrideVal(String(overrideModal.defaultAmount))} style={{ alignSelf: 'flex-start', fontSize: 11, padding: '4px 8px', background: 'transparent', border: '1px solid var(--c-line)', borderRadius: 6, color: 'var(--c-navy)', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 500 }}>
              {isVI ? 'Mặc định' : 'Default'}: {fmtCompact(overrideModal.defaultAmount, locale)}
            </button>
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button onClick={() => setOverrideModal(null)} style={{ ...btnBase, flex: 1, padding: '10px 14px', background: 'transparent', color: 'var(--c-ink)', border: '1px solid var(--c-line)' }}>{isVI ? 'Hủy' : 'Cancel'}</button>
              <PendingButton pending={saving} pendingLabel={isVI ? 'Đang lưu...' : 'Saving...'} onClick={handleSaveOverride} disabled={!overrideVal || Number(overrideVal) <= 0} style={{ ...btnBase, flex: 2, padding: '10px 14px', background: 'var(--c-btn-primary)', color: '#fff', opacity: !overrideVal || Number(overrideVal) <= 0 ? 0.6 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                {isVI ? 'Lưu' : 'Save'}
              </PendingButton>
            </div>
          </div>
        </DModal>
      )}

      {otherModal !== null && (
        <DModal
          onClose={() => setOtherModal(null)}
          title={'id' in otherModal && otherModal.id ? (isVI ? 'Sửa khoản chi' : 'Edit expense') : (isVI ? 'Thêm khoản chi' : 'Add expense')}
          width={380}
        >
          <div style={{ display: 'grid', gap: 14 }}>
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={labelStyle}>{isVI ? 'Mô tả' : 'Description'}</span>
              <input value={otherDesc} onChange={e => setOtherDesc(e.target.value)} autoFocus placeholder={isVI ? 'VD. Mua laptop...' : 'e.g. Buy laptop...'} className="cn-input" />
            </label>
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={labelStyle}>{isVI ? 'Số tiền (VND)' : 'Amount (VND)'}</span>
              <input type="text" inputMode="numeric" value={formatIntVN(otherAmt)} onChange={e => setOtherAmt(parseIntVN(e.target.value))} placeholder="0" className="cn-input tabular" />
            </label>
            {otherAmt && Number(otherAmt) > 0 && (
              <div style={{ background: 'var(--c-navy-tint)', borderRadius: 8, padding: '6px 10px', fontSize: 12, color: 'var(--c-navy)', fontVariantNumeric: 'tabular-nums' }}>
                {fmt(Number(otherAmt))}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button onClick={() => setOtherModal(null)} style={{ ...btnBase, flex: 1, padding: '10px 14px', background: 'transparent', color: 'var(--c-ink)', border: '1px solid var(--c-line)' }}>{isVI ? 'Hủy' : 'Cancel'}</button>
              <PendingButton pending={saving} pendingLabel={isVI ? 'Đang lưu...' : 'Saving...'} onClick={handleOtherSave} disabled={!otherDesc.trim() || !otherAmt || Number(otherAmt) <= 0} style={{ ...btnBase, flex: 2, padding: '10px 14px', background: 'var(--c-btn-primary)', color: '#fff', opacity: !otherDesc.trim() || !otherAmt || Number(otherAmt) <= 0 ? 0.6 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                {isVI ? 'Lưu' : 'Save'}
              </PendingButton>
            </div>
          </div>
        </DModal>
      )}

      {otherDelete.dialog}

      {showFEManage && (
        <DModal onClose={() => setShowFEManage(false)} title={isVI ? 'Quản lý chi phí cố định' : 'Manage fixed expenses'} width={460}>
          <FixedExpenseManager onChange={onRefresh} onToast={onToast} />
        </DModal>
      )}

      <AddInsuranceMemberModal
        open={showAddInsurance}
        desktop
        locale={locale}
        onClose={() => setShowAddInsurance(false)}
        onCreated={() => { onRefresh(); onToast(isVI ? 'Đã thêm thành viên' : 'Member added') }}
      />

      {showRSManage && (
        <DModal onClose={() => setShowRSManage(false)} title={isVI ? 'Tiết kiệm định kỳ' : 'Recurring savings'} width={460}>
          <RecurringSavingManager goals={goals} viewedMonth={`${year}-${String(month).padStart(2, '0')}`} onChange={onRefresh} onToast={onToast} editSavingId={rsEditId} />
        </DModal>
      )}

      {/* Record buy → the canonical Add-Transaction sheet, opened in edit mode on
          the planned DCA row so saving completes that same transaction. */}
      <AddTransactionSheet
        open={!!buyEdit || !!prefillTx}
        existing={buyEdit}
        prefill={prefillTx}
        depositOnly={!!prefillTx}
        pendingRecurring={prefillPending}
        record={recordCtx}
        desktop
        onClose={() => { setBuyEdit(null); setPrefillTx(null) }}
        // The buy we were editing is gone: reload the plan so the list stops
        // offering a row the server no longer has (#721).
        onStale={() => { setBuyEdit(null); setPrefillTx(null); onRefresh() }}
        onSaved={(summary) => {
          const wasBuy = !!buyEdit
          setBuyEdit(null); setPrefillTx(null); onRefresh()
          onToast(wasBuy ? (isVI ? 'Đã ghi nhận giao dịch mua' : 'Purchase recorded') : depositToast(summary, isVI))
        }}
      />

      {park.dialogs}
    </div>
  )
}
