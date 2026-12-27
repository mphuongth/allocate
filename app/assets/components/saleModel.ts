// Selling and withdrawing, for both sheets that do it: what the fields hold, the
// figures they add up to, what is still missing, and the request that saves it.
// Free of React and fetch, so every figure on screen can be tested here.

import type { SellItem } from '@/features/dashboard/contracts'
import { estimateReceivedForPrincipal } from '@/lib/bankWithdrawal'
import { exceedsUnits, fundPurchase, fundSale, goldSale, isEarlyWithdrawal } from '@/lib/trade'
import type { GoldKind } from '@/lib/tradeInput'
import type { TxField } from './formFieldError'
import { fundUnitRule, type FundKind } from '@/lib/fundUnits'

export type SaleItem = SellItem
type GoldUnit = 'chi' | 'luong'

/** The fields as typed; '' is not entered. */
export interface SaleState {
  units: string
  /** The value as typed; '' lets the units and the NAV say it. */
  gross: string
  /** '' stands for the price the fund is valued at now. */
  nav: string
  /** The NAV is the one on the confirmation, not the reference one. */
  navConfirmed: boolean
  fee: string
  /** '' is the flat 0.1%. */
  tax: string
  principal: string
  /** What the bank paid above the principal; negative when it took some back. */
  interest: string
  goldUnit: GoldUnit
  goldQty: string
  goldPrice: string
}

/** What stops a save. `live` is wrong already; the rest is only missing yet. */
export interface TxProblem { field: TxField; key: string; live?: boolean; /** In the asset that receives the money. */ dest?: boolean }

export interface SaleView {
  units: number
  gross: number
  fee: number
  tax: number
  net: number
  principal: number | null
  gain: number | null
  /** Units, or for a deposit the principal, still there afterwards. */
  remainingUnits: number
  remainingValue: number | null
  isAll: boolean
  early: boolean
  /** Interest this principal has earned by the app's reckoning. A deposit only. */
  expectedInterest: number
  problem: TxProblem | null
}

const num = (s: string) => Number(s) || 0

export const isBankLike = (item: SaleItem) => item.type === 'bank' || item.type === 'stock'
export const principalOf = (item: SaleItem) => Math.round(item.purchasePrice ?? item.currentValue ?? 0)

/** `payout`: what the maturity step was told the bank paid for the whole deposit. */
export function startSale(item: SaleItem | null, payout?: number | null): SaleState {
  const whole = item && isBankLike(item) && payout != null
  return {
    units: '', gross: '', nav: '', navConfirmed: false, fee: '', tax: '',
    principal: whole ? String(principalOf(item)) : '',
    interest: whole ? String(Math.round(payout) - principalOf(item)) : '',
    goldUnit: 'chi', goldQty: '', goldPrice: item?.type === 'gold' && item.navPerUnit ? String(Math.round(item.navPerUnit)) : '',
  }
}

/** Gold as stored: chỉ, and the price of one. */
const inChi = (qty: string, price: string, unit: GoldUnit) => unit === 'luong'
  ? { units: Math.round(num(qty) * 1e7) / 1e6, price: num(price) / 10 }
  : { units: num(qty), price: num(price) }

function dateProblem(item: SaleItem, date: string, today: string): TxProblem | null {
  if (!date) return { field: 'date', key: 'dateRequired' }
  if (date > today) return { field: 'date', key: 'futureDate', live: true }
  if (item.type !== 'fund' && item.investmentDate && date < item.investmentDate) return { field: 'date', key: 'beforeDeposit', live: true }
  return null
}

export function readSale(item: SaleItem, s: SaleState, date: string, today: string): SaleView {
  const at = dateProblem(item, date, today)
  if (item.type === 'fund') {
    const held = item.units ?? 0
    const nav = s.nav === '' ? item.navPerUnit ?? 0 : num(s.nav)
    const fee = num(s.fee)
    const sale = fundSale({
      heldUnits: held, totalBasis: item.costBasis, units: num(s.units), nav, gross: s.gross === '' ? null : num(s.gross),
      fee, tax: s.tax === '' ? null : num(s.tax), valuationNav: item.navPerUnit,
    })
    const problem: TxProblem | null = !(sale.units > 0) ? { field: 'sellUnits', key: 'unitsRequired' }
      : exceedsUnits(held, sale.units) ? { field: 'sellUnits', key: 'exceedsUnits', live: true }
        : !(nav > 0) ? { field: 'nav', key: 'saleNavRequired' }
          : sale.net <= 0 ? { field: 'fee', key: 'costsExceedValue', live: true } : at
    return { ...sale, fee, remainingUnits: Math.max(0, sale.remainingUnits), early: false, expectedInterest: 0, problem }
  }
  if (item.type === 'gold') {
    const held = item.units ?? 0
    const { units, price } = inChi(s.goldQty, s.goldPrice, s.goldUnit)
    const sale = goldSale({ heldUnits: held, principal: item.purchasePrice, units, price, valuationPrice: item.navPerUnit })
    const problem: TxProblem | null = !(units > 0) ? { field: 'goldQty', key: 'goldQtyRequired' }
      : units > held + 1e-6 ? { field: 'goldQty', key: 'exceedsQty', live: true }
        : !(sale.net > 0) ? { field: 'goldPrice', key: 'goldPriceRequired' } : at
    return { ...sale, gross: sale.net, fee: 0, tax: 0, early: false, expectedInterest: 0, problem }
  }
  const held = principalOf(item)
  const principal = num(s.principal)
  const interest = num(s.interest)
  const remaining = Math.max(0, held - principal)
  const expected = estimateReceivedForPrincipal({ currentPrincipal: held, currentValue: Math.round(item.currentValue), amount: principal }) - Math.min(principal, held)
  const problem: TxProblem | null = !(principal > 0) ? { field: 'sellAmount', key: 'amountRequired' }
    : principal > held ? { field: 'sellAmount', key: 'exceedsPrincipal', live: true }
      : s.interest === '' ? { field: 'interest', key: 'interestRequired' }
        : principal + interest <= 0 ? { field: 'received', key: 'receivedRequired', live: true } : at
  return {
    units: 0, gross: principal + interest, fee: 0, tax: 0, net: principal + interest, principal, gain: s.interest === '' ? null : interest,
    remainingUnits: remaining, remainingValue: remaining, isAll: principal > 0 && remaining === 0,
    early: isEarlyWithdrawal(item.expiryDate, date), expectedInterest: expected, problem,
  }
}

export function buildSale(item: SaleItem, s: SaleState, v: SaleView, ctx: {
  date: string; note: string; goalId: string | null; affectsProgress: boolean; moveInto?: object | null
}): { url: string; body: Record<string, unknown> } {
  if (item.depositGroupId) {
    return {
      url: `/api/v1/investment-transactions/${item.transactionId}/withdraw-book`,
      body: { withdraw_principal: v.principal, total_received: v.net, investment_date: ctx.date, affects_progress: ctx.affectsProgress },
    }
  }
  const body: Record<string, unknown> = {
    transaction_type: 'withdrawal', asset_type: item.type, investment_date: ctx.date, goal_id: ctx.goalId,
    notes: ctx.note.trim() || null, affects_progress: ctx.affectsProgress,
    amount_vnd: v.net, principal_withdrawn: v.principal ?? v.gross,
    ...(ctx.moveInto ? { move_into: ctx.moveInto } : {}),
  }
  if (item.type === 'fund') {
    Object.assign(body, {
      fund_id: item.fundId, units_withdrawn: v.units, unit_price: s.nav === '' ? item.navPerUnit : num(s.nav),
      fee_vnd: v.fee, tax_vnd: v.tax, units_estimated: !s.navConfirmed,
    })
  } else {
    body.parent_transaction_id = item.transactionId
    if (item.type === 'gold') Object.assign(body, { units_withdrawn: v.units, unit_price: Math.round(inChi(s.goldQty, s.goldPrice, s.goldUnit).price) })
  }
  return { url: '/api/v1/investment-transactions', body }
}

// ── The other tracked asset the money goes into ──────────────────────────────

export interface DestState {
  type: '' | 'fund' | 'gold' | 'bank'
  goalId: string
  /** '' puts everything received into it. */
  amount: string
  fundId: string
  nav: string
  units: string
  /** What kind of fund it is, which decides how finely its units are counted. */
  fund: FundKind
  goldProvider: string
  goldKind: GoldKind | ''
  goldUnit: GoldUnit
  goldQty: string
  goldPrice: string
  bankCode: string
  bankName: string
  rate: string
  maturity: string
}
export const EMPTY_DEST: DestState = {
  type: '', goalId: '', amount: '', fundId: '', nav: '', units: '', fund: {}, goldProvider: '', goldKind: '', goldUnit: 'chi', goldQty: '', goldPrice: '',
  bankCode: '', bankName: '', rate: '', maturity: '',
}

export interface DestView {
  problem: TxProblem | null
  payload: Record<string, unknown> | null
  amount: number
  units: number | null
  /** What was received and not put in: it leaves the portfolio. */
  left: number
}

export function readDest(d: DestState, { received, date }: { received: number; date: string }): DestView {
  const gold = inChi(d.goldQty, d.goldPrice, d.goldUnit)
  const amount = d.type === 'gold' ? Math.round(gold.units * gold.price) : d.amount === '' ? received : num(d.amount)
  const nav = num(d.nav)
  const { units } = fundPurchase({ amount, nav: nav || null, units: d.units === '' ? null : num(d.units), fee: 0, feeIncluded: false, rule: fundUnitRule(d.fund) })
  const missing = (field: TxField, key: string, live?: boolean): TxProblem => ({ field, key, dest: true, ...(live ? { live } : {}) })

  const find = (): TxProblem | null => {
    if (d.type === 'fund') {
      if (!d.fundId) return missing('fund', 'fundRequired')
      if (!(amount > 0)) return missing('amount', 'amountRequired')
      if (!(nav > 0)) return missing('nav', 'saleNavRequired')
      if (!units) return missing('units', 'unitsRequired')
    } else if (d.type === 'gold') {
      if (!d.goldProvider) return missing('goldProvider', 'goldProviderRequired')
      if (!d.goldKind) return missing('goldKind', 'goldKindRequired')
      if (!(gold.units > 0)) return missing('goldQty', 'goldQtyRequired')
      if (!(gold.price > 0)) return missing('goldPrice', 'goldPriceRequired')
    } else if (d.type === 'bank') {
      if (!d.bankCode) return missing('bank', 'bankRequired')
      if (!(amount > 0)) return missing('amount', 'amountRequired')
      if (!d.rate) return missing('rate', 'termRateRequired')
      if (!d.maturity) return missing('maturity', 'maturityRequired')
      if (d.maturity <= date) return missing('maturity', 'maturityNotAfterDeposit', true)
    } else return missing('destType', 'destTypeRequired')
    return amount > received ? missing(d.type === 'gold' ? 'goldQty' : 'amount', 'moreThanReceived', true) : null
  }

  const problem = find()
  const base = { asset_type: d.type, goal_id: d.goalId || null, amount_vnd: amount }
  return {
    problem, amount, units, left: Math.max(0, received - amount),
    payload: problem ? null
      : d.type === 'fund' ? { ...base, fund_id: d.fundId, units, unit_price: nav, units_estimated: false }
        : d.type === 'gold' ? { ...base, units: gold.units, unit_price: Math.round(gold.price), notes: d.goldProvider, gold_kind: d.goldKind }
          : { ...base, bank_code: d.bankCode, notes: d.bankName || null, interest_rate: num(d.rate), expiry_date: d.maturity },
  }
}
