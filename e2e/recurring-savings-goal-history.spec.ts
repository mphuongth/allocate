import { test, expect } from '@playwright/test'
import * as api from './helpers/api'
import { makeCleanupStack } from './helpers/cleanup'
import { businessYearMonth } from '../lib/dates'

// A recurring saving is a plan. A month of it counts toward the goal and net worth
// once it is recorded, and exactly once — never just because the month arrived.
// Months counted under the earlier rule are kept as opening balances and still surface.

const cleanup = makeCleanupStack()
test.afterEach(() => cleanup.run())

const { month: MONTH, year: YEAR } = businessYearMonth()
const MONTH_START = `${YEAR}-${String(MONTH).padStart(2, '0')}-01`

async function netWorth(page: import('@playwright/test').Page): Promise<number> {
  const res = await page.request.get('/api/v1/dashboard/overview')
  expect(res.ok()).toBeTruthy()
  return (await res.json()).netWorth.netWorth as number
}

test('a recurring month counts once recorded, not when planned', async ({ page }) => {
  const goal = await api.createGoal({ goal_name: 'E2E Recurring Goal', target_amount: 100_000_000 })
  cleanup.add(() => api.deleteGoal(goal.goal_id))

  const plan = await api.createMonthlyPlan({ month: MONTH, year: YEAR, salary_vnd: 30_000_000 })
  cleanup.add(() => api.deleteMonthlyPlan(plan.id))

  // Net worth baseline before the recurring saving exists (delta is robust to
  // whatever else lives in the test account).
  const before = await netWorth(page)

  const saving = await api.createRecurringSaving({
    name: 'E2E VCB Recurring',
    goal_id: goal.goal_id,
    amount_vnd: 7_000_000,
    effective_from: MONTH_START,
  })
  cleanup.add(() => api.deleteRecurringSaving(saving.saving_id))

  // Planned only: nothing is counted. A tolerance rather than equality — deposits
  // accrue against the wall clock, so net worth drifts a few VND between reads.
  expect(Math.abs((await netWorth(page)) - before)).toBeLessThan(10_000)

  const deposit = await api.createTransaction({
    asset_type: 'bank', amount_vnd: 7_000_000, investment_date: MONTH_START, goal_id: goal.goal_id, notes: 'E2E VCB Recorded',
  })
  cleanup.add(() => api.deleteTransaction(deposit.transaction_id))
  await api.createRecurringFulfillment({
    recurring_saving_id: saving.saving_id, ym: MONTH_START.slice(0, 7), amount_vnd: 7_000_000,
  })
  cleanup.add(() => api.deleteRecurringFulfillments(saving.saving_id))

  // Recorded: counted once.
  const delta = (await netWorth(page)) - before
  expect(delta).toBeGreaterThan(6_999_000)
  expect(delta).toBeLessThan(7_010_000)

  await page.goto('/dashboard')
  await page.waitForLoadState('networkidle')

  const goalCard = page.getByText('E2E Recurring Goal').first()
  await expect(goalCard).toBeVisible({ timeout: 10_000 })
  await goalCard.click()

  const panel = page.getByTestId('desktop-goal-detail')
  await expect(panel).toBeVisible({ timeout: 5_000 })

  // Progress: the goal's saved value holds the recorded month (7M), once.
  await expect(panel.getByTestId('desktop-goal-detail-value')).toContainText('7.000.000', { timeout: 5_000 })

  // History: the recorded deposit, and no second row made up from the plan.
  await panel.getByRole('button', { name: /^(History|Lịch sử)$/ }).click()
  await expect(panel.getByText('E2E VCB Recorded')).toBeVisible({ timeout: 5_000 })
  await expect(panel.getByText('E2E VCB Recurring')).toHaveCount(0)
})

test('a fulfilled recurring month is hidden from goal history (already folded into a deposit)', async ({ page }) => {
  // Regression: when a recurring saving's month is folded into a renewed/topped-up
  // deposit, a recurring_saving_fulfillments row records it and the amount lives in
  // that deposit's principal. The goal detail must NOT also synthesize the recurring
  // contribution row, or the goal shows it twice — once as the recurring row, once
  // inside the deposit. The dashboard overview already honours fulfillments; the
  // goal-detail recurring-contributions endpoint must too.
  const goal = await api.createGoal({ goal_name: 'E2E Fulfilled Month Goal', target_amount: 100_000_000 })
  cleanup.add(() => api.deleteGoal(goal.goal_id))

  const plan = await api.createMonthlyPlan({ month: MONTH, year: YEAR, salary_vnd: 30_000_000 })
  cleanup.add(() => api.deleteMonthlyPlan(plan.id))

  // A real deposit so the goal card reliably renders and History has a concrete row.
  const deposit = await api.createTransaction({
    asset_type: 'bank', amount_vnd: 20_000_000, investment_date: MONTH_START,
    interest_rate: 5, goal_id: goal.goal_id, notes: 'E2E Folded Deposit',
  })
  cleanup.add(() => api.deleteTransaction(deposit.transaction_id))

  const saving = await api.createRecurringSaving({
    name: 'E2E Folded Recurring', goal_id: goal.goal_id, amount_vnd: 5_000_000, effective_from: MONTH_START,
  })
  cleanup.add(() => api.deleteRecurringSaving(saving.saving_id))

  // The month was settled by folding the recurring into the deposit.
  const ym = `${YEAR}-${String(MONTH).padStart(2, '0')}`
  await api.createRecurringFulfillment({ recurring_saving_id: saving.saving_id, ym, amount_vnd: 5_000_000 })
  cleanup.add(() => api.deleteRecurringFulfillments(saving.saving_id))

  // Endpoint: the fulfilled month yields no synthesized contribution.
  const res = await page.request.get(`/api/v1/savings-goals/${goal.goal_id}/recurring-contributions`)
  expect(res.ok()).toBeTruthy()
  expect((await res.json()).contributions).toHaveLength(0)

  // UI: both tabs show the real deposit but NOT the folded recurring row — the
  // bug surfaced in Investments AND History (they share one merged list).
  await page.goto('/dashboard')
  await page.waitForLoadState('networkidle')
  const goalCard = page.getByText('E2E Fulfilled Month Goal').first()
  await expect(goalCard).toBeVisible({ timeout: 10_000 })
  await goalCard.click()
  const panel = page.getByTestId('desktop-goal-detail')
  await expect(panel).toBeVisible({ timeout: 5_000 })

  // Investments tab (default): deposit present, folded recurring absent.
  await expect(panel.getByText('E2E Folded Deposit')).toBeVisible({ timeout: 5_000 })
  await expect(panel.getByText('E2E Folded Recurring')).toHaveCount(0)

  // History tab: same.
  await panel.getByRole('button', { name: /^(History|Lịch sử)$/ }).click()
  await expect(panel.getByText('E2E Folded Deposit')).toBeVisible({ timeout: 5_000 })
  await expect(panel.getByText('E2E Folded Recurring')).toHaveCount(0)
})

test('a closed-cycle snapshot deposit does not suppress a realized recurring contribution', async ({ page }) => {
  // Regression for the deposit-suppression pool: the goal detail suppresses a
  // synthesized recurring row when a real logged deposit matches it on
  // (month, goal, amount). Renewal snapshots (renewed_from set) are bank/investment
  // rows in the same goal too, so they used to leak into that pool — and the
  // maturity-combine flow writes BOTH a fulfillment AND a snapshot. A snapshot whose
  // amount coincided with a recurring would then wrongly hide it. The pool must
  // exclude snapshots, exactly as the dashboard overview already does.
  const goal = await api.createGoal({ goal_name: 'E2E Snapshot Pool Goal', target_amount: 100_000_000 })
  cleanup.add(() => api.deleteGoal(goal.goal_id))

  const plan = await api.createMonthlyPlan({ month: MONTH, year: YEAR, salary_vnd: 30_000_000 })
  cleanup.add(() => api.deleteMonthlyPlan(plan.id))

  const AMOUNT = 6_000_000
  // The active row the cycle renewed into (the snapshot's renewed_from target).
  const active = await api.createTransaction({
    asset_type: 'bank', amount_vnd: 50_000_000, investment_date: MONTH_START, interest_rate: 5,
    goal_id: goal.goal_id, notes: 'E2E Snapshot Active',
  })
  cleanup.add(() => api.deleteTransaction(active.transaction_id))
  // A closed-cycle snapshot whose amount equals the recurring amount (same month+goal).
  const snapshot = await api.createTransaction({
    asset_type: 'bank', amount_vnd: AMOUNT, investment_date: MONTH_START, interest_rate: 5,
    goal_id: goal.goal_id, notes: 'E2E Snapshot Old Cycle',
    renewed_from_transaction_id: active.transaction_id,
  })
  cleanup.add(() => api.deleteTransaction(snapshot.transaction_id))

  // NOT fulfilled — the recurring must still surface; the snapshot must not consume it.
  const saving = await api.createRecurringSaving({
    name: 'E2E Snapshot Recurring', goal_id: goal.goal_id, amount_vnd: AMOUNT, effective_from: MONTH_START,
  })
  cleanup.add(() => api.deleteRecurringSaving(saving.saving_id))
  const opening = await api.createOpeningBalance({
    saving_id: saving.saving_id, goal_id: goal.goal_id, name: 'E2E Snapshot Recurring', month: MONTH_START, amount_vnd: AMOUNT,
  })
  cleanup.add(() => api.deleteOpeningBalance(opening.id))

  const res = await page.request.get(`/api/v1/savings-goals/${goal.goal_id}/recurring-contributions`)
  expect(res.ok()).toBeTruthy()
  const notes = ((await res.json()).contributions as Array<{ notes: string }>).map((c) => c.notes)
  expect(notes).toContain('E2E Snapshot Recurring')
})
