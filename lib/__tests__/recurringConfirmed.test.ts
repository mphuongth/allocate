import { describe, it, expect, vi, afterEach } from 'vitest'
import { realizedRecurringContributions } from '../finance'

// A plan is an intention. Money only counts once the user says it went in, so a
// month nobody recorded adds nothing to assets, goals or history.
describe('realizedRecurringContributions — only recorded money counts', () => {
  afterEach(() => vi.useRealTimers())
  const saving = (over = {}) => ({
    saving_id: 's1', goal_id: 'g1', name: 'Góp quỹ', amount_vnd: 2_000_000,
    effective_from: null, effective_to: null, auto_counted_through: null, ...over,
  })
  const plans = [{ id: 'nov', year: 2026, month: 11 }, { id: 'dec', year: 2026, month: 12 }]
  const at = () => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-15T05:00:00Z')) }

  it('counts nothing for months the user has not recorded, this month or an earlier one', () => {
    at()
    expect(realizedRecurringContributions([saving()], plans, [])).toEqual([])
  })

  it('keeps what was already counted before the rule changed, and nothing after it', () => {
    at()
    const out = realizedRecurringContributions([saving({ auto_counted_through: '2026-11-01' })], plans, [])
    expect(out.map((c) => c.date)).toEqual(['2026-11-01'])
  })
})
