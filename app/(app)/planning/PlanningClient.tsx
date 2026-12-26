'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslations, useLocale } from 'next-intl'
import { useNavigation } from '@/components/navigation/NavigationContext'
import MobilePlanningView from './components/MobilePlanningView'
import DesktopPlanningView from './components/DesktopPlanningView'
import { useAdoptCacheOnce } from '@/lib/useHydrated'
import { businessYearMonth } from '@/lib/dates'
import { MONTH_SETTLE_MS, READ_RETRY_DELAYS_MS, READ_RETRY_WINDOW_MS } from '@/lib/readPacing'
import { useSavingsChallenge } from '@/features/challenge/useSavingsChallenge'
import { monthLabel } from '@/features/planning/planModel'
import { bustPlanCaches, planCacheKey } from '@/features/planning/planCache'
import { clearOverviewCache, onOverviewChanged } from '@/features/dashboard/overviewData'
// The plan's data shapes live in a layer-neutral contract module (#603) so the
// shared derivations, actions and row model don't have to import a type out of
// this `'use client'` component.
import type {
  MonthlyPlan, FundInvestment, DirectSaving, FixedExpense, InsuranceMember,
  OtherExpense, RecurringSaving, RecurringSavingOverride, RecurringFulfillment, DcaSkip, DcaPlanLine, Fund, Goal, DebtInstallment,
} from '@/features/planning/contracts'

const PLAN_CACHE_TTL = 2 * 60 * 1000
type PlanData = {
  plan: MonthlyPlan | null
  investments: FundInvestment[]
  savings: DirectSaving[]
  fixedExpenses: FixedExpense[]
  debtInstallments: DebtInstallment[]
  insuranceMembers: InsuranceMember[]
  otherExpenses: OtherExpense[]
  goals: Goal[]
  funds: Fund[]
  recurringSavings: RecurringSaving[]
  recurringSavingOverrides: RecurringSavingOverride[]
  dcaSkips: DcaSkip[]
  dcaPlans: DcaPlanLine[]
  recurringFulfillments: RecurringFulfillment[]
}
function getPlanCache(month: number, year: number): Partial<PlanData> | null {
  try {
    const raw = localStorage.getItem(planCacheKey(month, year))
    if (!raw) return null
    const { data, ts } = JSON.parse(raw)
    if (Date.now() - ts > PLAN_CACHE_TTL) return null
    return data
  } catch { return null }
}
function setPlanCache(month: number, year: number, data: PlanData) {
  try { localStorage.setItem(planCacheKey(month, year), JSON.stringify({ data, ts: Date.now() })) } catch {}
}

function prevMonth(m: number, y: number) { return m === 1 ? { m: 12, y: y - 1 } : { m: m - 1, y } }
function nextMonth(m: number, y: number) { return m === 12 ? { m: 1, y: y + 1 } : { m: m + 1, y } }

export default function PlanningClient() {
  const t = useTranslations('planning')
  const locale = useLocale()
  const isVI = locale === 'vi'
  const { setMobileTopBar } = useNavigation()
  const MONTHS = t('months').split(',')
  // The plan opens on the *business* month (see lib/dates) — deriving it from the
  // browser's local zone put a user abroad, or one loading the page between 00:00
  // and 06:59 Vietnam time in a UTC browser, on the wrong month's plan (#591).
  const { year: initialYear, month: initialMonth } = businessYearMonth()
  // Start where the server starts. These used to seed from getPlanCache(), but a
  // useState initialiser runs during the *hydration* render and the server has no
  // localStorage — so a warm cache made the client render the real cards over
  // server HTML that held the skeleton, and React discarded the tree (#560).
  const [month, setMonth] = useState(initialMonth)
  const [year, setYear] = useState(initialYear)
  const [plan, setPlan] = useState<MonthlyPlan | null>(null)
  const [investments, setInvestments] = useState<FundInvestment[]>([])
  const [savings, setSavings] = useState<DirectSaving[]>([])
  const [fixedExpenses, setFixedExpenses] = useState<FixedExpense[]>([])
  const [debtInstallments, setDebtInstallments] = useState<DebtInstallment[]>([])
  const [insuranceMembers, setInsuranceMembers] = useState<InsuranceMember[]>([])
  const [otherExpenses, setOtherExpenses] = useState<OtherExpense[]>([])
  const [recurringSavings, setRecurringSavings] = useState<RecurringSaving[]>([])
  const [recurringSavingOverrides, setRecurringSavingOverrides] = useState<RecurringSavingOverride[]>([])
  const [dcaSkips, setDcaSkips] = useState<DcaSkip[]>([])
  const [dcaPlans, setDcaPlans] = useState<DcaPlanLine[]>([])
  const [recurringFulfillments, setRecurringFulfillments] = useState<RecurringFulfillment[]>([])
  const [funds, setFunds] = useState<Fund[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [loading, setLoading] = useState(true)
  // The last income entered before an empty month, offered when that month gets
  // its own (#817). Kept with the month it answers for: changing month leaves
  // the old answer in place until the next one lands.
  const [previousIncome, setPreviousIncome] = useState<{ month: number; year: number; salary: number | null; from: string | null } | null>(null)
  const previous = previousIncome?.month === month && previousIncome.year === year ? previousIncome : null
  const suggestedIncome = previous?.salary ?? null
  const suggestedIncomeFrom = previous?.from ?? null

  /** Put one month's data on screen; anything it leaves out is cleared. */
  const showPlanData = useCallback((data: Partial<PlanData>) => {
    setPlan(data.plan ?? null)
    setInvestments(data.investments ?? [])
    setSavings(data.savings ?? [])
    setFixedExpenses(data.fixedExpenses ?? [])
    setDebtInstallments(data.debtInstallments ?? [])
    setInsuranceMembers(data.insuranceMembers ?? [])
    setOtherExpenses(data.otherExpenses ?? [])
    setRecurringSavings(data.recurringSavings ?? [])
    setRecurringSavingOverrides(data.recurringSavingOverrides ?? [])
    setDcaSkips(data.dcaSkips ?? [])
    setDcaPlans(data.dcaPlans ?? [])
    setRecurringFulfillments(data.recurringFulfillments ?? [])
    setFunds(data.funds ?? [])
    setGoals(data.goals ?? [])
  }, [])

  // Adopt the cached month on the first render after hydration. This preserves
  // what the cache was for — no skeleton flash while the refetch is in flight —
  // and costs nothing net, since a mismatch regenerated this tree anyway.
  //
  // The `loading` guard is what keeps a settled fetch from being overwritten by
  // the older cache. Unlike the fund library, fetchPlan() does not bust on mount,
  // but it can still land first; and once it has settled, its answer is the right
  // one even when that answer is "this month has no plan" (404) — showing the
  // stale month back would be a lie.
  useAdoptCacheOnce(
    () => getPlanCache(initialMonth, initialYear),
    (cached) => {
      if (!loading) return
      showPlanData(cached)
      setLoading(false)
    },
  )
  // A failed load (≠ 404) must not masquerade as the legit "no plan yet" empty
  // state — the API returns 404 only when the month genuinely has no plan.
  const [loadError, setLoadError] = useState(false)

  // Surface confirmations through the globally-mounted sonner Toaster (neutral —
  // onToast carries both confirmations and the "book has matured" warning).
  const showToast = useCallback((msg: string) => { toast(msg) }, [])

  // One subscription for the whole page. Both viewport views are always
  // mounted (CSS hides one), so a hook inside each would fetch the month twice
  // and let the two copies drift apart after a tick.
  const challenge = useSavingsChallenge(year, month, showToast)

  // Which load is the newest. A Retry, or a month change, issues a new request
  // while an older one may still be in flight; only the newest may write.
  const loadSeq = useRef(0)
  // Whether that load is one the user is waiting on, rather than a re-read
  // behind figures already on screen.
  const awaitedLoad = useRef(false)
  // The month in the title right now. A save started in one month can answer
  // after the user has moved to another; its follow-up must not put the old
  // month's data back under the new title (#904).
  const shownMonth = useRef({ month: initialMonth, year: initialYear })

  const isShown = useCallback(
    () => shownMonth.current.month === month && shownMonth.current.year === year,
    [month, year],
  )

  const fetchPlan = useCallback(async (opts?: { force?: boolean; quiet?: boolean }) => {
    if (opts?.force) bustPlanCaches()
    const seq = ++loadSeq.current
    const stale = () => loadSeq.current !== seq
    // A quiet load re-reads what a save has already put on screen, so its failure
    // changes nothing — unless it took over from a load the page was waiting on.
    const quiet = !!opts?.quiet && !awaitedLoad.current
    awaitedLoad.current = !quiet

    let res: Response | null = null
    let p
    const startedAt = Date.now()
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch(`/api/v1/monthly-plans?month=${month}&year=${year}&full=true`)
        // Read the body inside the guard too: a response cut off mid-body (a
        // function timing out) throws here, and an uncaught throw left the page
        // on whatever it showed before — the skeleton after a Retry.
        if (res.ok) p = await res.json()
      } catch {
        res = null
      }
      if (stale()) return
      // Only a failure that may pass is worth asking about again, and only while
      // the user has not been left looking at the skeleton for long.
      const mayPass = !res || res.status >= 500 || res.status === 429
      const delay = READ_RETRY_DELAYS_MS[attempt]
      if (!mayPass || quiet || delay === undefined || Date.now() - startedAt > READ_RETRY_WINDOW_MS) break
      await new Promise((resolve) => setTimeout(resolve, delay))
      if (stale()) return
    }
    if (!res) {
      awaitedLoad.current = false
      if (quiet) return
      setLoadError(true)
      setLoading(false)
      return
    }
    awaitedLoad.current = false
    if (quiet && !res.ok && res.status !== 404) return
    if (res.ok) {
      setLoadError(false)

      const overrideMap = new Map(
        (p.fixed_expense_overrides as Array<{ fixed_expense_id: string; monthly_amount_override_vnd: number }>)
          .map((o) => [o.fixed_expense_id, o.monthly_amount_override_vnd])
      )
      const fixedExpenses = (p.fixed_expenses as Array<{ expense_id: string; expense_name: string; amount_vnd: number }>).map((e) => ({
        ...e,
        override: overrideMap.get(e.expense_id),
      }))

      const excludedSet = new Set(
        (p.excluded_insurance as Array<{ member_id: string }>).map((e) => e.member_id)
      )
      const insOverrideMap = new Map(
        (p.insurance_overrides as Array<{ member_id: string; monthly_amount_override_vnd: number }>)
          .map((o) => [o.member_id, o.monthly_amount_override_vnd])
      )
      const insuranceMembers = (p.insurance_members as InsuranceMember[]).map((m) => ({
        ...m,
        excluded: excludedSet.has(m.member_id),
        monthlyOverride: insOverrideMap.get(m.member_id),
      }))

      const plan = { id: p.id, month: p.month, year: p.year, salary_vnd: p.salary_vnd }
      const fresh = {
        plan,
        investments: p.fund_investments ?? [],
        savings: p.direct_savings ?? [],
        fixedExpenses,
        debtInstallments: (p.debt_installments ?? []) as DebtInstallment[],
        insuranceMembers,
        otherExpenses: p.other_expenses ?? [],
        goals: p.goals ?? [],
        funds: p.funds ?? [],
        recurringSavings: p.recurring_savings ?? [],
        recurringSavingOverrides: p.recurring_saving_overrides ?? [],
        dcaSkips: p.dca_skips ?? [],
        dcaPlans: p.dca_amounts ?? [],
        recurringFulfillments: p.recurring_fulfillments ?? [],
      }
      setPlanCache(month, year, fresh)
      showPlanData(fresh)
    } else if (res.status === 404) {
      // Genuine "no plan for this month yet" → the empty state.
      setLoadError(false)
      bustPlanCaches()
      const body = await res.json().catch(() => null)
      if (stale()) return
      setPreviousIncome({ month, year, salary: body?.previous_salary_vnd ?? null, from: body?.previous_salary_month ?? null })
      showPlanData({})
      // Still load fixed expenses and insurance even without a plan
      try {
        const [expRes, insRes] = await Promise.all([
          fetch('/api/v1/fixed-expenses'),
          fetch('/api/v1/insurance-members'),
        ])
        const { expenses } = expRes.ok ? await expRes.json() : { expenses: [] }
        const { members } = insRes.ok ? await insRes.json() : { members: [] }
        if (stale()) return
        setFixedExpenses((expenses ?? []).map((e: { expense_id: string; expense_name: string; amount_vnd: number }) => ({ ...e })))
        setInsuranceMembers(members ?? [])
      } catch {
        // Leave fixed/insurance empty — the month is still a valid empty plan.
        if (stale()) return
      }
    } else {
      // 401 / 500 / etc — a real failure. Keep whatever's shown and surface an
      // error state with retry rather than pretending the month is empty.
      setLoadError(true)
    }
    setLoading(false)
  }, [month, year, showPlanData])

  // The month on screen loads at once; one stepped to from another month loads
  // when the stepping stops, since it may only be on the way to a third.
  const loadedMonth = useRef('')
  useEffect(() => {
    const wanted = `${year}-${month}`
    const passing = loadedMonth.current !== '' && loadedMonth.current !== wanted
    loadedMonth.current = wanted
    const timer = passing ? setTimeout(() => { void fetchPlan() }, MONTH_SETTLE_MS) : undefined
    if (!passing) void fetchPlan()
    return () => {
      clearTimeout(timer)
      // Whatever is in flight is for a month no longer shown.
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter, not a node: its latest value is the point
      loadSeq.current++
    }
  }, [fetchPlan, month, year])

  // A save from a sheet outside this page (the bottom tabs' "+") can belong to the
  // month on screen. This page's own saves reload through their callbacks.
  useEffect(() => onOverviewChanged(() => { void fetchPlan({ force: true, quiet: true }) }), [fetchPlan])

  // Retry swaps the error card for the loading state on the press. Left on
  // screen for the length of the refetch — many seconds while the backend wakes
  // from idle — the error card made the button look dead. A challenge that
  // failed to read is read again with it: the same outage took both down.
  const { error: challengeFailed, reload: reloadChallenge } = challenge
  const refetch = useCallback(() => {
    if (!isShown()) { bustPlanCaches(); return }
    setLoadError(false)
    setLoading(true)
    if (challengeFailed) reloadChallenge()
    return fetchPlan({ force: true })
  }, [isShown, fetchPlan, challengeFailed, reloadChallenge])

  // Changing month drops the old month's figures in the same render as the
  // title, along with its plan id — the id every save on this page writes to.
  // What replaces them is the new month's own snapshot, or the skeleton.
  const goToMonth = useCallback(({ m, y }: { m: number; y: number }) => {
    if (m === shownMonth.current.month && y === shownMonth.current.year) return
    shownMonth.current = { month: m, year: y }
    loadSeq.current++
    const cached = getPlanCache(m, y)
    setMonth(m)
    setYear(y)
    setLoadError(false)
    showPlanData(cached ?? {})
    setLoading(!cached)
  }, [showPlanData])

  const navigatePrev = useCallback(() => goToMonth(prevMonth(month, year)), [goToMonth, month, year])
  const navigateNext = useCallback(() => goToMonth(nextMonth(month, year)), [goToMonth, month, year])
  const navigateToday = useCallback(() => {
    const { year, month } = businessYearMonth()
    goToMonth({ m: month, y: year })
  }, [goToMonth])

  useEffect(() => {
    const shortLabel = monthLabel(month, year, isVI, { short: true })
    setMobileTopBar({
      title: isVI ? 'Kế hoạch Tháng' : 'Monthly Plan',
      subtitle: isVI ? 'Kế hoạch' : 'Planning',
      trailing: (
        <div style={{ display: 'flex', alignItems: 'center', gap: 0, padding: 3, background: 'var(--c-card-2)', border: '1px solid var(--c-line)', borderRadius: 10 }}>
          <button
            onClick={navigatePrev}
            data-testid="mobile-prev-month"
            aria-label={isVI ? 'Tháng trước' : 'Previous month'}
            style={{ minWidth: 32, minHeight: 40, justifyContent: 'center', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 6, display: 'flex', alignItems: 'center' }}
          >
            <ChevronLeft size={16} color="var(--c-ink)" />
          </button>
          <span style={{ padding: '4px 6px', minWidth: 72, whiteSpace: 'nowrap', textAlign: 'center', fontSize: 13, fontWeight: 600, color: 'var(--c-ink)', fontVariantNumeric: 'tabular-nums', background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 7 }}>
            {shortLabel}
          </span>
          <button
            onClick={navigateNext}
            data-testid="mobile-next-month"
            aria-label={isVI ? 'Tháng sau' : 'Next month'}
            style={{ minWidth: 32, minHeight: 40, justifyContent: 'center', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 6, display: 'flex', alignItems: 'center' }}
          >
            <ChevronRight size={16} color="var(--c-ink)" />
          </button>
        </div>
      ),
    })
    return () => setMobileTopBar({ title: '' })
  }, [month, year, isVI, navigatePrev, navigateNext, setMobileTopBar])

  function handlePlanCreated(p: MonthlyPlan) {
    clearOverviewCache()
    if (isShown()) setPlan(p)
    refetch()
  }

  // Income and a one-off expense change nothing but their own figure, and the
  // server's answer to the save carries it. Show that at once and re-read the
  // plan behind it: the full read seeds DCA rows and runs some fifteen queries,
  // seconds in which the page showed a skeleton instead of what was just saved.
  function handleIncomeSaved(salaryVnd: number) {
    clearOverviewCache()
    if (!isShown()) { bustPlanCaches(); return }
    setPlan((p) => p && { ...p, salary_vnd: salaryVnd })
    void fetchPlan({ force: true, quiet: true })
  }

  function handleOtherExpenseSaved(row: OtherExpense) {
    clearOverviewCache()
    if (!isShown()) { bustPlanCaches(); return }
    setOtherExpenses((rows) => rows.some((o) => o.id === row.id)
      ? rows.map((o) => (o.id === row.id ? row : o))
      : [...rows, row])
    void fetchPlan({ force: true, quiet: true })
  }

  function handleOtherExpenseDeleted(id: string) {
    clearOverviewCache()
    if (!isShown()) { bustPlanCaches(); return }
    setOtherExpenses((rows) => rows.filter((o) => o.id !== id))
    void fetchPlan({ force: true, quiet: true })
  }

  function handlePlanDeleted() {
    clearOverviewCache()
    bustPlanCaches()
    showToast(t('deletedToast', { month: MONTHS[month - 1], year }))
    if (!isShown()) return
    showPlanData({})
    // The empty month still has its own answer: fixed costs, insurance and
    // the income to suggest.
    fetchPlan()
  }

  return (
    <>
      {/* Its own line on a phone: beside the month it squeezed the page title onto two. */}
      {!(month === initialMonth && year === initialYear) && (
        <div className="md:hidden" style={{ textAlign: 'right', margin: '-12px 0 4px' }}>
        <button
          type="button"
          onClick={navigateToday}
          data-testid="mobile-today"
          className="cn-btn ghost"
          style={{ minHeight: 44, padding: '0 4px', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--c-navy)' }}
        >
          <RotateCcw size={14} />
          {isVI ? 'Về tháng hiện tại' : 'Jump to current month'}
        </button>
        </div>
      )}

      {/* Mobile view — replaces the desktop layout on small screens */}
      <MobilePlanningView
        month={month}
        year={year}
        plan={plan}
        suggestedIncome={suggestedIncome}
        suggestedIncomeFrom={suggestedIncomeFrom}
        investments={investments}
        savings={savings}
        fixedExpenses={fixedExpenses}
        debtInstallments={debtInstallments}
        insuranceMembers={insuranceMembers}
        otherExpenses={otherExpenses}
        recurringSavings={recurringSavings}
        recurringSavingOverrides={recurringSavingOverrides}
        recurringFulfillments={recurringFulfillments}
        dcaSkips={dcaSkips}
        dcaPlans={dcaPlans}
        funds={funds}
        goals={goals}
        loading={loading}
        error={loadError}
        onRetry={refetch}
        onPlanCreated={handlePlanCreated}
        onPlanDeleted={handlePlanDeleted}
        onIncomeSaved={handleIncomeSaved}
        onOtherExpenseSaved={handleOtherExpenseSaved}
        onOtherExpenseDeleted={handleOtherExpenseDeleted}
        onRefresh={refetch}
        onToast={showToast}
        challenge={challenge}
      />

      {/* Desktop view — hidden on mobile */}
      <DesktopPlanningView
        month={month}
        year={year}
        plan={plan}
        suggestedIncome={suggestedIncome}
        suggestedIncomeFrom={suggestedIncomeFrom}
        investments={investments}
        savings={savings}
        fixedExpenses={fixedExpenses}
        debtInstallments={debtInstallments}
        insuranceMembers={insuranceMembers}
        otherExpenses={otherExpenses}
        recurringSavings={recurringSavings}
        recurringSavingOverrides={recurringSavingOverrides}
        recurringFulfillments={recurringFulfillments}
        dcaSkips={dcaSkips}
        dcaPlans={dcaPlans}
        funds={funds}
        goals={goals}
        loading={loading}
        error={loadError}
        onRetry={refetch}
        onPrev={navigatePrev}
        onNext={navigateNext}
        onToday={navigateToday}
        onPlanCreated={handlePlanCreated}
        onPlanDeleted={handlePlanDeleted}
        onIncomeSaved={handleIncomeSaved}
        onOtherExpenseSaved={handleOtherExpenseSaved}
        onOtherExpenseDeleted={handleOtherExpenseDeleted}
        onRefresh={refetch}
        onToast={showToast}
        challenge={challenge}
      />
    </>
  )
}
