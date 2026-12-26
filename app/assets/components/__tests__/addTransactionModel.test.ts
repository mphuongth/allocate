import { describe, it, expect } from 'vitest'
import {
  computeFundPricing, computeSellPreview, bankReceivedPrefill, buildBuyPayload, buildEditPayload, isBankLabel, buildSellPayload, listTopUpBooks, defaultBookChoice, matchingRecurring, displayIsoDate, buildRecordTopUp, recordDefaultChoice, recordFolds, leavesPlanLine, lastRecording, sameTermMaturity,
  type PreviewHolding, type TxForm, type BookCandidateRow,
} from '../addTransactionModel'

// The Add-transaction sheet's preview math (#467): pure derivations that feed the
// summary UI (NAV prefill, sell gain/loss, bank principal split, gold profit) and
// the confirm-button gate. Extracted from AddTransactionSheet so the numbers can
// be pinned without a full component render.

describe('computeFundPricing', () => {
  it("falls back to the fund's current NAV and derives units from amount ÷ NAV", () => {
    const p = computeFundPricing({ nav: '', amount: '1.000.000', units: '', currentNav: 20_000 })
    expect(p.navNum).toBe(20_000)
    expect(p.displayNav).toBe('20000')      // shows the current NAV when the field is empty
    expect(p.navIsCurrent).toBe(true)
    expect(p.autoUnits).toBe('50.00')       // 1,000,000 ÷ 20,000
  })

  it('uses an edited NAV and flags it as no longer current', () => {
    const p = computeFundPricing({ nav: '25000', amount: '1000000', units: '', currentNav: 20_000 })
    expect(p.navNum).toBe(25_000)
    expect(p.displayNav).toBe('25000')
    expect(p.navIsCurrent).toBe(false)
    expect(p.autoUnits).toBe('40.00')       // 1,000,000 ÷ 25,000
  })

  it('leaves an explicit units entry untouched (two-way link stops overwriting it)', () => {
    const p = computeFundPricing({ nav: '', amount: '1000000', units: '12.5', currentNav: 20_000 })
    expect(p.autoUnits).toBe('12.5')
  })

  it('handles no selected fund (empty NAV, not current)', () => {
    const p = computeFundPricing({ nav: '', amount: '', units: '', currentNav: undefined })
    expect(p.navNum).toBe(0)
    expect(p.displayNav).toBe('')
    expect(p.navIsCurrent).toBe(false)
  })
})

const fund: PreviewHolding = { type: 'fund', currentValue: 2_000_000, navPerUnit: 20_000, gainPct: 25, purchasePrice: 18_000, units: 100 }
const bank: PreviewHolding = { type: 'bank', currentValue: 5_000_000, navPerUnit: null, gainPct: null, purchasePrice: 5_000_000, units: null }
const gold: PreviewHolding = { type: 'gold', currentValue: 18_400_000, navPerUnit: 9_200_000, gainPct: null, purchasePrice: 18_000_000, units: 2 }

const base = { received: '', goldSellQty: '', goldSellPrice: '' }

describe('computeSellPreview — fund', () => {
  it('derives max, tax (0.1%), gain/loss and enables the sell', () => {
    const s = computeSellPreview({ assetType: 'fund', dir: 'sell', holding: fund, sellAmount: '1000000', ...base })
    expect(s.sellMax).toBe(2_000_000)
    expect(s.numSell).toBe(1_000_000)
    expect(s.sellOverMax).toBe(false)
    expect(s.sellRemaining).toBe(1_000_000)
    expect(s.sellNav).toBe(20_000)
    expect(s.sellGainLoss).toBe(200_000)     // 1,000,000 × 25 / 125
    expect(s.sellTax).toBe(1_000)            // round(1,000,000 × 0.001)
    expect(s.sellDisabled).toBe(false)
  })

  it('caps at whole đồng, so selling the rounded "All" figure is not over the max', () => {
    const holding = { ...fund, currentValue: 44_644_087.56 }
    const all = computeSellPreview({ assetType: 'fund', dir: 'sell', holding, sellAmount: '44644088', ...base })
    expect(all.sellMax).toBe(44_644_088)
    expect(all.sellDisabled).toBe(false)
    expect(all.sellRemaining).toBe(0)
    const over = computeSellPreview({ assetType: 'fund', dir: 'sell', holding, sellAmount: '44644089', ...base })
    expect(over.sellDisabled).toBe(true)
  })

  it('flags over-balance and disables the sell', () => {
    const s = computeSellPreview({ assetType: 'fund', dir: 'sell', holding: fund, sellAmount: '3000000', ...base })
    expect(s.sellOverMax).toBe(true)
    expect(s.sellDisabled).toBe(true)
  })
})

describe('computeSellPreview — bank', () => {
  it('splits principal out of the received cash and shows the gain', () => {
    const s = computeSellPreview({ assetType: 'bank', dir: 'sell', holding: bank, sellAmount: '5000000', received: '5200000', goldSellQty: '', goldSellPrice: '' })
    expect(s.numReceived).toBe(5_200_000)
    expect(s.bankPctOfPrincipal).toBe(1)
    expect(s.bankWithdrawPrincipal).toBe(5_000_000)
    expect(s.bankGain).toBe(200_000)         // received − principal withdrawn
    expect(s.sellDisabled).toBe(false)
  })

  it('disables when nothing received', () => {
    const s = computeSellPreview({ assetType: 'bank', dir: 'sell', holding: bank, sellAmount: '5000000', received: '0', goldSellQty: '', goldSellPrice: '' })
    expect(s.sellDisabled).toBe(true)
  })
})

// Same defect as the withdrawal sheet's (#578), in the Add-transaction sell path:
// the entered amount was converted into a fraction of the deposit's current value
// and applied to the principal, so a partial withdrawal never recorded the
// principal the user typed. Only reachable when value != principal, which the
// `bank` fixture above (5M on 5M) can't express.
describe('computeSellPreview — partial bank withdrawal where value != principal (#578)', () => {
  const book: PreviewHolding = {
    type: 'bank', currentValue: 20_385_398, navPerUnit: null, gainPct: null,
    purchasePrice: 20_239_452, units: null,
  }

  it('withdraws exactly the entered principal, and reports the interest paid', () => {
    const s = computeSellPreview({ assetType: 'bank', dir: 'sell', holding: book, sellAmount: '4365100', received: '4366416', goldSellQty: '', goldSellPrice: '' })
    // The old proportional conversion produced 4,333,849 and a gain of 32,567.
    expect(s.bankWithdrawPrincipal).toBe(4_365_100)
    expect(s.bankGain).toBe(1_316)
    expect(s.sellRemaining).toBe(15_874_352)
    expect(s.sellDisabled).toBe(false)
  })

  it('caps the withdrawal at the remaining principal, not the current value', () => {
    const s = computeSellPreview({ assetType: 'bank', dir: 'sell', holding: book, sellAmount: '20300000', received: '20300000', goldSellQty: '', goldSellPrice: '' })
    expect(s.sellMax).toBe(20_239_452)
    expect(s.sellOverMax).toBe(true)
    expect(s.sellDisabled).toBe(true)
  })

  it('still caps a fund sell at its current value', () => {
    const s = computeSellPreview({ assetType: 'fund', dir: 'sell', holding: fund, sellAmount: '1900000', ...base })
    expect(s.sellMax).toBe(2_000_000)
    expect(s.sellOverMax).toBe(false)
  })

  it('prefills the received cash with the interest accrued on that principal', () => {
    expect(bankReceivedPrefill(book, 4_365_100)).toBe(4_396_577)
    // "All" withdraws the whole principal and estimates the whole current value.
    expect(bankReceivedPrefill(book, 20_239_452)).toBe(20_385_398)
  })

  it('prefills nothing extra for a holding it has no principal for', () => {
    expect(bankReceivedPrefill(null, 1_000)).toBe(1_000)
  })
})

describe('computeSellPreview — gold', () => {
  it('computes proceeds, cost basis (per-chi), profit and remaining units', () => {
    const s = computeSellPreview({ assetType: 'gold', dir: 'sell', holding: gold, sellAmount: '', received: '', goldSellQty: '1', goldSellPrice: '9200000' })
    expect(s.goldMaxUnits).toBe(2)
    expect(s.goldBuyUnit).toBe(9_000_000)    // round(18,000,000 ÷ 2)
    expect(s.goldProceeds).toBe(9_200_000)   // 1 × 9,200,000
    expect(s.goldCost).toBe(9_000_000)
    expect(s.goldProfit).toBe(200_000)
    expect(s.goldRemUnits).toBe(1)
    expect(s.isOverUnits).toBe(false)
    expect(s.sellDisabled).toBe(false)
  })

  it('flags selling more chi than held', () => {
    const s = computeSellPreview({ assetType: 'gold', dir: 'sell', holding: gold, sellAmount: '', received: '', goldSellQty: '3', goldSellPrice: '9200000' })
    expect(s.isOverUnits).toBe(true)
    expect(s.sellDisabled).toBe(true)
  })
})

describe('computeSellPreview — gates', () => {
  it('disables when no holding is selected (sell direction)', () => {
    const s = computeSellPreview({ assetType: 'fund', dir: 'sell', holding: null, sellAmount: '1000000', ...base })
    expect(s.sellDisabled).toBe(true)
  })

  it('never disables in the buy direction', () => {
    const s = computeSellPreview({ assetType: 'fund', dir: 'buy', holding: null, sellAmount: '', ...base })
    expect(s.sellDisabled).toBe(false)
  })
})

const emptyForm: TxForm = {
  assetType: 'fund', date: '2026-07-24', goalId: '', note: '',
  fundId: '', amount: '', units: '', nav: '', selectedFundNav: undefined,
  bankCode: '', selectedBankName: '', depositType: 'term', bankAmount: '', rate: '', maturity: '',
  goldProvider: '', goldUnit: 'chi', goldQty: '', goldPrice: '',
}
const form = (over: Partial<TxForm>): TxForm => ({ ...emptyForm, ...over })
const ok = (r: ReturnType<typeof buildBuyPayload>) => { if (!r.ok) throw new Error('expected ok'); return r.payload }

describe('buildBuyPayload', () => {
  it('fund: amount + units=amount÷NAV + plan envelope', () => {
    const p = ok(buildBuyPayload(form({ assetType: 'fund', fundId: 'f1', amount: '1.000.000', nav: '20000', goalId: 'g1' }), 'plan-9'))
    expect(p).toEqual({
      asset_type: 'fund', transaction_type: 'investment', investment_date: '2026-07-24',
      notes: null, goal_id: 'g1', plan_id: 'plan-9',
      fund_id: 'f1', amount_vnd: 1_000_000, units: 50, unit_price: 20_000,
    })
  })

  it('fund: missing fund → fundRequired; missing amount → amountRequired', () => {
    expect(buildBuyPayload(form({ assetType: 'fund', amount: '1000000' }), null)).toEqual({ ok: false, errorKey: 'fundRequired' })
    expect(buildBuyPayload(form({ assetType: 'fund', fundId: 'f1' }), null)).toEqual({ ok: false, errorKey: 'amountRequired' })
  })

  it('bank: accumulating flag only for an accumulating book; bank name becomes notes', () => {
    const p = ok(buildBuyPayload(form({ assetType: 'bank', bankAmount: '5.000.000', bankCode: 'VCB', selectedBankName: 'Vietcombank', depositType: 'accumulating', rate: '6', maturity: '2027-01-01' }), null))
    expect(p).toMatchObject({ asset_type: 'bank', amount_vnd: 5_000_000, bank_code: 'VCB', notes: 'Vietcombank', interest_rate: 6, expiry_date: '2027-01-01', accumulating: true })
    const term = ok(buildBuyPayload(form({ assetType: 'bank', bankAmount: '5000000', depositType: 'term', bankCode: 'VCB', rate: '6', maturity: '2027-04-01' }), null))
    expect(term).not.toHaveProperty('accumulating')
  })

  it('bank: the note the user typed is kept; the bank is only the name of a deposit without one (#943)', () => {
    const bank = { assetType: 'bank' as const, bankAmount: '7000000', bankCode: 'TCB', selectedBankName: 'Techcombank', rate: '5.5', maturity: '2027-04-01' }
    for (const build of [(f: TxForm) => buildBuyPayload(f, null), (f: TxForm) => buildEditPayload(f)]) {
      expect(ok(build(form({ ...bank, note: 'Tiền thưởng Tết của mẹ' })))).toMatchObject({ notes: 'Tiền thưởng Tết của mẹ', bank_code: 'TCB' })
      expect(ok(build(form({ ...bank, note: '  ' })))).toMatchObject({ notes: 'Techcombank', bank_code: 'TCB' })
    }
  })

  it('bank: a term deposit carries the fund it moves to at maturity', () => {
    const p = ok(buildBuyPayload(form({ assetType: 'bank', bankAmount: '5000000', depositType: 'term', bankCode: 'VCB', rate: '6', maturity: '2027-04-01', targetFundId: 'fund-e1' }), null))
    expect(p).toMatchObject({ target_fund_id: 'fund-e1' })
    const none = ok(buildBuyPayload(form({ assetType: 'bank', bankAmount: '5000000', depositType: 'term', bankCode: 'VCB', rate: '6', maturity: '2027-04-01', targetFundId: '' }), null))
    expect(none).toMatchObject({ target_fund_id: null })
  })

  it('bank: a term deposit is refused without its bank, rate or maturity, or with a maturity not after it opens', () => {
    const whole = { assetType: 'bank' as const, bankAmount: '5000000', depositType: 'term' as const, date: '2025-12-01', bankCode: 'VCB', rate: '6', maturity: '2026-06-01' }
    const refusal = (over: Partial<TxForm>) => buildBuyPayload(form({ ...whole, ...over }), null)
    expect(refusal({ bankCode: '' })).toEqual({ ok: false, errorKey: 'bankRequired' })
    expect(refusal({ rate: '' })).toEqual({ ok: false, errorKey: 'termRateRequired' })
    expect(refusal({ maturity: '' })).toEqual({ ok: false, errorKey: 'maturityRequired' })
    expect(refusal({ maturity: '2025-12-01' })).toEqual({ ok: false, errorKey: 'maturityNotAfterDeposit' })
    // A book is held to the date order only.
    expect(refusal({ depositType: 'accumulating', bankCode: '', maturity: '2025-06-01' })).toEqual({ ok: false, errorKey: 'maturityNotAfterDeposit' })
    expect(refusal({ depositType: 'accumulating', bankCode: '', maturity: '' }).ok).toBe(true)
  })

  it('bank: a flex deposit sends its own rate, but not a maturity left over from another type', () => {
    expect(ok(buildBuyPayload(form({ assetType: 'bank', bankAmount: '5000000', depositType: 'flex', date: '2025-12-01', rate: '6', maturity: '2025-06-01' }), null)))
      .toMatchObject({ interest_rate: 6, expiry_date: null })
  })

  it('bank: only a term deposit has a target fund — a book or a flex deposit never sends one', () => {
    // A book's tranches mature together and are settled by their own flow; a
    // flex deposit has no maturity. The column refuses both (20261001000001).
    for (const depositType of ['accumulating', 'flex'] as const) {
      const p = ok(buildBuyPayload(form({ assetType: 'bank', bankAmount: '5000000', depositType, targetFundId: 'fund-e1' }), null))
      expect(p).not.toHaveProperty('target_fund_id')
    }
  })

  it('fund and gold never send a target fund', () => {
    expect(ok(buildBuyPayload(form({ assetType: 'fund', fundId: 'f1', amount: '1000000', nav: '20000', targetFundId: 'fund-e1' }), null))).not.toHaveProperty('target_fund_id')
    expect(ok(buildBuyPayload(form({ assetType: 'gold', goldQty: '1', goldPrice: '9000000', targetFundId: 'fund-e1' }), null))).not.toHaveProperty('target_fund_id')
  })

  it('gold: luông normalizes to chỉ (×10 units, ÷10 price)', () => {
    const p = ok(buildBuyPayload(form({ assetType: 'gold', goldUnit: 'luong', goldQty: '1', goldPrice: '92.000.000', goldProvider: 'PNJ' }), null))
    expect(p).toMatchObject({ asset_type: 'gold', amount_vnd: 92_000_000, units: 10, unit_price: 9_200_000, notes: 'PNJ' })
  })
})

describe('isBankLabel', () => {
  it('reads a note that is just the stored bank’s name as the label, whatever its case', () => {
    expect(isBankLabel(' PVcombank ', 'PVcomBank')).toBe(true)
  })
  it('leaves anything else to the user, another bank’s name included', () => {
    expect(isBankLabel('Vietcombank', 'Techcombank')).toBe(false)
    expect(isBankLabel('Techcombank của mẹ', 'Techcombank')).toBe(false)
    expect(isBankLabel('Techcombank', undefined)).toBe(false)
    expect(isBankLabel('', 'Techcombank')).toBe(false)
  })
})

describe('buildEditPayload', () => {
  // A book's notes are its name and an edit of any tranche writes them to all of
  // them (update_deposit_book), so a note nobody touched is not sent.
  it('bank: an edit that leaves a book’s note and bank alone sends no notes', () => {
    const book = { assetType: 'bank' as const, bankAmount: '5000000', depositType: 'accumulating' as const, bankCode: 'VCB', selectedBankName: 'Vietcombank', note: 'Tháng 5' }
    const stored = { bank_code: 'VCB', interest_rate: 6, expiry_date: null, deposit_group_id: 'b1', notes: 'Tháng 5' }
    expect(ok(buildEditPayload(form(book), stored))).not.toHaveProperty('notes')
    expect(ok(buildEditPayload(form({ ...book, note: 'Sổ Tết' }), stored))).toMatchObject({ notes: 'Sổ Tết' })
    // Named after its bank: moves with it.
    expect(ok(buildEditPayload(form({ ...book, note: '', bankCode: 'TCB', selectedBankName: 'Techcombank' }), { ...stored, notes: 'Vietcombank' })))
      .toMatchObject({ notes: 'Techcombank', bank_code: 'TCB' })
    // Cleared: back to the bank's name.
    expect(ok(buildEditPayload(form({ ...book, note: '' }), stored))).toMatchObject({ notes: 'Vietcombank' })
  })

  // Choosing "Tích luỹ" on a term deposit used to send nothing: the save said
  // it worked and the deposit stayed a term deposit.
  it('asks for an accumulating book when "Tích luỹ" is chosen, with its lock window', () => {
    expect(ok(buildEditPayload(form({ assetType: 'bank', bankAmount: '5000000', depositType: 'accumulating', topUpLockDays: '30' }))))
      .toMatchObject({ accumulating: true, top_up_lock_days: 30 })
    expect(ok(buildEditPayload(form({ assetType: 'bank', bankAmount: '5000000', depositType: 'accumulating', topUpLockDays: '' }))))
      .not.toHaveProperty('top_up_lock_days')
  })

  it('does not ask for a book when the deposit stays term or flex', () => {
    expect(ok(buildEditPayload(form({ assetType: 'bank', bankAmount: '5000000', depositType: 'term', bankCode: 'VCB', rate: '6', maturity: '2027-04-01' })))).not.toHaveProperty('accumulating')
    expect(ok(buildEditPayload(form({ assetType: 'bank', bankAmount: '5000000', depositType: 'flex' })))).not.toHaveProperty('accumulating')
  })

  it('fund: no transaction_type / plan_id', () => {
    const p = ok(buildEditPayload(form({ assetType: 'fund', fundId: 'f1', amount: '1000000', nav: '25000' })))
    expect(p).toEqual({
      asset_type: 'fund', fund_id: 'f1', investment_date: '2026-07-24',
      amount_vnd: 1_000_000, units: 40, unit_price: 25_000, goal_id: null, notes: null,
    })
    expect(p).not.toHaveProperty('transaction_type')
  })

  it('bank: editing a term deposit sets or clears its target fund', () => {
    expect(ok(buildEditPayload(form({ assetType: 'bank', bankAmount: '5000000', depositType: 'term', bankCode: 'VCB', rate: '6', maturity: '2027-04-01', targetFundId: 'fund-e1' })))).toMatchObject({ target_fund_id: 'fund-e1' })
    expect(ok(buildEditPayload(form({ assetType: 'bank', bankAmount: '5000000', depositType: 'term', bankCode: 'VCB', rate: '6', maturity: '2027-04-01', targetFundId: '' })))).toMatchObject({ target_fund_id: null })
  })

  it('bank: an old gap does not block an edit, but a flex deposit made term is asked for everything', () => {
    const f = form({ assetType: 'bank', bankAmount: '5000000', depositType: 'term', rate: '6', maturity: '2027-04-01' })
    expect(ok(buildEditPayload(f, { bank_code: null, interest_rate: 6, expiry_date: '2027-04-01' }))).toMatchObject({ interest_rate: 6, bank_code: null })
    // Whether or not the flexible deposit had a rate (#870).
    for (const interest_rate of [null, 6]) {
      const stored = { bank_code: null, interest_rate, expiry_date: null }
      expect(buildEditPayload(f, stored)).toEqual({ ok: false, errorKey: 'bankRequired' })
      expect(buildEditPayload({ ...f, bankCode: 'VCB', maturity: '' }, stored)).toEqual({ ok: false, errorKey: 'maturityRequired' })
    }
  })

  it('bank: a term deposit edited into a flexible one loses its maturity and keeps the rate', () => {
    const f = form({ assetType: 'bank', bankAmount: '5000000', depositType: 'flex', rate: '0.5', maturity: '2027-04-01' })
    expect(ok(buildEditPayload(f, { bank_code: 'VCB', interest_rate: 6, expiry_date: '2027-04-01' }))).toMatchObject({ interest_rate: 0.5, expiry_date: null })
  })

  it('bank: editing a flex deposit clears any target fund; editing a book leaves the field alone', () => {
    expect(ok(buildEditPayload(form({ assetType: 'bank', bankAmount: '5000000', depositType: 'flex', targetFundId: 'fund-e1' })))).toMatchObject({ target_fund_id: null })
    // A book goes through update_deposit_book, which has no target fund at all.
    expect(ok(buildEditPayload(form({ assetType: 'bank', bankAmount: '5000000', depositType: 'accumulating', targetFundId: 'fund-e1' })))).not.toHaveProperty('target_fund_id')
  })

  it('bank/gold carry explicit fund_id: null', () => {
    expect(ok(buildEditPayload(form({ assetType: 'bank', bankAmount: '5000000', depositType: 'flex' })))).toMatchObject({ asset_type: 'bank', fund_id: null })
    expect(ok(buildEditPayload(form({ assetType: 'gold', goldQty: '2', goldPrice: '9000000' })))).toMatchObject({ asset_type: 'gold', fund_id: null, units: 2 })
  })
})

describe('buildSellPayload', () => {
  const date = '2026-07-24'
  const zero = { numSell: 0, sellOverMax: false, sellNav: null, numGoldSellQty: 0, isOverUnits: false, goldProceeds: 0, goldCost: null, numReceived: 0, bankWithdrawPrincipal: 0 }

  it('fund: proportional principal_withdrawn + units_withdrawn=amount÷NAV', () => {
    // costBasis is what those 100 units cost; the sale takes half of it because it
    // sells half the units. purchasePrice is display-only now (#587).
    const holding = { type: 'fund' as const, fundId: 'f1', purchasePrice: 18_000, costBasis: 1_800_000, currentValue: 2_000_000, units: 100 }
    const preview = { ...zero, numSell: 1_000_000, sellNav: 20_000 }
    const p = ok(buildSellPayload(holding, preview, { date, note: '' }))
    expect(p).toEqual({
      transaction_type: 'withdrawal', asset_type: 'fund', fund_id: 'f1', investment_date: date,
      amount_vnd: 1_000_000, units_withdrawn: 50,
      principal_withdrawn: 900_000, goal_id: null, notes: null,   // (1M/2M)×(18000×100)
    })
  })

  // The dashboard aggregates a fund per (goal, fund), and so does the balance the
  // server now measures a sell against (#587). A sell of a goal-allocated fund
  // posted with goal_id: null drew down the Unallocated bucket instead — the
  // goal's holding never moved, and once the server enforces the balance that
  // sell is refused outright. The sell has to carry the holding's own goal.
  it('fund: the sell belongs to the goal the holding sits in', () => {
    const holding = {
      type: 'fund' as const, fundId: 'f1', goalId: 'goal-1',
      purchasePrice: 18_000, currentValue: 2_000_000, units: 100,
    }
    const preview = { ...zero, numSell: 1_000_000, sellNav: 20_000 }
    expect(ok(buildSellPayload(holding, preview, { date, note: '' }))).toMatchObject({ goal_id: 'goal-1' })
  })

  it('non-fund sells carry the holding’s goal too', () => {
    const bank = { type: 'bank' as const, transactionId: 't1', goalId: 'goal-2', purchasePrice: 5_000_000, currentValue: 5_000_000 }
    expect(ok(buildSellPayload(bank, { ...zero, numSell: 5_000_000, numReceived: 5_200_000, bankWithdrawPrincipal: 5_000_000 }, { date, note: '' })))
      .toMatchObject({ goal_id: 'goal-2' })

    const gold = { type: 'gold' as const, transactionId: 'g1', goalId: 'goal-3', currentValue: 18_400_000, units: 2 }
    expect(ok(buildSellPayload(gold, { ...zero, numGoldSellQty: 1, goldProceeds: 9_200_000, goldCost: 9_000_000 }, { date, note: '' })))
      .toMatchObject({ goal_id: 'goal-3' })
  })

  it('an unallocated holding still sells with no goal', () => {
    const holding = { type: 'fund' as const, fundId: 'f1', goalId: null, purchasePrice: 18_000, currentValue: 2_000_000, units: 100 }
    expect(ok(buildSellPayload(holding, { ...zero, numSell: 1_000_000, sellNav: 20_000 }, { date, note: '' })))
      .toMatchObject({ goal_id: null })
  })

  it('bank: amount is the received cash, principal is what the user entered', () => {
    const holding = { type: 'bank' as const, transactionId: 't1', purchasePrice: 5_000_000, currentValue: 5_000_000 }
    const preview = { ...zero, numSell: 5_000_000, numReceived: 5_200_000, bankWithdrawPrincipal: 5_000_000 }
    expect(ok(buildSellPayload(holding, preview, { date, note: '' }))).toMatchObject({
      asset_type: 'bank', parent_transaction_id: 't1', amount_vnd: 5_200_000, principal_withdrawn: 5_000_000,
    })
  })

  it('gold: proceeds/cost/units_withdrawn', () => {
    const holding = { type: 'gold' as const, transactionId: 'g1', currentValue: 18_400_000, units: 2 }
    const preview = { ...zero, numGoldSellQty: 1, goldProceeds: 9_200_000, goldCost: 9_000_000 }
    expect(ok(buildSellPayload(holding, preview, { date, note: '' }))).toMatchObject({
      asset_type: 'gold', parent_transaction_id: 'g1', amount_vnd: 9_200_000, units_withdrawn: 1, principal_withdrawn: 9_000_000,
    })
  })

  // Selling the lot must post the holding's own principal, not a figure derived
  // through a rounded per-unit price: 123,456,789 / 10 rounds up to 12,345,679,
  // and ×10 is a đồng more than the holding has — which the server refuses as an
  // overdraw (#587). Preview and payload have to agree on the exact basis.
  it('gold: selling the lot posts exactly the remaining principal', () => {
    const holding = {
      type: 'gold' as const, transactionId: 'g1', currentValue: 130_000_000,
      units: 10, purchasePrice: 123_456_789, navPerUnit: 13_000_000, gainPct: null,
    }
    const preview = computeSellPreview({
      assetType: 'gold', dir: 'sell', holding, sellAmount: '', received: '',
      goldSellQty: '10', goldSellPrice: '13000000',
    })

    expect(preview.goldCost).toBe(123_456_789)
    expect(ok(buildSellPayload(holding, preview, { date, note: '' })))
      .toMatchObject({ principal_withdrawn: 123_456_789, units_withdrawn: 10 })
  })

  it('validation: no holding → holdingRequired; over balance → exceedsBalance; bank no received → amountRequired', () => {
    expect(buildSellPayload(null, zero, { date, note: '' })).toEqual({ ok: false, errorKey: 'holdingRequired' })
    const fund = { type: 'fund' as const, fundId: 'f1', currentValue: 2_000_000, units: 100 }
    expect(buildSellPayload(fund, { ...zero, numSell: 3_000_000, sellOverMax: true }, { date, note: '' })).toEqual({ ok: false, errorKey: 'exceedsBalance' })
    const bank = { type: 'bank' as const, transactionId: 't1', currentValue: 5_000_000 }
    expect(buildSellPayload(bank, { ...zero, numSell: 5_000_000, numReceived: 0 }, { date, note: '' })).toEqual({ ok: false, errorKey: 'amountRequired' })
  })
})

// Depositing into a bank from the Plan page asks "which book?" before "what kind
// of deposit?" (#782): a live book of the goal can be joined, and a top-up carries
// the book's id and nothing the book already owns (goal, bank, maturity).
describe('buildBuyPayload — topping up an existing book', () => {
  it('sends tops_up_deposit_id and leaves the book-level fields to the server', () => {
    const p = ok(buildBuyPayload(form({
      assetType: 'bank', depositType: 'term', topUpBookId: 'book-1', bankAmount: '3.000.000', rate: '5.5',
      goalId: 'g1', bankCode: 'VCB', selectedBankName: 'Vietcombank', maturity: '2027-01-01', topUpLockDays: '30', targetFundId: 'f1',
    }), 'plan-9'))
    expect(p).toMatchObject({ tops_up_deposit_id: 'book-1', asset_type: 'bank', transaction_type: 'investment', amount_vnd: 3_000_000, interest_rate: 5.5, plan_id: 'plan-9' })
    for (const k of ['accumulating', 'expiry_date', 'bank_code', 'top_up_lock_days', 'goal_id', 'target_fund_id']) {
      expect(p).not.toHaveProperty(k)
    }
  })

  it('still requires an amount', () => {
    expect(buildBuyPayload(form({ assetType: 'bank', topUpBookId: 'book-1' }), null)).toEqual({ ok: false, errorKey: 'amountRequired' })
  })

  it('opens a new deposit when no book is chosen', () => {
    const p = ok(buildBuyPayload(form({ assetType: 'bank', depositType: 'accumulating', topUpBookId: '', bankAmount: '1000000' }), null))
    expect(p).not.toHaveProperty('tops_up_deposit_id')
    expect(p).toMatchObject({ accumulating: true })
  })
})

describe('listTopUpBooks', () => {
  const row = (over: Record<string, unknown>) => ({
    transaction_id: 'b1', goal_id: 'g1', asset_type: 'bank', transaction_type: 'investment',
    deposit_group_id: 'b1', successor_deposit_tx_id: null, expiry_date: '2027-06-01', top_up_lock_days: null,
    notes: 'Y Tế', interest_rate: 5, ...over,
  })

  it('lists a live book anchor of the goal as open', () => {
    expect(listTopUpBooks([row({})], 'g1', '2026-11-04')).toEqual([
      { id: 'b1', name: 'Y Tế', rate: 5, expiryDate: '2027-06-01', lockDays: null, status: 'open' },
    ])
  })

  it('keeps a book that refuses the entered date, saying why, instead of hiding it', () => {
    const books = listTopUpBooks([
      row({ transaction_id: 'l', deposit_group_id: 'l', expiry_date: '2026-11-20', top_up_lock_days: 30 }),
      row({ transaction_id: 'm', deposit_group_id: 'm', expiry_date: '2026-11-04' }),
    ], 'g1', '2026-11-04')
    expect(books.map((b) => [b.id, b.status, b.daysRemaining])).toEqual([['l', 'locked', 16], ['m', 'matured', 0]])
  })

  it('drops what is not a book of this goal that could ever take money', () => {
    const rows = [
      row({ transaction_id: 't2', deposit_group_id: 'b1' }),                // tranche
      row({ transaction_id: 't3', deposit_group_id: null }),                // term deposit
      row({ transaction_id: 't4', deposit_group_id: 't4', transaction_type: 'withdrawal' }),
      row({ transaction_id: 't5', deposit_group_id: 't5', goal_id: 'g2' }), // other goal
      row({ transaction_id: 't6', deposit_group_id: 't6', successor_deposit_tx_id: 'x' }), // handed over
      row({ transaction_id: 't7', deposit_group_id: 't7', asset_type: 'fund' }),
    ]
    expect(listTopUpBooks(rows, 'g1', '2026-11-04')).toEqual([])
  })

  it('treats no goal as the unallocated bucket', () => {
    expect(listTopUpBooks([row({ goal_id: null })], '', '2026-11-04')).toHaveLength(1)
    expect(listTopUpBooks([row({ goal_id: 'g1' })], '', '2026-11-04')).toHaveLength(0)
  })
})

// Money must not land in a book the user did not pick: a choice is made for them
// only when there is exactly one place it can go.
describe('defaultBookChoice', () => {
  const b = (id: string, status: 'open' | 'locked' | 'matured') => ({ id, name: id, rate: null, expiryDate: null, lockDays: null, status })
  it('picks the only open book', () => {
    expect(defaultBookChoice([b('a', 'open'), b('x', 'locked')])).toBe('a')
  })
  it('picks a new book when no book can take money', () => {
    expect(defaultBookChoice([])).toBe('new')
    expect(defaultBookChoice([b('x', 'locked'), b('y', 'matured')])).toBe('new')
  })
  it('leaves the choice to the user when several books are open', () => {
    expect(defaultBookChoice([b('a', 'open'), b('c', 'open')])).toBe('')
  })
})

// A bank deposit of the same month, goal and amount counts as a recurring saving
// (lib/finance, lib/planning). The sheet says so before saving instead of the
// line silently flipping to "Saved" afterwards.
describe('matchingRecurring', () => {
  const pending = [{ name: 'PVcomBank', amount: 3_000_000 }, { name: 'VCB', amount: 5_000_000 }]
  it('names the pending recurring the amount would count as', () => {
    expect(matchingRecurring(pending, '3.000.000')).toBe('PVcomBank')
  })
  it('is null when nothing matches or there is no amount', () => {
    expect(matchingRecurring(pending, '3.500.000')).toBeNull()
    expect(matchingRecurring(pending, '')).toBeNull()
    expect(matchingRecurring(undefined, '3.000.000')).toBeNull()
  })
})

// A book's maturity is shown the way the user writes dates (dd/mm/yyyy), read
// straight off the plain date — no Date object, so no timezone can shift the day.
describe('displayIsoDate', () => {
  it('turns a plain ISO date into dd/mm/yyyy', () => {
    expect(displayIsoDate('2027-03-04')).toBe('04/03/2027')
  })
  it('leaves anything that is not a plain date alone', () => {
    expect(displayIsoDate('soon')).toBe('soon')
  })
})

// "Record" on a recurring line opens the same "Deposit into" sheet (#782). Paying
// into the book the recurring is linked to keeps going through the recurring's
// top-up endpoint, which adds the tranche AND files the month's fulfillment in
// one RPC — the double-count guard. Any other target is an ordinary deposit.
describe('recording a recurring saving', () => {
  const rec = { savingId: 's1', name: 'PVcomBank', amount: 3_000_000, ym: '2026-11', planId: 'plan-1', linkedBookId: 'b1' }
  const book = (id: string, status: 'open' | 'locked' | 'matured') => ({ id, name: id, rate: 5, expiryDate: null, lockDays: null, status })

  describe('buildRecordTopUp', () => {
    it('sends the linked book through the recurring top-up endpoint, month and plan included', () => {
      expect(buildRecordTopUp(rec, 'b1', { bankAmount: '3.000.000', rate: '5.5', date: '2026-11-04' })).toEqual({
        ok: true,
        url: '/api/v1/recurring-savings/s1/topup',
        payload: { book_id: 'b1', amount_vnd: 3_000_000, interest_rate: 5.5, investment_date: '2026-11-04', ym: '2026-11', plan_id: 'plan-1' },
      })
    })
    it('needs an amount and the tranche\'s rate — the endpoint refuses a tranche without one', () => {
      expect(buildRecordTopUp(rec, 'b1', { bankAmount: '', rate: '5', date: '2026-11-04' })).toEqual({ ok: false, errorKey: 'amountRequired' })
      expect(buildRecordTopUp(rec, 'b1', { bankAmount: '3000000', rate: '', date: '2026-11-04' })).toEqual({ ok: false, errorKey: 'rateRequired' })
    })
    it('is not for any other target, nor for an unlinked recurring', () => {
      expect(buildRecordTopUp(rec, 'b2', { bankAmount: '3000000', rate: '5', date: '2026-11-04' })).toBeNull()
      expect(buildRecordTopUp(rec, 'new', { bankAmount: '3000000', rate: '5', date: '2026-11-04' })).toBeNull()
      expect(buildRecordTopUp({ ...rec, linkedBookId: null }, 'b1', { bankAmount: '3000000', rate: '5', date: '2026-11-04' })).toBeNull()
    })
  })

  describe('recordDefaultChoice', () => {
    it('starts on the linked book when it can take money, whatever else is open', () => {
      expect(recordDefaultChoice([book('b2', 'open'), book('b1', 'open')], 'b1')).toBe('b1')
    })
    it('chooses nothing when the linked book refuses today — the user decides, its successor is offered', () => {
      expect(recordDefaultChoice([book('b1', 'locked'), book('b2', 'open')], 'b1')).toBe('')
    })
    it('falls back to the usual default when the recurring is unlinked or its book is gone', () => {
      expect(recordDefaultChoice([book('b2', 'open')], null)).toBe('b2')
      expect(recordDefaultChoice([book('b2', 'open')], 'gone')).toBe('b2')
    })
  })

  describe('leavesPlanLine', () => {
    const line = { name: 'VESAF', planned: 3_000_000, contributed: 0, fundId: 'f1', goalId: 'g1' }
    it('keeps a purchase of the line\'s own fund and goal, and lets go of any other', () => {
      expect(leavesPlanLine(line, { fundId: 'f1', goalId: 'g1' })).toBe(false)
      expect(leavesPlanLine(line, { fundId: 'f2', goalId: 'g1' })).toBe(true)
      expect(leavesPlanLine(line, { fundId: 'f1', goalId: 'g2' })).toBe(true)
      expect(leavesPlanLine(line, { fundId: 'f1', goalId: '' })).toBe(true)
    })
    it('lets a line with no goal take the one the purchase is given', () => {
      expect(leavesPlanLine({ ...line, goalId: null }, { fundId: 'f1', goalId: 'g2' })).toBe(false)
    })
  })

  describe('recordFolds', () => {
    it('does not fold a deposit the user counts whole, nor a top-up of a month already started', () => {
      expect(recordFolds(rec, 'new', '4.000.000', true)).toBe(false)
      expect(recordFolds({ ...rec, contributed: 2_000_000 }, 'new', '4.000.000')).toBe(false)
    })

    it('folds the month into a new deposit larger than the planned amount', () => {
      expect(recordFolds(rec, 'new', '103.000.000')).toBe(true)
    })
    it('leaves the planned amount to the month + goal + amount rule', () => {
      expect(recordFolds(rec, 'new', '3.000.000')).toBe(false)
    })
    it('cannot fold into less than the planned amount', () => {
      expect(recordFolds(rec, 'new', '2.000.000')).toBe(false)
    })
    it('folds only into a NEW deposit — the linked book has its own top-up, another book is a tranche', () => {
      expect(recordFolds(rec, 'b1', '103.000.000')).toBe(false)
      expect(recordFolds(rec, 'b2', '103.000.000')).toBe(false)
    })
  })
})

describe('lastRecording / sameTermMaturity (#861)', () => {
  const banks = [{ code: 'VCB', name: 'Vietcombank' }, { code: 'MB', name: 'MB Bank' }]
  const row = (over: Partial<BookCandidateRow>): BookCandidateRow => ({
    transaction_id: 't', goal_id: 'g', asset_type: 'bank', transaction_type: 'investment', deposit_group_id: null,
    successor_deposit_tx_id: null, expiry_date: '2027-01-05', top_up_lock_days: null, notes: null, interest_rate: 5,
    amount_vnd: 2_000_000, bank_code: 'MB', investment_date: '2026-07-05', ...over,
  })

  it('takes the newest deposit of the same amount, and none of another amount', () => {
    const rows = [row({}), row({ bank_code: 'VCB', investment_date: '2026-08-05' }), row({ amount_vnd: 9_000_000, investment_date: '2026-09-05' })]
    expect(lastRecording({ name: 'Quỹ Tết', amount: 2_000_000 }, rows, banks)?.deposit?.date).toBe('2026-08-05')
    expect(lastRecording({ name: 'Quỹ Tết', amount: 5_000_000 }, rows, banks)).toBeNull()
  })

  it('keeps to the bank the recurring is named after, even before the first recording or after an edited amount', () => {
    expect(lastRecording({ name: 'Gửi VCB', amount: 2_000_000 }, [row({})], banks)).toEqual({ bankCode: 'VCB', deposit: null })
    expect(lastRecording({ name: 'Vietcombank', amount: 2_500_000 }, [row({ bank_code: 'VCB' })], banks)?.deposit?.rate).toBe(5)
    // Letters inside a word are not a bank.
    expect(lastRecording({ name: 'Combo', amount: 1 }, [], banks)).toBeNull()
  })

  it('leaves out withdrawals and books', () => {
    expect(lastRecording({ name: 'x', amount: 2_000_000 }, [row({ deposit_group_id: 't' }), row({ transaction_type: 'withdrawal' })], banks)).toBeNull()
  })

  it('repeats the term in months, or in days when it is not a whole number of them', () => {
    expect(sameTermMaturity({ date: '2026-08-31', expiry: '2027-02-28' }, '2026-09-30')).toBe('2027-03-30')
    expect(sameTermMaturity({ date: '2026-07-01', expiry: '2026-07-15' }, '2026-12-25')).toBe('2027-01-08')
  })
})
