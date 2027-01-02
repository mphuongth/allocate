'use client'

import { useState, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { Plus, ArrowDownToLine } from 'lucide-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations, useLocale } from 'next-intl'
import { toast } from 'sonner'
import { useNavigation } from '@/components/navigation/NavigationContext'
import { CreateGoalSheet } from './components/CreateGoalSheet'
import FirstGoalCard from './components/FirstGoalCard'
import { DashboardSkeleton, DesktopDashboardSkeleton } from './components/Skeletons'
import { CairnLoader } from '@/components/ui/CairnLoader'
import AssetChangeSection from './components/AssetChangeSection'
import NetWorthCard from './components/NetWorthCard'
import GoalCard from './components/GoalCard'
import UnallocatedSection from './components/UnallocatedSection'
import InsuranceCard from './components/InsuranceCard'
import InsuranceDetailSheet from './components/InsuranceDetailSheet'
import DebtsSection from './components/DebtsSection'
import LoansGivenSection from './components/LoansGivenSection'
import BonusesSection from './components/BonusesSection'
import { SellWithdrawSheet, type SellItem } from './components/SellWithdrawSheet'
import GoalDetailSheet from './components/GoalDetailSheet'
import { useGoalUrl } from './components/useGoalUrl'
import AssignGoalSheet from './components/AssignGoalSheet'
import DownloadReportSheet from './components/DownloadReportSheet'
import EditHoldingSheet, { type EditHoldingTarget } from './components/EditHoldingSheet'
import AddTransactionSheet, { type PrefillTransaction, type EditableTransaction } from './components/AddTransactionSheet'
import RecentActivityCard from './components/RecentActivityCard'
import AttentionCard from './components/AttentionCard'
import { attentionItems, type AttentionItem } from '@/features/dashboard/attention'
import { useMonthStanding } from '@/features/planning/useMonthStanding'
import MonthPlanCard from './components/MonthPlanCard'
import ChallengeSlot from '@/components/challenge/ChallengeSlot'
import ChallengeTodayCard from '@/components/challenge/ChallengeTodayCard'
import { useSavingsChallenge } from '@/features/challenge/useSavingsChallenge'
import { businessYearMonth } from '@/lib/dates'
import { MaturityResolveSheet, MaturityResolveModal } from './components/MaturityResolveSheet'
import { MATURING_COUNT_EVENT } from '@/lib/maturity'
import { collapseUnallocatedBooks } from '@/features/dashboard/unallocatedBooks'
import { computeAllocationTotals } from '@/features/dashboard/overviewData'
import { useOverviewData } from '@/features/dashboard/useOverviewData'
import { useFundPurchaseHistory } from '@/features/dashboard/useFundPurchaseHistory'
import {
  isDashboardEmpty,
  needsFirstInvestment,
  reportPreviewStats,
  sortGoals,
  tagNonFunds,
  maturingDeposits as deriveMaturingDeposits,
  mergeClusterSummaries,
  goalSiblingInvRows,
  goalHeldSiblings,
  hasSoldEverything,
  findFund,
  nonFundToSellItem,
  sellItemForFund,
  sellItemForMaturingDeposit,
  type SortValue,
  type MaturingDep,
  estimateToEditable,
} from '@/features/dashboard/dashboardModel'
import { type ChartScope, type TimeRange } from './components/netWorthHistory'
import { useNetWorthHistory } from './components/useNetWorthHistory'
import { fmtTimeAgo } from '@/lib/formatters'
import { assignInvestmentToGoal } from '@/lib/assignToGoal'

import TransactionHistorySheet from './components/TransactionHistorySheet'
import DesktopNetWorthPanel from './components/DesktopNetWorthPanel'
import DesktopGoalCard from './components/DesktopGoalCard'
import DesktopInsuranceList from './components/DesktopInsuranceList'
import DesktopInsuranceDetail from './components/DesktopInsuranceDetail'
import InsuranceEmpty from './components/InsuranceEmpty'
import AddInsuranceMemberModal from './components/AddInsuranceMemberModal'
import OverviewNotice from './components/OverviewNotice'
import SoldEverythingCard from './components/SoldEverythingCard'
import FirstInvestmentCard from './components/FirstInvestmentCard'
import { OverviewEmptyState } from './components/OverviewEmptyState'
import SortDropdown from './components/SortDropdown'
import DashboardColumns from './components/DashboardColumns'
import DesktopGoalDetail from './components/DesktopGoalDetail'
import type { FundBreakdownItem, NonFundUnallocatedItem } from '@/features/dashboard/contracts'
import { fmtFundPriceTime } from '@/lib/priceSource'

// The very query Tailwind's `md:` compiles to, so this and the CSS-toggled chrome
// around it cannot pick different layouts. Read as a store, not in an effect: the
// first render in the browser is already the right one (#868).
const DESKTOP = '(min-width: 48rem)'

function subscribeToDesktop(onChange: () => void): () => void {
  const mq = window.matchMedia(DESKTOP)
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}

function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribeToDesktop, () => window.matchMedia(DESKTOP).matches, () => false)
}

export default function DashboardClient({ userId }: { userId: string }) {
  const t = useTranslations('dashboard')
  const tc = useTranslations('common')
  const locale = useLocale()
  const { userName, setMobileTopBar, openTransactions } = useNavigation()
  const isDesktop = useIsDesktop()
  const router = useRouter()
  // A debt or loan opened from an alert; its section shows the dialog.
  const [openDebtId, setOpenDebtId] = useState<string | null>(null)
  const [openLoanId, setOpenLoanId] = useState<string | null>(null)
  const fundHistory = useFundPurchaseHistory()
  const [goalPickerFundId, setGoalPickerFundId] = useState<string | null>(null)
  const [goalPickerFundItem, setGoalPickerFundItem] = useState<{ name: string; value: number; type: string } | null>(null)
  const [nonFundPickerTxId, setNonFundPickerTxId] = useState<string | null>(null)
  const [nonFundPickerItem, setNonFundPickerItem] = useState<{ name: string; value: number; type: string } | null>(null)
  const [goalSort, setGoalSort] = useState<SortValue>('manual')

  // Today's step of the savings challenge. The business month, not the browser's
  // — between 00:00 and 06:59 Vietnam time a UTC-derived month is still the
  // previous one on the 1st, which would ask the user to tick a day of a month
  // the rest of the app has already left (#591).
  const businessMonth = businessYearMonth()
  const challenge = useSavingsChallenge(businessMonth.year, businessMonth.month)
  const [showGoalForm, setShowGoalForm] = useState(false)
  const [sellItem, setSellItem] = useState<SellItem | null>(null)
  const [sellSheetOpen, setSellSheetOpen] = useState(false)
  const [isGeneratingReport, setIsGeneratingReport] = useState(false)
  // Track the goal by id rather than by object reference. When fetchData
  // refreshes data.goals (e.g. after an Unallocated → Assign-to-goal flow),
  // selectedGoal automatically picks up the new GoalData with updated funds
  // so the goal detail panel/sheet shows the new investment without a hard
  // page reload.
  const { goalId: selectedGoalId, goalTab, goalTabKey, openGoal, closeGoal, sheetGoalId, sheetKey } = useGoalUrl()
  const [resolveDep, setResolveDep] = useState<MaturingDep | null>(null)
  // Goal-context withdraw triggered from the maturity flow — a dedicated
  // SellWithdrawSheet so a goal-assigned deposit withdraws in one tap (linked to
  // its goal, issue #261) instead of bouncing through the goal detail panel.
  const [maturityWithdraw, setMaturityWithdraw] = useState<
    { item: SellItem; goalId: string; goalProgressValue: number; goalTargetAmount: number | null; received: number | null } | null
  >(null)
  // Same figure for the unallocated fork, which reuses the plain sell sheet (#705).
  const [sellPayout, setSellPayout] = useState<number | null>(null)
  const [showReportSheet, setShowReportSheet] = useState(false)
  const [selectedInsuranceId, setSelectedInsuranceId] = useState<string | null>(null)
  const [desktopAddTxOpen, setDesktopAddTxOpen] = useState(false)
  // When set, the add-transaction sheet opens prefilled (e.g. "Add to this goal"
  // from a goal detail). Cleared on close so the plain FAB/button path stays blank.
  const [addTxPrefill, setAddTxPrefill] = useState<PrefillTransaction | null>(null)
  const [editHolding, setEditHolding] = useState<EditHoldingTarget | null>(null)
  // A purchase whose units are still an estimate, opened from the "needs
  // attention" card to be corrected (saving it clears the estimate).
  const [estimateEdit, setEstimateEdit] = useState<EditableTransaction | null>(null)
  const [showAddInsurance, setShowAddInsurance] = useState(false)
  // Data loading — cache-first paint, silent refresh, the error banner and the
  // three PWA-only staleness rules — all belongs to useOverviewData now (#602).
  const { data, loading, refreshing, stale, updating, error, pullY, historyKey, refresh: fetchData, refreshAfterSave } =
    useOverviewData(userId, tc('error'), t('savedNotUpdated'))

  const selectedGoal = data?.goals.find((g) => g.goalId === selectedGoalId) ?? null
  const sheetGoal = data?.goals.find((g) => g.goalId === sheetGoalId) ?? null

  // The address names a goal that is not in the figures. They may be a cached copy
  // from before it was created, so ask the server once before saying it is gone.
  const goalMissing = !!selectedGoalId && !!data && !selectedGoal && !loading && !refreshing && !stale
  const askedForGoal = useRef<string | null>(null)
  const [recheckedGoal, setRecheckedGoal] = useState<string | null>(null)
  useEffect(() => {
    if (!goalMissing) return
    if (recheckedGoal !== selectedGoalId) {
      if (askedForGoal.current === selectedGoalId) return
      askedForGoal.current = selectedGoalId
      fetchData({ force: true }).then(() => setRecheckedGoal(selectedGoalId))
      return
    }
    toast.error(t('goalNotFound'))
    closeGoal()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goalMissing, recheckedGoal, selectedGoalId])
  // Derive the selected insurance from fresh data (mirrors selectedGoal) so the
  // detail panel reflects updates after mark-paid / log-payment refetches
  // instead of rendering a stale snapshot.
  const selectedInsurance = data?.insurance.find((i) => i.insuranceId === selectedInsuranceId) ?? null

  // Insurance selection is rendered differently per breakpoint — desktop shows a
  // right-side panel, mobile a sheet. Crossing the 768px boundary (resize/rotate)
  // would otherwise unexpectedly auto-open the mobile sheet. Clear it on flip. A
  // goal stays: it is in the address, and opens in the other layout.
  // A member linked from the plan (/dashboard?insurance=<id>) stays for the same reason.
  const linkedInsuranceId = useSearchParams().get('insurance')
  useEffect(() => {
    setSelectedInsuranceId(linkedInsuranceId)
  }, [isDesktop, linkedInsuranceId])
  const closeInsurance = () => {
    setSelectedInsuranceId(null)
    if (linkedInsuranceId) window.history.replaceState(null, '', '/dashboard')
  }

  // Net-worth history + selected range live here (not inside the two net-worth
  // cards) so the range the user picks survives a desktop↔mobile breakpoint
  // switch — each card used to own its own range and reset to 1Y on remount (#5).
  const [timeRange, setTimeRange] = useState<TimeRange>('1Y')
  const [chartScope, setChartScope] = useState<ChartScope>('net')
  const { history, loading: historyLoading } = useNetWorthHistory(timeRange, historyKey)

  const assetChange = data && (
    <AssetChangeSection range={timeRange} refreshKey={historyKey} totalAssets={data.netWorth.totalAssets} liabilities={data.netWorth.totalLiabilities} isVi={locale === 'vi'} scope={chartScope} />
  )

  // The assign sheets close after a success flash, or because the user cancelled.
  const assigned = useRef(false)
  function refreshAfterAssign() {
    if (assigned.current) refreshAfterSave()
    assigned.current = false
  }

  // The goal just made here, or the only one: no doubt which it is for.
  const [createdGoalId, setCreatedGoalId] = useState<string | null>(null)
  function addFirstInvestment(assetType: 'fund' | 'bank' | 'gold') {
    const goalId = sortedGoals.find((g) => g.goalId === createdGoalId)?.goalId ?? (sortedGoals.length === 1 ? sortedGoals[0].goalId : null)
    setAddTxPrefill({ asset_type: assetType, goal_id: goalId })
    setDesktopAddTxOpen(true)
  }

  async function handleGenerateReport() {
    if (!data || isGeneratingReport) return
    setIsGeneratingReport(true)
    try {
      // `data` gates the button (nothing to export on an empty account) but is
      // not sent — the endpoint derives the report from the user's holdings.
      const { downloadPortfolioPDF } = await import('@/lib/generateReport')
      await downloadPortfolioPDF(locale)
    } finally {
      setIsGeneratingReport(false)
    }
  }


  useEffect(() => {
    setMobileTopBar({
      title: t('greeting', { name: userName }),
      subtitle: t('overview'),
      // Hide the download-report action on an empty account — there's nothing to
      // export yet. `isEmpty` is derived below from `data`; the effect re-runs on
      // `data` changes so the button appears once real holdings load.
      trailing: (isDesktop || isEmpty) ? undefined : (
        <button
          data-testid="generate-report-btn"
          onClick={() => setShowReportSheet(true)}
          aria-label={t('downloadReport')}
          style={{
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            padding: 8, border: 'none', background: 'transparent',
            borderRadius: 'var(--r-control)', cursor: 'pointer', color: 'var(--c-ink)',
          }}
        >
          <ArrowDownToLine size={18} />
        </button>
      ),
    })
    return () => setMobileTopBar({ title: '' })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userName, data, isDesktop])

  const isVi = locale === 'vi'
  const month = useMonthStanding(historyKey, isVi, challenge.view.savedVnd)
  const attention = useMemo(() => attentionItems(data, month ?? null, isVi), [data, month, isVi])

  // Publish the live count so the nav badge stays in sync with the card — e.g.
  // after renewing here, the card drops the item and the badge drops with it.
  useEffect(() => {
    if (!data) return
    window.dispatchEvent(new CustomEvent(MATURING_COUNT_EVENT, { detail: attention.length }))
  }, [data, attention])

  function openSellFund(fund: FundBreakdownItem) {
    setSellItem(sellItemForFund(fund))
    setSellSheetOpen(true)
  }

  function openSellNonFund(item: NonFundUnallocatedItem) {
    setSellItem(nonFundToSellItem(item, isVi))
    setSellSheetOpen(true)
  }

  const isEmpty = isDashboardEmpty(data)
  const soldEverything = !!data && hasSoldEverything(data)
  // The last asset has just gone: what the zero means is told by one card, which may
  // be far above where the sale was made. No other save moves the page.
  const soldCard = useRef<HTMLElement>(null)
  const heldSomething = useRef(false)
  useEffect(() => {
    if (!data) return
    const justSold = heldSomething.current && soldEverything
    heldSomething.current = !soldEverything && !isEmpty
    if (!justSold) return
    if (!isDesktop && selectedGoalId) closeGoal()
    // After the sheet is gone and the page behind it can move again. Not cancelled by
    // the next set of figures: a save can bring two in a row.
    setTimeout(() => {
      soldCard.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      soldCard.current?.focus({ preventScroll: true })
    }, 350)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once per set of figures
  }, [data])
  // Completed goals leave the tracked list (#650): they are archives, not
  // something to fund, and leaving them in the grid makes "3 goals tracked" a
  // lie. They keep their own section below — and every transaction they ever
  // held stays linked, so the ledger and reports are unchanged.
  const allSortedGoals = data ? sortGoals(data.goals, goalSort) : []
  const sortedGoals = allSortedGoals.filter((g) => !g.completedAt)
  const completedGoals = allSortedGoals.filter((g) => g.completedAt)

  // Asset-allocation buckets for the allocation bar. fundTotal sums all fund
  // types (incl. unexpected ones) so nothing drops out of the bar (#3).
  const allocationTotals = data ? computeAllocationTotals(data) : null
  const detailFund = findFund(data, fundHistory.fundId)

  // Roll an unallocated accumulating book's tranches into one row (the assign/sell
  // actions then act on the whole book — /assign cascades a book's goal atomically).
  const unallocatedNonFunds = data ? collapseUnallocatedBooks(data.unallocated.nonFunds) : []

  // Deposits needing a renew/withdraw decision, and the goals whose deposits fall
  // close enough together to offer a one-tap "gộp lại". Both derive from the same
  // tagged tranches as the nav badge above, so they cannot disagree.
  const taggedNonFunds = tagNonFunds(data)
  const maturingDeposits = deriveMaturingDeposits(taggedNonFunds, isVi)
  const mergeClusters = mergeClusterSummaries(taggedNonFunds)

  // Open the resolve flow for a maturing deposit, attaching the goal's siblings so
  // the merge UI is available (and close-maturing ones preselect) plus any pooled
  // holdings waiting to be folded into this anchor.
  function openResolve(dep: MaturingDep) {
    setResolveDep({
      ...dep,
      siblings: goalSiblingInvRows(data, dep.goalId, dep.inv.id, isVi),
      heldSiblings: goalHeldSiblings(data, dep.goalId),
    })
  }

  // Resolve a maturing deposit by its id (used by the card's "handle" + the
  // cluster banner, which opens on the anchor = latest maturity).
  function resolveById(id: string) {
    const dep = maturingDeposits.find((d) => d.inv.id === id)
    if (dep) openResolve(dep)
  }

  // Each alert opens the flow that settles it.
  function actOn(item: AttentionItem) {
    switch (item.kind) {
      case 'plan_deficit': return router.push('/planning?adjust=1')
      case 'contribution': return router.push('/planning')
      case 'deposit': return openResolve(item.dep)
      case 'debt': return setOpenDebtId(item.targetId)
      case 'loan': return setOpenLoanId(item.targetId)
      case 'insurance': closeGoal(); return setSelectedInsuranceId(item.targetId)
      case 'goal': setSelectedInsuranceId(null); return openGoal(item.targetId, 'forecast')
      case 'fund_price': return router.push('/funds')
      case 'gold_price': return router.push('/settings')
      case 'estimate': return setEstimateEdit(estimateToEditable(item.purchase))
    }
  }

  // Withdraw from the maturity card: open the withdraw sheet pre-targeted at the
  // deposit in one tap. A goal-assigned deposit withdraws in its goal context so
  // the withdrawal links to the goal (issue #261); an unassigned one uses the
  // unallocated sell flow. Takes the dep explicitly because the resolve sheet
  // clears `resolveDep` before invoking onWithdraw.
  // `received` is the payout the user stated at the maturity sheet (#705); it
  // opens the withdraw sheet on their figure instead of a fresh estimate.
  function withdrawMaturingDeposit(dep: MaturingDep | null, received?: number) {
    if (!dep) return
    const item = sellItemForMaturingDeposit(dep, isVi)
    if (dep.goalId) {
      const goal = data?.goals.find((g) => g.goalId === dep.goalId)
      setMaturityWithdraw({
        item,
        goalId: dep.goalId,
        goalProgressValue: goal?.progressValue ?? goal?.currentValue ?? dep.raw.currentValue,
        goalTargetAmount: goal?.targetAmount ?? null,
        received: received ?? null,
      })
    } else {
      setSellItem(item)
      setSellPayout(received ?? null)
      setSellSheetOpen(true)
    }
  }

  return (
    <div className="space-y-4 md:space-y-0 md:flex md:flex-col md:flex-1 md:min-h-0">
        {/* Pull-to-refresh indicator (mobile PWA only) */}
        <div
          className="md:hidden -mx-4 -mt-4 overflow-hidden flex items-center justify-center"
          style={{ height: `${pullY}px`, transition: pullY === 0 ? 'height 0.25s ease' : 'none' }}
        >
          <CairnLoader label={isVi ? 'Đang tải' : 'Loading'} size={20} variant="pos" />
        </div>

        <OverviewNotice updating={updating} error={error} onRetry={() => fetchData({ force: true })} />

        {/* Loading skeleton — each breakpoint gets its own per the design:
            the mobile stack vs the two-column desktop Overview shell. Toggled
            with CSS (not isDesktop) so the right one paints first, no flash.
            Also after the very first save: "No assets yet" is no longer true. */}
        {(loading || (updating && isEmpty)) && (
          <>
            <div className="md:hidden">
              <DashboardSkeleton />
            </div>
            <div className="hidden md:block md:flex-1 md:min-h-0">
              <DesktopDashboardSkeleton />
            </div>
          </>
        )}

        {/* Empty state */}
        {!loading && !updating && !error && isEmpty && (
          <>
            <OverviewEmptyState
              refreshKey={historyKey}
              onAddGoal={() => setShowGoalForm(true)}
              onAddAsset={addFirstInvestment}
              onAddInsurance={() => setShowAddInsurance(true)}
            />
            {/* A debt can be the first thing a user records; once it exists
                the dashboard is no longer empty and shows it in place. */}
            <div style={{ maxWidth: 640, margin: '24px auto 0', padding: '0 16px' }}>
              <DebtsSection desktop={isDesktop} debts={[]} onChanged={refreshAfterSave} />
            </div>
            {/* So can money lent out. */}
            <div style={{ maxWidth: 640, margin: '24px auto 0', padding: '0 16px' }}>
              <LoansGivenSection desktop={isDesktop} loans={[]} onChanged={refreshAfterSave} />
            </div>
            <div style={{ maxWidth: 640, margin: '24px auto 0', padding: '0 16px' }}>
              <BonusesSection desktop={isDesktop} debts={[]} onChanged={refreshAfterSave} onIncomeChanged={() => fetchData({ force: true })} onOpenDebt={setOpenDebtId} refreshKey={historyKey} />
            </div>
          </>
        )}



        {/* Dashboard content — conditionally renders desktop or mobile layout (no DOM duplication) */}
        {!loading && data && !isEmpty && (
          isDesktop ? (
            /* ── Desktop: two-column layout — self-contained scroll context
               so the page header sits outside the scroll and stays pinned
               (same pattern as DesktopPlanningView). <main> is full-bleed
               on /dashboard via PAGES_WITH_FULL_HEIGHT_DESKTOP, so no
               negative margins are needed here. ── */
            <div
              data-testid="desktop-overview"
              style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}
            >
              {/* Page title — outside the scrollable body so it stays at the top. */}
              <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 28px 16px', borderBottom: '1px solid var(--c-line)', background: 'var(--c-canvas)', flexShrink: 0 }}>
                <div>
                  <div data-testid="desktop-page-title" style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-muted)', marginBottom: 3 }}>
                    {t('overview')}
                  </div>
                  <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--c-ink)', lineHeight: 1.1 }}>
                    {t('greeting', { name: userName })}
                  </h1>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    data-testid="desktop-add-tx-btn"
                    onClick={() => { setAddTxPrefill(null); setDesktopAddTxOpen(true) }}
                    className="cn-btn"
                    style={{ padding: '8px 14px', fontSize: 13, gap: 6 }}
                  >
                    <Plus size={14} strokeWidth={2.4} />
                    {locale === 'vi' ? 'Giao dịch' : 'Transaction'}
                  </button>
                  <button
                    data-testid="desktop-new-goal-btn"
                    onClick={() => setShowGoalForm(true)}
                    className="cn-btn primary"
                    style={{ padding: '8px 14px', fontSize: 13, gap: 6 }}
                  >
                    <Plus size={14} strokeWidth={2.4} />
                    {locale === 'vi' ? 'Mục tiêu mới' : 'New goal'}
                  </button>
                </div>
              </header>

              {/* Two columns — see DashboardColumns for how they stack below xl. */}
              <DashboardColumns
                revealKey={selectedGoal?.goalId ?? (selectedInsurance ? `ins:${selectedInsurance.insuranceId}` : null)}
                main={<>
                {soldEverything && data.netWorth.profit && <SoldEverythingCard ref={soldCard} profit={data.netWorth.profit} onAdd={addFirstInvestment} onHistory={() => openTransactions(isDesktop ? 'desktop' : 'mobile')} style={{ marginBottom: 24 }} />}
                {/* Everything that needs doing, most pressing first */}
                <AttentionCard
                  items={attention}
                  isVi={isVi}
                  clear={month !== undefined && !stale && !needsFirstInvestment(data) && !soldEverything}
                  onAct={actOn}
                  clusters={mergeClusters}
                  onMergeCluster={resolveById}
                  style={{ marginBottom: 24 }}
                />
                {/* Today's savings-challenge step — the one daily action of a
                    feature whose monthly decision lives on Planning. */}
                <ChallengeSlot
                  year={businessMonth.year}
                  month={businessMonth.month}
                  state={challenge}
                  skeleton={<div className="sk card" style={{ marginBottom: 24 }} />}
                >
                  {(state) => <ChallengeTodayCard state={state} style={{ marginBottom: 24 }} />}
                </ChallengeSlot>
                {/* The next step for a goal still empty, before the list it belongs to */}
                {needsFirstInvestment(data) && <FirstInvestmentCard onAdd={addFirstInvestment} style={{ marginBottom: 24 }} />}
                {/* Goals */}
                {sortedGoals.length > 0 && (
                  <section style={{ marginBottom: 24 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                      <div>
                        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>
                          {t('sectionGoals')}
                        </h2>
                        <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>
                          {sortedGoals.length} {locale !== 'vi' && sortedGoals.length === 1 ? 'goal tracked' : t('tracked')}
                        </p>
                      </div>
                      <SortDropdown
                        value={goalSort}
                        onChange={setGoalSort}
                        options={[
                          { value: 'manual', label: t('sortManual') },
                          { value: 'progressDesc', label: t('sortProgressDesc') },
                          { value: 'progressAsc', label: t('sortProgressAsc') },
                          { value: 'alpha', label: t('sortAlpha') },
                        ]}
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
                      {sortedGoals.map((goal) => (
                        <DesktopGoalCard
                          key={goal.goalId}
                          goal={goal}
                          locale={locale}
                          onClick={() => { openGoal(goal.goalId); setSelectedInsuranceId(null) }}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {sortedGoals.length === 0 && <FirstGoalCard done={data.goals.length > 0} onCreate={() => setShowGoalForm(true)} style={{ marginBottom: 24 }} />}
                {/* Completed goals — kept on the page, out of the tracked grid */}
                {completedGoals.length > 0 && (
                  <section data-testid="completed-goals-section" style={{ marginBottom: 24 }}>
                    <h2 style={{ margin: '0 0 14px', fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>
                      {isVi ? 'Mục tiêu đã hoàn thành' : 'Completed goals'}
                    </h2>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
                      {completedGoals.map((goal) => (
                        <DesktopGoalCard
                          key={goal.goalId}
                          goal={goal}
                          locale={locale}
                          onClick={() => { openGoal(goal.goalId); setSelectedInsuranceId(null) }}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* Unallocated */}
                {(data.unallocated.funds.length > 0 || data.unallocated.nonFunds.length > 0) && (
                  <div style={{ marginBottom: 24 }}>
                    <UnallocatedSection
                      unallocatedAmount={data.unallocated.totalValue}
                      funds={data.unallocated.funds}
                      nonFunds={unallocatedNonFunds}
                      goldPriceUpdatedAt={data.goldPriceUpdatedAt}
                      onFundClick={fundHistory.open}
                      onAssignToGoal={(fundId, name, value, type) => { setGoalPickerFundId(fundId); setGoalPickerFundItem({ name, value, type }) }}
                      onSellFund={openSellFund}
                      onAssignNonFundToGoal={(txId, name, value, type) => { setNonFundPickerTxId(txId); setNonFundPickerItem({ name, value, type }) }}
                      onSellNonFund={openSellNonFund}
                      onEdit={setEditHolding}
                      onAssignedMany={refreshAfterSave}
                      desktopCard
                      onDesktopAssign={assignInvestmentToGoal}
                      // Refreshing drops the assigned row and unmounts the
                      // section showing the success flash, so the section decides
                      // when that is safe rather than both sides running their
                      // own timer of the same length (#567).
                      onDesktopAssigned={refreshAfterSave}
                    />
                  </div>
                )}

                {/* Insurance */}
                <section style={{ marginBottom: 24 }}>
                  <DesktopInsuranceList
                    insurance={data.insurance}
                    locale={locale}
                    onOpen={(ins) => { closeGoal(); setSelectedInsuranceId(selectedInsuranceId === ins.insuranceId ? null : ins.insuranceId) }}
                    onAdd={() => setShowAddInsurance(true)}
                  />
                </section>

                {/* Debts — loans and installments; their balance is the
                    Net Worth panel's liabilities line. */}
                <section style={{ marginBottom: 24 }}>
                  <DebtsSection desktop={isDesktop} debts={data.debts ?? []} onChanged={refreshAfterSave} openId={openDebtId} onOpenChange={setOpenDebtId} />
                </section>

                {/* Money lent out — the principal not yet back is the Net
                    Worth panel's "Lent out" line. */}
                <section style={{ marginBottom: 24 }}>
                  <LoansGivenSection desktop={isDesktop} loans={data.loansGiven ?? []} onChanged={refreshAfterSave} openId={openLoanId} onOpenChange={setOpenLoanId} />
                </section>

                {/* Bonuses — a log, in no figure above */}
                <section style={{ marginBottom: 24 }}>
                  <BonusesSection desktop={isDesktop} debts={data.debts ?? []} onChanged={refreshAfterSave} onIncomeChanged={() => fetchData({ force: true })} onOpenDebt={setOpenDebtId} refreshKey={historyKey} />
                </section>

                {/* Recent activity — last section */}
                <section style={{ marginBottom: 24 }}>
                  <RecentActivityCard
                    locale={locale}
                    desktop={isDesktop}
                    refreshKey={historyKey}
                    onChanged={refreshAfterSave}
                  />
                </section>

                </>}
                rail={<>
                {selectedGoal ? (
                  <DesktopGoalDetail
                    goal={selectedGoal}
                    initialTab={goalTab}
                    tabKey={goalTabKey}
                    locale={locale}
                    onClose={closeGoal}
                    onDataChanged={() => { closeGoal(); refreshAfterSave() }}
                    // A renewal keeps the deposit in this goal — refresh in place
                    // so the panel stays open and the renewal summary is visible.
                    onRenewed={refreshAfterSave}
                    refreshKey={historyKey}
                    onAddToGoal={() => { setAddTxPrefill({ goal_id: selectedGoal.goalId }); setDesktopAddTxOpen(true) }}
                    onEditHolding={setEditHolding}
                  />
                ) : selectedInsurance ? (
                  <DesktopInsuranceDetail
                    // One member's history must never be read as another's.
                    key={selectedInsurance.insuranceId}
                    ins={selectedInsurance}
                    locale={locale}
                    onClose={closeInsurance}
                    onChanged={refreshAfterSave}
                  />
                ) : (
                  <DesktopNetWorthPanel
                    data={data}
                    allocationTotals={allocationTotals}
                    goldUnits={data.goldUnits}
                    locale={locale}
                    refreshing={refreshing}
                    navUpdatedAt={data.netWorth.navUpdatedAt}
                    onDownloadReport={() => setShowReportSheet(true)}
                    history={history}
                    historyLoading={historyLoading}
                    timeRange={timeRange}
                    onRangeChange={setTimeRange}
                    chartScope={chartScope}
                    onChartScope={setChartScope}
                    change={assetChange}
                  />
                )}
                </>}
              />
            </div>
          ) : (
            /* ── Mobile layout ── */
            <div className="space-y-6">
              {/* Net Worth */}
              <div className="space-y-4">
                <NetWorthCard
                  {...data.netWorth}
                  refreshing={refreshing}
                  history={history}
                  historyLoading={historyLoading}
                  timeRange={timeRange}
                  onRangeChange={setTimeRange}
                  chartScope={chartScope}
                  onChartScope={setChartScope}
                  change={assetChange}
                  allocationBar={allocationTotals ? {
                    fund: allocationTotals.fundTotal,
                    etf: allocationTotals.etfTotal,
                    bank: allocationTotals.bankTotal,
                    gold: allocationTotals.goldTotal,
                    stock: allocationTotals.stockTotal,
                    goldUnits: data.goldUnits,
                  } : undefined}
                />
              </div>

              {soldEverything && data.netWorth.profit && <SoldEverythingCard ref={soldCard} profit={data.netWorth.profit} onAdd={addFirstInvestment} onHistory={() => openTransactions(isDesktop ? 'desktop' : 'mobile')} />}
              {/* Everything that needs doing, most pressing first */}
              <AttentionCard
                items={attention}
                isVi={isVi}
                clear={month !== undefined && !stale && !needsFirstInvestment(data) && !soldEverything}
                onAct={actOn}
                clusters={mergeClusters}
                onMergeCluster={resolveById}
              />

              {/* The next step for a goal still empty, before the list it belongs to */}
              {needsFirstInvestment(data) && <FirstInvestmentCard onAdd={addFirstInvestment} />}
              {/* Goals */}
              {sortedGoals.length > 0 && (
                <section>
                  <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
                    <div>
                      <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, letterSpacing: '-0.01em' }}>{t('sectionGoals')}</h2>
                      <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>
                        {sortedGoals.length} {locale !== 'vi' && sortedGoals.length === 1 ? 'goal tracked' : t('tracked')}
                      </p>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <SortDropdown
                        value={goalSort}
                        onChange={setGoalSort}
                        options={[
                          { value: 'manual', label: t('sortManual') },
                          { value: 'progressDesc', label: t('sortProgressDesc') },
                          { value: 'progressAsc', label: t('sortProgressAsc') },
                          { value: 'alpha', label: t('sortAlpha') },
                        ]}
                      />
                      <button
                        onClick={() => setShowGoalForm(true)}
                        style={{
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                          padding: 6, border: 'none',
                          borderRadius: 'var(--r-control)', background: 'transparent', cursor: 'pointer', fontFamily: 'inherit',
                          color: 'var(--c-ink)',
                        }}
                        aria-label={t('addGoalBtn')}
                      >
                        <Plus size={16} />
                      </button>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gap: 10 }}>
                    {sortedGoals.map((goal) => (
                      <GoalCard
                        key={goal.goalId}
                        {...goal}
                        locale={locale}
                        onClick={() => openGoal(goal.goalId)}
                      />
                    ))}
                  </div>
                </section>
              )}

              {sortedGoals.length === 0 && <FirstGoalCard done={data.goals.length > 0} onCreate={() => setShowGoalForm(true)} />}

              <MonthPlanCard refreshKey={historyKey} />

              {/* Today's savings-challenge step */}
              <ChallengeSlot
                year={businessMonth.year}
                month={businessMonth.month}
                state={challenge}
                skeleton={<div className="sk card" />}
              >
                {(state) => <ChallengeTodayCard state={state} />}
              </ChallengeSlot>

              {/* Completed goals — kept on the page, out of the tracked list */}
              {completedGoals.length > 0 && (
                <section data-testid="completed-goals-section" style={{ marginBottom: 20 }}>
                  <h2 style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 700, letterSpacing: '-0.01em' }}>
                    {isVi ? 'Mục tiêu đã hoàn thành' : 'Completed goals'}
                  </h2>
                  <div style={{ display: 'grid', gap: 10 }}>
                    {completedGoals.map((goal) => (
                      <GoalCard
                        key={goal.goalId}
                        {...goal}
                        locale={locale}
                        onClick={() => openGoal(goal.goalId)}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Unallocated */}
              {(data.unallocated.funds.length > 0 || data.unallocated.nonFunds.length > 0) && (
                <UnallocatedSection
                  unallocatedAmount={data.unallocated.totalValue}
                  funds={data.unallocated.funds}
                  nonFunds={unallocatedNonFunds}
                  goldPriceUpdatedAt={data.goldPriceUpdatedAt}
                  onFundClick={fundHistory.open}
                  onAssignToGoal={(fundId, name, value, type) => { setGoalPickerFundId(fundId); setGoalPickerFundItem({ name, value, type }) }}
                  onSellFund={openSellFund}
                  onAssignNonFundToGoal={(txId, name, value, type) => { setNonFundPickerTxId(txId); setNonFundPickerItem({ name, value, type }) }}
                  onSellNonFund={openSellNonFund}
                  onEdit={setEditHolding}
                  onAssignedMany={refreshAfterSave}
                />
              )}

              {/* Insurance */}
              <section>
                <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, letterSpacing: '-0.01em' }}>{t('sectionInsurance')}</h2>
                    <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>
                      {data.insurance.length} {data.insurance.length === 1 ? t('member') : t('members')}
                    </p>
                  </div>
                  <button
                    onClick={() => setShowAddInsurance(true)}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 4,
                      fontSize: 12, fontWeight: 500, padding: '4px 8px',
                      border: 'none', borderRadius: 'var(--r-control)',
                      background: 'transparent', color: 'var(--c-ink)',
                      cursor: 'pointer', fontFamily: 'inherit',
                    }}
                  >
                    <Plus size={12} strokeWidth={2.4} />
                    {t('add')}
                  </button>
                </div>
                {data.insurance.length > 0 ? (
                  <div style={{
                    background: 'var(--c-card)',
                    border: '1px solid var(--c-line)',
                    borderRadius: 'var(--r-card)',
                    boxShadow: 'var(--shadow-card)',
                    overflow: 'hidden',
                  }}>
                    {data.insurance.map((ins, idx) => (
                      <InsuranceCard
                        key={ins.insuranceId}
                        {...ins}
                        isLast={idx === data.insurance.length - 1}
                        onClick={() => setSelectedInsuranceId(ins.insuranceId)}
                      />
                    ))}
                  </div>
                ) : (
                  <InsuranceEmpty
                    locale={locale}
                    onAdd={() => setShowAddInsurance(true)}
                  />
                )}
              </section>

              {/* Debts */}
              <DebtsSection desktop={isDesktop} debts={data.debts ?? []} onChanged={refreshAfterSave} openId={openDebtId} onOpenChange={setOpenDebtId} />

              {/* Money lent out */}
              <LoansGivenSection desktop={isDesktop} loans={data.loansGiven ?? []} onChanged={refreshAfterSave} openId={openLoanId} onOpenChange={setOpenLoanId} />

              {/* Bonuses — a log, in no figure above */}
              <BonusesSection desktop={isDesktop} debts={data.debts ?? []} onChanged={refreshAfterSave} onIncomeChanged={() => fetchData({ force: true })} onOpenDebt={setOpenDebtId} refreshKey={historyKey} />

              {/* Recent activity — last section */}
              <RecentActivityCard
                locale={locale}
                desktop={isDesktop}
                refreshKey={historyKey}
                onChanged={refreshAfterSave}
              />

              {/* How fresh the fund prices are */}
              {data.netWorth.navUpdatedAt && (
                <p style={{ textAlign: 'center', fontSize: 11, color: 'var(--c-muted)', marginTop: 24 }}>
                  {fmtFundPriceTime(data.netWorth.navUpdatedAt, isVi)}
                </p>
              )}
            </div>
          )
        )}

      {/* Transaction History Sheet */}
      <TransactionHistorySheet
        open={!!(fundHistory.fundId && detailFund)}
        onClose={fundHistory.close}
        fundName={detailFund?.fundName ?? ''}
        fund={{ code: detailFund?.fundCode, type: detailFund?.fundType }}
        currentNAV={detailFund?.currentNAV ?? 0}
        quantity={detailFund?.quantity ?? 0}
        currentValue={detailFund?.currentValue ?? 0}
        purchasePrice={detailFund?.purchasePrice ?? 0}
        costBasis={detailFund?.costBasis}
        realized={detailFund?.realized}
        profitLoss={detailFund?.profitLoss ?? 0}
        profitLossPercentage={detailFund?.profitLossPercentage ?? 0}
        purchaseHistory={fundHistory.items}
        loading={fundHistory.loading}
        error={fundHistory.failed}
        onRetry={() => { if (fundHistory.fundId) fundHistory.open(fundHistory.fundId) }}
      />

      {/* Assign Goal Sheet — funds */}
      <AssignGoalSheet
        open={!!goalPickerFundId}
        onClose={() => { setGoalPickerFundId(null); setGoalPickerFundItem(null); refreshAfterAssign() }}
        item={goalPickerFundItem ?? undefined}
        desktop={isDesktop}
        onGoalCreated={refreshAfterSave}
        onConfirm={async (goalId) => {
          if (!goalPickerFundId) return
          await assignInvestmentToGoal('fund', goalPickerFundId, goalId)
          assigned.current = true
        }}
      />

      {/* Assign Goal Sheet — non-funds */}
      <AssignGoalSheet
        open={!!nonFundPickerTxId}
        onClose={() => { setNonFundPickerTxId(null); setNonFundPickerItem(null); refreshAfterAssign() }}
        item={nonFundPickerItem ?? undefined}
        desktop={isDesktop}
        onGoalCreated={refreshAfterSave}
        onConfirm={async (goalId) => {
          if (!nonFundPickerTxId) return
          await assignInvestmentToGoal('nonFund', nonFundPickerTxId, goalId)
          assigned.current = true
        }}
      />

      {/* Add Goal Sheet */}
      <CreateGoalSheet
        open={showGoalForm}
        onClose={() => setShowGoalForm(false)}
        onSuccess={refreshAfterSave}
        onCreated={setCreatedGoalId}
        desktop={isDesktop}
      />

      {/* Sell / Withdraw Sheet */}
      <SellWithdrawSheet
        item={sellItem}
        open={sellSheetOpen}
        context="unallocated"
        receivedPrefill={sellPayout}
        desktop={isDesktop}
        onClose={() => { setSellSheetOpen(false); setSellPayout(null) }}
        onSuccess={refreshAfterSave}
      />

      {/* Goal-context withdraw deep-linked from the maturity flow */}
      {maturityWithdraw && (
        <SellWithdrawSheet
          item={maturityWithdraw.item}
          open
          context="goal"
          goalId={maturityWithdraw.goalId}
          goalProgressValue={maturityWithdraw.goalProgressValue}
          goalTargetAmount={maturityWithdraw.goalTargetAmount}
          receivedPrefill={maturityWithdraw.received}
          desktop={isDesktop}
          onClose={() => setMaturityWithdraw(null)}
          onSuccess={() => { setMaturityWithdraw(null); refreshAfterSave() }}
        />
      )}

      {/* Maturity resolve — mobile sheet / desktop modal */}
      {!isDesktop && (
        <MaturityResolveSheet
          open={!!resolveDep}
          inv={resolveDep?.inv ?? null}
          goalId={resolveDep?.goalId ?? null}
          goalName={data?.goals.find((g) => g.goalId === resolveDep?.goalId)?.goalName}
          siblingDeposits={resolveDep?.siblings}
          heldSiblings={resolveDep?.heldSiblings}
          isVi={isVi}
          onClose={() => setResolveDep(null)}
          onRenewed={() => { setResolveDep(null); refreshAfterSave() }}
          onWithdraw={(received) => withdrawMaturingDeposit(resolveDep, received)}
        />
      )}
      {isDesktop && resolveDep && (
        <MaturityResolveModal
          inv={resolveDep.inv}
          goalId={resolveDep.goalId ?? null}
          goalName={data?.goals.find((g) => g.goalId === resolveDep.goalId)?.goalName}
          siblingDeposits={resolveDep.siblings}
          heldSiblings={resolveDep.heldSiblings}
          isVi={isVi}
          onClose={() => setResolveDep(null)}
          onRenewed={() => { setResolveDep(null); refreshAfterSave() }}
          onWithdraw={(received) => withdrawMaturingDeposit(resolveDep, received)}
        />
      )}

      {/* Goal Detail Sheet — mobile only; the desktop panel sits in the rail above */}
      {!isDesktop && <GoalDetailSheet
        initialTab={goalTab}
        key={sheetKey}
        goal={sheetGoal}
        open={!!selectedGoal}
        onClose={closeGoal}
        onDataChanged={refreshAfterSave}
        refreshKey={historyKey}
        onAddToGoal={sheetGoal ? () => { setAddTxPrefill({ goal_id: sheetGoal.goalId }); setDesktopAddTxOpen(true) } : undefined}
        onEditHolding={setEditHolding}
      />}

      {/* Add Transaction Sheet — opened by the desktop button (blank) or by a
          goal detail's "Add to this goal" CTA (prefilled). Renders as a bottom
          sheet on mobile via desktop={isDesktop}. */}
      <AddTransactionSheet
        open={desktopAddTxOpen}
        onClose={() => { setDesktopAddTxOpen(false); setAddTxPrefill(null) }}
        onSaved={refreshAfterSave}
        desktop={isDesktop}
        prefill={addTxPrefill}
      />

      <EditHoldingSheet
        target={editHolding}
        onClose={() => setEditHolding(null)}
        onSaved={refreshAfterSave}
        desktop={isDesktop}
      />

      {/* Correcting the units of a purchase priced at an estimated NAV. */}
      <AddTransactionSheet
        open={!!estimateEdit}
        existing={estimateEdit}
        onClose={() => setEstimateEdit(null)}
        onSaved={() => { setEstimateEdit(null); refreshAfterSave() }}
        onStale={() => { setEstimateEdit(null); fetchData({ force: true }) }}
        desktop={isDesktop}
      />

      {/* Download Report Sheet */}
      <DownloadReportSheet
        open={showReportSheet}
        onClose={() => setShowReportSheet(false)}
        data={data ? reportPreviewStats(data.netWorth, allSortedGoals) : null}
        onExport={handleGenerateReport}
        refreshing={loading || refreshing}
        stale={stale}
        onRefresh={() => fetchData({ force: true })}
        desktop={isDesktop}
      />

      {/* Add Insurance Member modal (desktop) */}
      <AddInsuranceMemberModal
        open={showAddInsurance}
        onClose={() => setShowAddInsurance(false)}
        onCreated={refreshAfterSave}
        locale={locale}
        desktop={isDesktop}
      />

      {/* Mobile: Insurance detail sheet */}
      <InsuranceDetailSheet
        open={!isDesktop && !!selectedInsurance}
        ins={selectedInsurance}
        locale={locale}
        onClose={closeInsurance}
        onChanged={refreshAfterSave}
      />
    </div>
  )
}
