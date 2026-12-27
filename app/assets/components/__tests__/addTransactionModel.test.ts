import { describe, it, expect } from 'vitest'
import { fundUnitRule } from '@/lib/fundUnits'
import {
  buildBuyPayload, buildEditPayload, isBankLabel, readPurchase, errorField, listTopUpBooks, defaultBookChoice, matchingRecurring, displayIsoDate, buildRecordTopUp, recordDefaultChoice, recordFolds, leavesPlanLine, lastRecording, sameTermMaturity,
  type TxForm, type BookCandidateRow,
} from '../addTransactionModel'

const emptyForm: TxForm = {
  assetType: 'fund', date: '2026-07-24', goalId: '', note: '',
  fundId: '', amount: '', units: '', nav: '', selectedFundNav: undefined, navConfirmed: false, fee: '', feeIncluded: false,
  bankCode: '', selectedBankName: '', depositType: 'term', bankAmount: '', rate: '', maturity: '',
  goldProvider: '', goldKind: '', goldUnit: 'chi', goldQty: '', goldPrice: '',
}
const form = (over: Partial<TxForm>): TxForm => ({ ...emptyForm, ...over })
const ok = (r: ReturnType<typeof buildBuyPayload>) => { if (!r.ok) throw new Error('expected ok'); return r.payload }

describe('buildBuyPayload', () => {
  it('fund: amount + units=amount÷NAV + plan envelope', () => {
    const p = ok(buildBuyPayload(form({ assetType: 'fund', fundId: 'f1', amount: '1000000', nav: '20000', goalId: 'g1' }), 'plan-9'))
    expect(p).toEqual({
      asset_type: 'fund', transaction_type: 'investment', investment_date: '2026-07-24',
      notes: null, goal_id: 'g1', plan_id: 'plan-9',
      fund_id: 'f1', amount_vnd: 1_000_000, units: 50, unit_price: 20_000, fee_vnd: null, units_estimated: true,
    })
  })

  it('fund: 3tr at NAV 92.450 buys 32,45 units', () => {
    expect(ok(buildBuyPayload(form({ fundId: 'f1', amount: '3000000', nav: '92450' }), null))).toMatchObject({ units: 32.45, amount_vnd: 3_000_000 })
  })

  it('fund: what is off the confirmation is sent as it stands, with the fee counted once', () => {
    const slip = { fundId: 'f1', amount: '3000000', nav: '92450', navConfirmed: true, units: '32.43', fee: '5000' }
    expect(ok(buildBuyPayload(form(slip), null))).toMatchObject({ units: 32.43, amount_vnd: 3_005_000, fee_vnd: 5000, units_estimated: false })
    expect(ok(buildBuyPayload(form({ ...slip, feeIncluded: true }), null))).toMatchObject({ amount_vnd: 3_000_000, fee_vnd: 5000 })
    // Units alone, off the slip, are no estimate either.
    expect(ok(buildBuyPayload(form({ ...slip, navConfirmed: false }), null))).toMatchObject({ units_estimated: false })
  })

  it('fund: a fee that eats the amount, or money that buys no whole unit, is refused', () => {
    expect(buildBuyPayload(form({ fundId: 'f1', amount: '5000', nav: '20000', fee: '5000', feeIncluded: true }), null)).toEqual({ ok: false, errorKey: 'feeTooLarge' })
    expect(buildBuyPayload(form({ fundId: 'f1', amount: '5000', nav: '20000', unitRule: fundUnitRule({ type: 'etf' }) }), null)).toEqual({ ok: false, errorKey: 'unitsRequired' })
    expect(['feeTooLarge', 'unitsRequired', 'goldKindRequired', 'amountRequired'].map(errorField)).toEqual(['fee', 'units', 'goldKind', 'amount'])
  })

  it('readPurchase: units and NAV alone say the amount', () => {
    expect(readPurchase(form({ units: '10', selectedFundNav: 20_000 }))).toMatchObject({ amount: 200_000, amountIsCalculated: true })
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
    expect(ok(buildBuyPayload(form({ assetType: 'gold', goldQty: '1', goldPrice: '9000000', goldProvider: 'PNJ', goldKind: 'ring', targetFundId: 'fund-e1' }), null))).not.toHaveProperty('target_fund_id')
  })

  it('gold: luông normalizes to chỉ (×10 units, ÷10 price)', () => {
    const p = ok(buildBuyPayload(form({ assetType: 'gold', goldUnit: 'luong', goldQty: '1', goldPrice: '92.000.000', goldProvider: 'PNJ', goldKind: 'bar' }), null))
    expect(p).toMatchObject({ asset_type: 'gold', amount_vnd: 92_000_000, units: 10, unit_price: 9_200_000, notes: 'PNJ', gold_kind: 'bar' })
  })

  it('gold: brand and kind are both asked of a purchase, but not of an old one being edited', () => {
    const piece = { assetType: 'gold' as const, goldQty: '1', goldPrice: '9000000' }
    expect(buildBuyPayload(form({ ...piece, goldKind: 'bar' }), null)).toEqual({ ok: false, errorKey: 'goldProviderRequired' })
    expect(buildBuyPayload(form({ ...piece, goldProvider: 'SJC' }), null)).toEqual({ ok: false, errorKey: 'goldKindRequired' })
    expect(ok(buildEditPayload(form({ ...piece, goldProvider: 'SJC' })))).toMatchObject({ gold_kind: null, notes: 'SJC' })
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
      amount_vnd: 1_000_000, units: 40, unit_price: 25_000, fee_vnd: null, units_estimated: true, goal_id: null, notes: null,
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
