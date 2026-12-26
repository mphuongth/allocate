import { describe, it, expect, vi } from 'vitest'
import { recurringFoldAmount, type FoldSaving } from '../recurringFold'
import { realizedRecurringContributions } from '../finance'
import { buildByGoal, DEPOSIT_BACKED_FULFILLMENT_SOURCES } from '../planning'

// Folding a month's recurring saving into a NEW deposit (follow-up to #342):
// "Thuế và thầu" saves 3.5M a month, and the user opens a deposit that already
// holds this month's 3.5M on top of other money. The deposit's amount is not
// 3.5M, so the month + goal + amount match (lib/finance) cannot see it, and the
// synthesized 3.5M is counted a second time beside the deposit. The fold files
// an explicit fulfillment for the month — this function decides whether the
// fold is allowed and for how much.

const GOAL = 'goal-tax'
const saving = (over: Partial<FoldSaving> = {}): FoldSaving => ({
  goal_id: GOAL, amount_vnd: 3_500_000, effective_from: null, effective_to: null, auto_counted_through: '2999-12-01', ...over,
})
const fold = (over: Partial<Parameters<typeof recurringFoldAmount>[0]> = {}) => recurringFoldAmount({
  saving: saving(), depositGoalId: GOAL, ym: '2026-12', overrideAmount: null, depositAmount: 103_500_000, ...over,
})

describe('recurringFoldAmount', () => {
  it('folds the planned amount of the month into a larger deposit', () => {
    expect(fold()).toEqual({ ok: true, amount: 3_500_000 })
  })

  it('uses this month\'s override instead of the base amount', () => {
    expect(fold({ overrideAmount: 4_000_000 })).toEqual({ ok: true, amount: 4_000_000 })
  })

  it('refuses a month the plan skipped — there is nothing to fold', () => {
    expect(fold({ overrideAmount: 0 })).toEqual({ ok: false, reason: 'skipped' })
  })

  it('allows a deposit of exactly the month\'s amount', () => {
    expect(fold({ depositAmount: 3_500_000 })).toEqual({ ok: true, amount: 3_500_000 })
  })

  it('refuses a deposit smaller than the month\'s amount — it cannot contain it', () => {
    expect(fold({ depositAmount: 3_000_000 })).toEqual({ ok: false, reason: 'exceeds_deposit' })
  })

  it('refuses a deposit in another goal — the saving would leave its own goal short', () => {
    expect(fold({ depositGoalId: 'goal-house' })).toEqual({ ok: false, reason: 'other_goal' })
  })

  it('refuses a saving that feeds no goal', () => {
    expect(fold({ saving: saving({ goal_id: null }) })).toEqual({ ok: false, reason: 'other_goal' })
  })

  it('refuses a month before the saving starts', () => {
    expect(fold({ saving: saving({ effective_from: '2027-01-01' }) })).toEqual({ ok: false, reason: 'not_active' })
  })

  it('refuses a month after the saving ends', () => {
    expect(fold({ saving: saving({ effective_to: '2026-11-30', auto_counted_through: '2999-12-01' }) })).toEqual({ ok: false, reason: 'not_active' })
  })

  it('compares the effective window by month, inclusive at both ends', () => {
    expect(fold({ saving: saving({ effective_from: '2026-12-31' }) }).ok).toBe(true)
    expect(fold({ saving: saving({ effective_to: '2026-12-01', auto_counted_through: '2999-12-01' }) }).ok).toBe(true)
  })
})

// What the fold buys, end to end on the pure side: the fulfillment it writes
// takes the synthesized month off the goal, and the Plan counts the folded
// amount once — not the whole deposit (the deposit carries no plan_id).
describe('a folded month is counted once', () => {
  const savingDef = { saving_id: 's1', name: 'Thuế thầu', goal_id: GOAL, amount_vnd: 3_500_000, effective_from: null, effective_to: null, auto_counted_through: '2999-12-01' }
  const plans = [{ id: 'plan-dec', year: 2026, month: 12 }]

  it('drops the synthesized contribution for the folded month', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-12T03:00:00Z'))
    try {
      expect(realizedRecurringContributions([savingDef], plans, [])).toHaveLength(1)
      expect(realizedRecurringContributions([savingDef], plans, [], [], [{ recurring_saving_id: 's1', ym: '2026-12' }])).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('is not a deposit-backed source, so the Plan adds the folded amount from the fulfillment', () => {
    expect(DEPOSIT_BACKED_FULFILLMENT_SOURCES.has('deposit-fold')).toBe(false)
    const rows = buildByGoal([], [], [
      { id: 's1', name: 'Thuế thầu', goalId: GOAL, goalName: 'Thuế và thầu', amount: 3_500_000, baseAmount: 3_500_000, skipped: false, overridden: false },
    ] as Parameters<typeof buildByGoal>[2], new Map([[GOAL, 'Thuế và thầu']]), undefined,
    new Map([['s1', { amount: 3_500_000, countedAsDeposit: DEPOSIT_BACKED_FULFILLMENT_SOURCES.has('deposit-fold') }]]))
    expect(rows[0].contributed).toBe(3_500_000)
    expect(rows[0].items[0].recorded).toBe(true)
  })
})
