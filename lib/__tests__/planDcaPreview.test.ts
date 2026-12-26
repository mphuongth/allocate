import { describe, expect, it } from 'vitest'
import { previewPlanDca } from '../planDcaPreview'

const fund = (over = {}) => ({ id: 'f', name: 'VESAF', is_dca: true, dca_monthly_amount_vnd: 3, dca_goal_id: 'g', ...over })
const run = (over: Partial<Parameters<typeof previewPlanDca>[0]> = {}) => previewPlanDca({
  amounts: [], funds: [fund()], skippedFundIds: [], purchases: [], goalNames: new Map([['g', 'Nhà']]), ...over,
})
const row = (over = {}) => ({ fund_id: 'f', goal_id: 'g', amount_vnd: 2, is_override: false, ...over })
const buy = (over = {}) => ({ fund_id: 'f', goal_id: 'g', amount_vnd: 5, units: 1, is_dca_seeded: true, ...over })

describe('previewPlanDca', () => {
  it('plans a DCA the month has not been opened with yet', () => {
    expect(run().amounts).toEqual([expect.objectContaining({ fund_id: 'f', amount_vnd: 3, savings_goals: { goal_name: 'Nhà' }, funds: { name: 'VESAF', dca_monthly_amount_vnd: 3 } })])
  })
  it('names no goal for a DCA that has none', () => {
    expect(run({ funds: [fund({ dca_goal_id: null })] }).amounts).toEqual([expect.objectContaining({ goal_id: null, savings_goals: null })])
  })
  it('follows the fund until bought, except where the month has its own amount', () => {
    expect(run({ amounts: [row()] }).amounts[0].amount_vnd).toBe(3)
    expect(run({ amounts: [row({ is_override: true })] }).amounts[0].amount_vnd).toBe(2)
    expect(run({ amounts: [row()], purchases: [buy()] }).amounts[0].amount_vnd).toBe(2)
  })
  it('takes a purchase with no planned amount as what was planned', () => {
    expect(run({ purchases: [buy()] }).amounts).toEqual([expect.objectContaining({ amount_vnd: 5 })])
  })
  it('leaves out a skipped fund and one whose DCA has stopped', () => {
    expect(run({ skippedFundIds: ['f'] }).amounts).toEqual([])
    const stopped = [fund({ is_dca: false })]
    expect(run({ funds: stopped, amounts: [row()] }).amounts).toEqual([])
    expect(run({ funds: stopped, amounts: [row()], purchases: [buy()] }).amounts).toEqual([row()])
    expect(run({ funds: [], purchases: [buy()] }).amounts).toEqual([expect.objectContaining({ funds: null })])
  })
  it('drops the placeholder purchase, which the amount already stands for', () => {
    expect(run({ purchases: [buy({ units: null })] })).toEqual({ amounts: [expect.objectContaining({ amount_vnd: 3 })], purchases: [] })
  })
})
