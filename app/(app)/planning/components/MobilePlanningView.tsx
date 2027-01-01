'use client'

import { useState } from 'react'
import { useLocale } from 'next-intl'
import { Target, Shield, ShoppingCart, Plus, Settings } from 'lucide-react'
import { fmt, fmtCompact } from '@/lib/formatters'
import FixedExpenseManager from './FixedExpenseManager'
import SavingsChallengeCard from '@/components/challenge/SavingsChallengeCard'
import RecurringManager from './RecurringManager'
import { useParkDca } from './useParkDca'
import DebtInstallmentNote from './DebtInstallmentNote'
import { FixedSplitNote } from './planNotes'
import { IncomeDetails, PendingTax } from './IncomeTax'
import type { TaxAnswers } from '@/lib/taxSettlements'
import AddInsuranceMemberModal from '@/app/assets/components/AddInsuranceMemberModal'
import { EditIcon, TrashIcon } from './planningIcons'
import { PlanLineItem } from './planningRows'
import { NoPlanState, PlanErrorState, SalaryCard, AllocationSummaryCard, FixedExpIcon, BudgetSection } from './planningCards'
import { useDeleteOtherExpense } from './useDeleteOtherExpense'
import { Sheet, SalarySheet, DeletePlanSheet, OtherExpenseSheet, SimpleOverrideSheet } from './planningSheets'
import { type GoalItem } from '@/lib/planning'
import { usePlanningDerivations } from '../usePlanningDerivations'
import { usePlanningActions, type OverrideType } from '../usePlanningActions'
import { useContributionSheet } from './useContributionSheet'
import { monthLabel as formatMonthLabel, monthInText, fixedExpenseRow, insuranceRow, planIncome, savedPercent, savedPercentNote } from '@/features/planning/planModel'
import { useGoalPlan, type RecurringTarget } from './useGoalPlan'
import PlanOverview from './PlanOverview'
import InsurancePlanNote from './InsurancePlanNote'
import { businessYearMonth } from '@/lib/dates'
import AdjustAllocation from './AdjustAllocation'
import InsuranceShortfallNotice from './InsuranceShortfallNotice'
import { MobilePlanningSkeleton } from './PlanningSkeleton'
import type {
  MonthlyPlan, FundInvestment, DirectSaving, FixedExpense,
  InsuranceMember, OtherExpense, RecurringSaving, RecurringSavingOverride, RecurringFulfillment, DcaSkip, DcaPlanLine, Fund, Goal, DebtInstallment,
} from '@/features/planning/contracts'
import type { SavingsChallengeState } from '@/features/challenge/useSavingsChallenge'

// ─── Types ────────────────────────────────────────────────────────────────────

interface Props {
  month: number
  year: number
  plan: MonthlyPlan | null
  // The last income before a month with no plan; the income sheet opens on it.
  suggestedIncome?: number | null
  /** The month that income was entered for, YYYY-MM. */
  suggestedIncomeFrom?: string | null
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
  dcaPlans: DcaPlanLine[]
  funds: Fund[]
  goals: Goal[]
  loading?: boolean
  error?: boolean
  onRetry?: () => void
  onPlanCreated: (plan: MonthlyPlan) => void
  onPlanDeleted: () => void
  // The server took the save: show the new figure without waiting for a reload.
  onIncomeSaved: (salaryVnd: number, answers?: TaxAnswers) => void
  onOtherExpenseSaved: (row: OtherExpense) => void
  onOtherExpenseDeleted: (id: string) => void
  onRefresh: () => void
  onCreateGoal: () => void
  onToast: (msg: string) => void
  challenge: SavingsChallengeState
}

type SheetState =
  | null
  | { type: 'salary' }
  | { type: 'delete-plan' }
  | { type: 'override-fe'; expense: FixedExpense }
  | { type: 'override-ins'; member: InsuranceMember }
  | { type: 'override-rec'; item: GoalItem }
  | { type: 'other-expense'; existing: OtherExpense | null }
  | { type: 'manage-fixed' }
  | { type: 'manage-recurring'; target: RecurringTarget }

// ─── Main MobilePlanningView ──────────────────────────────────────────────────

export default function MobilePlanningView({
  month, year, plan, suggestedIncome = null, suggestedIncomeFrom = null, investments, savings, fixedExpenses, debtInstallments = [], insuranceMembers, otherExpenses,
  recurringSavings, recurringSavingOverrides, recurringFulfillments, dcaSkips, dcaPlans, funds, goals, loading, error,
  onRetry, onPlanCreated, onPlanDeleted, onIncomeSaved, onOtherExpenseSaved, onOtherExpenseDeleted, onRefresh: reloadPlan, onCreateGoal, onToast, challenge,
}: Props) {
  const locale = useLocale()
  const isVI = locale === 'vi'
  const [sheet, setSheet] = useState<SheetState>(null)
  // The one-off just saved, tinted so it is easy to find in the list.
  const [savedOtherId, setSavedOtherId] = useState<string | null>(null)
  // Recording a DCA buy opens the canonical Add-Transaction sheet in edit mode,
  // pre-filled from the planned investment, so saving completes that same
  // planned row (PUT) rather than adding a duplicate contribution.
  const [showAddInsurance, setShowAddInsurance] = useState(false)
  const [overrideTarget, setOverrideTarget] = useState<{ type: OverrideType; id: string; name: string; defaultAmount: number; amount?: number } | null>(null)

  const monthLabel = formatMonthLabel(month, year, isVI)


  // ─── Computed totals ────────────────────────────────────────────────────────

  // Derived model shared with the desktop view via usePlanningDerivations (#467).
  const {
    byGoal,
    totalGoals, totalFixed, totalInsurance, totalOther, totalOutflow, remaining, totalDebt,
  } = usePlanningDerivations({
    plan, investments, savings, fixedExpenses, debtInstallments, insuranceMembers, otherExpenses,
    recurringSavings, recurringSavingOverrides, recurringFulfillments, dcaSkips, dcaPlans, funds, goals, isVI,
    ym: `${year}-${String(month).padStart(2, '0')}`,
    challengeSavedVnd: challenge.view.savedVnd,
  })
  const fixedLineCount = fixedExpenses.length + debtInstallments.length
  const saved = { goals: totalGoals, insurance: totalInsurance, challenge: challenge.view.savedVnd }
  const income = plan ? planIncome(plan).available : 0
  const savedPct = plan ? savedPercent(saved, income) : null

  // ─── Skip/restore handlers ─────────────────────────────────────────────────
  // Shared with the desktop view via usePlanningActions so both surfaces stay
  // in lock-step (#467).
  const actions = usePlanningActions({ plan, isVI, onRefresh: reloadPlan, onToast })
  // Every sheet below reports a save through this, so none can forget the
  // Overview's cached snapshot.
  const onRefresh = actions.refreshAfterWrite
  const otherDelete = useDeleteOtherExpense({ planId: plan?.id, isVI, variant: 'sheet', onDeleted: onOtherExpenseDeleted, onToast })
  const park = useParkDca({ planId: plan?.id, isVI, variant: 'sheet', onRefresh, onToast, unparkDca: actions.unparkDca })
  const contribution = useContributionSheet({ plan, investments, month, year, isVI, onRefresh, onToast })
  const handleSkipFE = actions.skipFixedExpense
  const handleRestoreFE = actions.restoreFixedExpense
  const handleSkipIns = actions.skipInsurance
  const handleRestoreIns = actions.restoreInsurance
  function openOverrideLine(item: GoalItem) {
    const id = item.recurringId ?? item.fundId
    if (!id) return
    setOverrideTarget({ type: item.isFundDca ? 'dca' : 'rec', id, name: item.name, defaultAmount: item.baseAmount ?? item.amount, amount: item.amount })
    setSheet({ type: 'override-rec', item })
  }

  const goalPlan = useGoalPlan({
    desktop: false, isVI, year, month, ready: !loading && !error && !!plan, byGoal, goals, actions, contribution, park,
    onAdjust: openOverrideLine, onManage: (target) => setSheet({ type: 'manage-recurring', target }), onChanged: onRefresh, onCreateGoal,
  })
  const { when } = goalPlan
  const ownMonth = monthInText(month, year, isVI)
  const now = businessYearMonth()
  const current = month === now.month && year === now.year

  // ─── Override sheet helpers ────────────────────────────────────────────────

  function openOverrideFE(expense: FixedExpense) {
    setOverrideTarget({ type: 'fe', id: expense.expense_id, name: expense.expense_name, defaultAmount: fixedExpenseRow(expense).overrideDefault })
    setSheet({ type: 'override-fe', expense })
  }

  function openOverrideIns(member: InsuranceMember) {
    setOverrideTarget({ type: 'ins', id: member.member_id, name: member.member_name, defaultAmount: insuranceRow(member).overrideDefault })
    setSheet({ type: 'override-ins', member })
  }

  // The single source of truth for an override write lives in usePlanningActions;
  // this closes the sheet on success. SimpleOverrideSheet stays presentational.
  async function handleOverrideSave(amount: number) {
    if (!overrideTarget) return
    const ok = await actions.saveOverride({ type: overrideTarget.type, id: overrideTarget.id, amount })
    if (ok) { setSheet(null); setOverrideTarget(null) }
  }

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="md:hidden" style={{ background: 'var(--c-canvas)', minHeight: '100%' }}>
      {/* The side padding gives way below 360px, and the column never grows past
          the screen: at 320px a card's content pushed it off the right edge. */}
      <div style={{ padding: '4px clamp(0px, calc((100vw - 320px) * 0.4), 16px) 100px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10 }}>
        {loading ? (
          <MobilePlanningSkeleton income={plan ? income : undefined} isVI={isVI} />
        ) : error ? (
          <PlanErrorState isVI={isVI} onRetry={onRetry} />
        ) : !plan ? (
          <NoPlanState monthLabel={monthLabel} isVI={isVI} onSetSalary={() => setSheet({ type: 'salary' })} />
        ) : (
          <>
            {/* Salary card */}
            <SalaryCard
              amount={income}
              details={<IncomeDetails plan={plan} isVI={isVI} />}
              isVI={isVI}
              onEdit={() => setSheet({ type: 'salary' })}
              onDelete={() => setSheet({ type: 'delete-plan' })}
            />

            <PendingTax plan={plan} isVI={isVI} onSaved={onIncomeSaved} />

            {/* Summary strip */}
            <div data-testid="mobile-summary-strip" style={{
              border: '1px solid var(--c-line)',
              borderRadius: 16, boxShadow: 'var(--shadow-card)',
              display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 1, overflow: 'hidden', background: 'var(--c-line)',
            } as React.CSSProperties}>
              {[
                { l: isVI ? 'Phân bổ dự kiến' : 'Allocated', v: fmtCompact(totalOutflow, locale), c: 'var(--c-ink)' },
                { l: isVI ? 'Còn lại chưa phân bổ' : 'Remaining', v: fmtCompact(remaining, locale), c: remaining >= 0 ? 'var(--c-ink)' : 'var(--c-neg)' },
                { l: isVI ? 'Tỷ lệ tiết kiệm' : 'Saved %', v: savedPct != null ? `${savedPct}%` : '—', c: 'var(--c-navy)' },
              ].map((k, i) => (
                <div key={i} style={{ background: 'var(--c-card)', padding: '10px 12px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  <div style={{ fontSize: 11, lineHeight: 1.35, color: 'var(--c-muted)' }}>{k.l}</div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: k.c, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
                    {k.v}
                  </div>
                </div>
              ))}
              <PlanOverview totals={goalPlan.totals} savedNote={savedPercentNote(saved, isVI)} isVI={isVI} pad={12} />
            </div>

            <AdjustAllocation
              desktop={false} isVI={isVI} planId={plan.id} month={month} year={year}
              income={income} taxed={planIncome(plan).adjustment < 0} remaining={remaining} byGoal={byGoal} otherExpenses={otherExpenses}
              recurringOverrides={recurringSavingOverrides}
              locked={{ fixed: totalFixed - totalDebt, debt: totalDebt, insurance: totalInsurance, challenge: challenge.view.savedVnd }}
              onSaved={onRefresh}
            />

            <InsuranceShortfallNotice collapsible members={insuranceMembers} month={month} year={year} isVI={isVI} onAdjust={openOverrideIns} />

            {/* Allocation summary card */}
            <AllocationSummaryCard
              salary={income}
              totalGoals={totalGoals}
              totalFixed={totalFixed}
              totalInsurance={totalInsurance}
              totalOther={totalOther}
              challengeSaved={challenge.view.savedVnd}
              isVI={isVI}
            />

            {/* By goal section */}
            <BudgetSection
              icon={Target}
              iconColor="var(--c-navy)"
              title={isVI ? 'Theo mục tiêu' : 'By goal'}
              count={`${byGoal.length} ${isVI ? 'mục tiêu' : byGoal.length === 1 ? 'goal' : 'goals'}`}
              total={totalGoals}
              testId="section-by-goal"
              action={
                <button
                  data-testid="mobile-manage-savings"
                  onClick={() => setSheet({ type: 'manage-recurring', target: { tab: 'saving' } })}
                  aria-label={isVI ? 'Quản lý khoản định kỳ' : 'Manage recurring items'}
                  style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 8px', fontSize: 12, fontWeight: 600, color: 'var(--c-navy)', background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit', borderRadius: 6 }}
                >
                  <Settings size={14} />
                  {isVI ? 'Quản lý' : 'Manage'}
                </button>
              }
            >
              {goalPlan.section}
            </BudgetSection>

            {/* Fixed expenses section */}
            <BudgetSection
                icon={FixedExpIcon}
                iconColor="var(--c-accent-fixed)"
                title={isVI ? 'Chi phí cố định' : 'Fixed expenses'}
                count={`${fixedLineCount} ${isVI ? 'khoản' : fixedLineCount === 1 ? 'item' : 'items'}`}
                total={totalFixed}
                testId="section-fixed-expenses"
                action={
                  <button
                    data-testid="mobile-manage-fixed"
                    onClick={() => setSheet({ type: 'manage-fixed' })}
                    aria-label={isVI ? 'Quản lý chi phí cố định' : 'Manage fixed expenses'}
                    style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 8px', fontSize: 12, fontWeight: 600, color: 'var(--c-navy)', background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit', borderRadius: 6 }}
                  >
                    <Settings size={14} />
                    {isVI ? 'Quản lý' : 'Manage'}
                  </button>
                }
              >
                {totalDebt > 0 && <FixedSplitNote living={totalFixed - totalDebt} debt={totalDebt} isVI={isVI} />}
                {fixedLineCount === 0 && (
                  <div style={{ padding: '14px', fontSize: 13, color: 'var(--c-muted)' }}>
                    {isVI ? 'Chưa có chi phí cố định nào' : 'No fixed expenses yet'}
                  </div>
                )}
                {fixedExpenses.map((fe, i) => {
                  const row = fixedExpenseRow(fe)
                  const secondary = row.skipped
                    ? (isVI ? `Bỏ qua ${when}` : `Skipped ${when}`)
                    : row.overridden ? (isVI ? `Đã điều chỉnh riêng · mặc định ${fmt(fe.amount_vnd)}` : `Own amount · default ${fmt(fe.amount_vnd)}`) : null
                  return (
                    <PlanLineItem
                      key={fe.expense_id}
                      primary={fe.expense_name}
                      secondary={secondary}
                      amount={row.amount}
                      muted={row.skipped}
                      overridden={row.overridden}
                      last={i === fixedExpenses.length - 1 && debtInstallments.length === 0}
                      isVI={isVI} when={when}
                      onSkip={() => handleSkipFE(fe)}
                      onRestore={() => handleRestoreFE(fe)}
                      onOverride={() => openOverrideFE(fe)}
                    />
                  )
                })}
                {debtInstallments.map((d, i) => (
                  <PlanLineItem
                    key={`debt-${d.debt_id}`}
                    primary={d.debt_name}
                    secondary={<DebtInstallmentNote paid={d.paid} isVI={isVI} />}
                    amount={d.amount_vnd}
                    last={i === debtInstallments.length - 1}
                    isVI={isVI} when={when}
                    readOnly
                  />
                ))}
              </BudgetSection>

            {/* Insurance section */}
            {/* Shown even with no members (parity with desktop + the other
                sections) so insurance isn't a hidden dead-end — Add member opens
                the same modal the dashboard uses. */}
            <BudgetSection
                icon={Shield}
                iconColor="var(--c-accent-insurance)"
                title={isVI ? 'Bảo hiểm' : 'Insurance'}
                count={`${insuranceMembers.length} ${isVI ? 'thành viên' : insuranceMembers.length === 1 ? 'member' : 'members'}`}
                total={totalInsurance}
                testId="section-insurance"
                action={
                  <button
                    data-testid="mobile-add-insurance"
                    onClick={() => setShowAddInsurance(true)}
                    aria-label={isVI ? 'Thêm thành viên bảo hiểm' : 'Add insurance member'}
                    style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 8px', fontSize: 12, fontWeight: 600, color: 'var(--c-navy)', background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit', borderRadius: 6 }}
                  >
                    <Plus size={14} strokeWidth={2.4} />
                    {isVI ? 'Thêm' : 'Add'}
                  </button>
                }
              >
                {insuranceMembers.length === 0 && (
                  <div style={{ padding: '14px', fontSize: 13, color: 'var(--c-muted)' }}>
                    {isVI ? 'Chưa có thành viên bảo hiểm nào' : 'No insurance members yet'}
                  </div>
                )}
                {insuranceMembers.map((m, i) => {
                  const row = insuranceRow(m)
                  return (
                    <PlanLineItem
                      key={m.member_id}
                      primary={m.member_name}
                      secondary={<InsurancePlanNote member={m} isVI={isVI} when={when} current={current} relationship />}
                      amount={row.amount}
                      muted={row.excluded}
                      overridden={row.overridden}
                      last={i === insuranceMembers.length - 1}
                      isVI={isVI} when={when}
                      onSkip={() => handleSkipIns(m)}
                      onRestore={() => handleRestoreIns(m)}
                      onOverride={() => openOverrideIns(m)}
                    />
                  )
                })}
              </BudgetSection>

            {/* Other expenses section */}
            <BudgetSection
              icon={ShoppingCart}
              iconColor="var(--c-accent-other)"
              title={isVI ? 'Khoản khác' : 'Other'}
              count={`${otherExpenses.length} ${isVI ? 'khoản' : otherExpenses.length === 1 ? 'one-off' : 'one-offs'}`}
              total={totalOther}
              testId="section-other"
            >
              {otherExpenses.map((o, i) => (
                <div
                  key={o.id}
                  style={{
                    padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 8,
                    background: o.id === savedOtherId ? 'var(--c-pos-tint)' : undefined,
                    borderBottom: i === otherExpenses.length - 1 ? 'none' : '1px solid var(--c-line)',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, lineHeight: 1.4, overflowWrap: 'anywhere', color: 'var(--c-ink)' }}>
                      {o.description}
                    </div>
                    {/* Under the name: beside two 44px buttons it left the name no room. */}
                    <div style={{ marginTop: 2, fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: 'var(--c-ink)' }}>
                      {fmt(o.amount_vnd)}
                    </div>
                  </div>
                  <button
                    onClick={() => { setSheet({ type: 'other-expense', existing: o }) }}
                    aria-label={isVI ? 'Sửa khoản chi' : 'Edit expense'}
                    style={{ minWidth: 44, minHeight: 44, border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 4, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                  >
                    <EditIcon size={14} color="var(--c-muted)" />
                  </button>
                  <button
                    onClick={() => otherDelete.askDelete(o)}
                    aria-label={isVI ? 'Xoá khoản chi' : 'Delete expense'}
                    style={{ minWidth: 44, minHeight: 44, border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 4, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                  >
                    <TrashIcon size={14} color="var(--c-neg)" />
                  </button>
                </div>
              ))}
              <div style={{ padding: '6px 14px 10px' }}>
                <button
                  onClick={() => { setSheet({ type: 'other-expense', existing: null }) }}
                  style={{
                    minHeight: 44, padding: 0, fontSize: 13, fontWeight: 600, color: 'var(--c-navy)',
                    border: 'none', background: 'transparent', cursor: 'pointer',
                    fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 4,
                  }}
                >
                  <Plus size={12} strokeWidth={2.4} />
                  {isVI ? 'Thêm khoản' : 'Add item'}
                </button>
              </div>
            </BudgetSection>
          </>
        )}

        {/* The savings challenge stands outside the plan: it is a habit, not a
            line of the budget, so a month with no salary entered still runs one. */}
        <div style={{ marginTop: 16 }}>
          <SavingsChallengeCard year={year} month={month} state={challenge} folded />
        </div>
      </div>

      {/* ─── Salary sheet ──────────────────────────────────────────────────── */}
      <SalarySheet
        open={sheet?.type === 'salary'}
        onClose={() => setSheet(null)}
        plan={plan}
        suggestedIncome={suggestedIncome}
        suggestedIncomeFrom={suggestedIncomeFrom}
        month={month}
        year={year}
        onPlanCreated={onPlanCreated}
        onIncomeSaved={onIncomeSaved}
        onToast={onToast}
      />

      {/* ─── Delete plan sheet ─────────────────────────────────────────────── */}
      {plan && (
        <DeletePlanSheet
          open={sheet?.type === 'delete-plan'}
          onClose={() => setSheet(null)}
          monthLabel={monthLabel}
          onPlanDeleted={onPlanDeleted}
          planId={plan.id}
          onToast={onToast}
        />
      )}

      {/* ─── Override sheet ────────────────────────────────────────────────── */}
      {overrideTarget && plan && (
        <SimpleOverrideSheet
          open={sheet?.type === 'override-fe' || sheet?.type === 'override-ins' || sheet?.type === 'override-rec'}
          onClose={() => { setSheet(null); setOverrideTarget(null) }}
          name={overrideTarget.name}
          type={overrideTarget.type}
          month={ownMonth}
          defaultAmount={overrideTarget.defaultAmount}
          amount={overrideTarget.amount}
          isVI={isVI}
          onSaved={handleOverrideSave}
        />
      )}

      {/* ─── Other expense sheet ───────────────────────────────────────────── */}
      {plan && (
        <OtherExpenseSheet
          open={sheet?.type === 'other-expense'}
          onClose={() => setSheet(null)}
          existing={sheet?.type === 'other-expense' ? sheet.existing : null}
          planId={plan.id}
          month={ownMonth}
          onSaved={(row) => {
            if (!row) return onRefresh()
            setSavedOtherId(row.id)
            onOtherExpenseSaved(row)
          }}
          onToast={onToast}
        />
      )}

      {otherDelete.dialog}

      {/* ─── Manage fixed expenses sheet ───────────────────────────────────── */}
      <Sheet
        open={sheet?.type === 'manage-fixed'}
        onClose={() => setSheet(null)}
        title={isVI ? 'Quản lý chi phí cố định' : 'Manage fixed expenses'}
      >
        {sheet?.type === 'manage-fixed' && (
          <FixedExpenseManager onChange={onRefresh} onToast={onToast} variant="sheet" />
        )}
      </Sheet>

      {/* ─── Manage recurring savings sheet ─────────────────────────────────── */}
      <Sheet
        open={sheet?.type === 'manage-recurring'}
        onClose={() => setSheet(null)}
        title={isVI ? 'Khoản định kỳ' : 'Recurring items'}
      >
        {sheet?.type === 'manage-recurring' && (
          <RecurringManager goals={goals} year={year} month={month} lines={plan ? byGoal.flatMap((g) => g.items) : null} target={sheet.target} onChange={onRefresh} onToast={onToast} variant="sheet" />
        )}
      </Sheet>

      {contribution.sheet}
      {goalPlan.dialogs}

      {park.dialogs}

      <AddInsuranceMemberModal
        open={showAddInsurance}
        locale={locale}
        onClose={() => setShowAddInsurance(false)}
        onCreated={() => { onToast(isVI ? 'Đã thêm thành viên' : 'Member added'); onRefresh() }}
      />
    </div>
  )
}
