// Pure preview math for AddTransactionSheet (#467). These derivations feed the
// sheet's summary UI and the confirm-button gate; they were computed inline in the
// component. Keeping them here — free of React state and fetch — lets the numbers
// (NAV prefill, sell tax/gain, bank principal split, gold profit) be unit-tested
// directly. The DB-write payload builders inside handleSave are a separate concern
// and stay in the component for now.

import { classifyAccumulatingTopUp } from '@/lib/accumulatingTopUp'
import { previewBankWithdrawal, estimateReceivedForPrincipal } from '@/lib/bankWithdrawal'
import { addDaysIso, addMonths, daysUntilIso } from '@/lib/dates'
import { goldCostBasis, goldUnitCost } from '@/lib/goldWithdrawal'
import { fundSaleFigures, fundSaleTax } from '@/lib/fundWithdrawal'
import type { TxField } from './formFieldError'

export type AssetType = 'fund' | 'bank' | 'gold'

// The sell-side holding fields the preview reads — a structural subset of the
// sheet's `Holding`, so `selectedHolding` satisfies it without a cast.
export interface PreviewHolding {
  type: AssetType
  currentValue: number
  navPerUnit: number | null
  gainPct: number | null
  purchasePrice?: number | null
  units?: number | null
  /** Fund only: the bucket's remaining cost basis, which the gain is measured from. */
  costBasis?: number | null
}

export interface FundPricing {
  navNum: number
  displayNav: string
  navIsCurrent: boolean
  autoUnits: string
}

// Fund buy pricing: NAV is editable (the real purchase price) and falls back to the
// fund's current NAV; units derive from amount ÷ NAV (two-way linked, so an explicit
// units entry is left untouched). `currentNav` is the selected fund's NAV, or
// null/undefined when no fund is selected.
export function computeFundPricing(input: {
  nav: string
  amount: string
  units: string
  currentNav?: number | null
}): FundPricing {
  const { nav, amount, units, currentNav } = input
  const hasFund = currentNav != null
  const navNum = Number(nav) || currentNav || 0
  const displayNav = nav !== '' ? nav : (hasFund ? String(currentNav) : '')
  const navIsCurrent = hasFund && (nav === '' || Number(nav) === currentNav)
  const autoUnits = navNum > 0 && amount && !units
    ? (Number(amount.replace(/\./g, '')) / navNum).toFixed(2)
    : units
  return { navNum, displayNav, navIsCurrent, autoUnits }
}

export interface SellPreview {
  sellMax: number
  numSell: number
  sellOverMax: boolean
  sellRemaining: number
  sellNav: number | null
  sellGainLoss: number | null
  sellTax: number | null
  numReceived: number
  /** Share of the remaining PRINCIPAL this withdrawal takes — display only. */
  bankPctOfPrincipal: number
  /** Principal leaving the book: exactly what the user entered (#578). */
  bankWithdrawPrincipal: number
  bankGain: number | null
  goldMaxUnits: number
  numGoldSellQty: number
  numGoldSellPrice: number
  goldBuyUnit: number | null
  goldProceeds: number
  goldCost: number | null
  goldProfit: number | null
  goldRemUnits: number | null
  isOverUnits: boolean
  sellDisabled: boolean
}

// Every sell-side derivation for the selected holding: the amount cap + tax + gain
// for a fund, the principal-vs-received split for a bank withdrawal, the
// quantity/cost/profit for a gold sell, and the combined confirm-disabled gate.
export function computeSellPreview(input: {
  assetType: AssetType
  dir: 'buy' | 'sell'
  holding: PreviewHolding | null
  sellAmount: string
  received: string
  goldSellQty: string
  goldSellPrice: string
}): SellPreview {
  const { assetType, dir, holding: h, sellAmount, received, goldSellQty, goldSellPrice } = input

  // A bank withdrawal is bounded by the PRINCIPAL still in the book, not by its
  // current value: the amount entered is the principal being taken out, and the
  // interest is whatever the bank pays on top (#578). Anything sold at market is
  // still bounded by its value.
  const bankPrincipal = h?.purchasePrice ?? h?.currentValue ?? 0
  // Whole đồng, like the field it caps: "All" fills the rounded value, which must
  // not then count as over the max.
  const sellMax = assetType === 'bank' ? bankPrincipal : Math.round(h?.currentValue ?? 0)
  const numSell = Number(sellAmount) || 0
  const sellOverMax = numSell > sellMax && sellMax > 0
  const sellRemaining = Math.max(0, sellMax - numSell)
  const sellNav = h?.navPerUnit ?? null
  const numReceived = Number(received) || 0
  // Cash received less the basis sold, as SellWithdrawSheet shows it; the average
  // percentage only stands in when the basis is unknown.
  const fundGain = h?.costBasis != null
    ? fundSaleFigures({ gross: numSell, navPerUnit: sellNav, heldUnits: h.units, totalBasis: h.costBasis, received: numReceived }).gain
    : h?.gainPct != null ? numSell * h.gainPct / (100 + h.gainPct) : null
  const sellGainLoss = numSell && assetType === 'fund' ? fundGain : null
  const sellTax = assetType === 'fund' && numSell > 0 ? fundSaleTax(numSell) : null

  // Bank withdrawal: received cash is editable (early withdrawal can cut
  // interest), and the gain is simply what the bank paid above the principal.
  const bankView = previewBankWithdrawal({ currentPrincipal: bankPrincipal, amount: numSell, received: numReceived })
  const bankWithdrawPrincipal = bankView.principal
  const bankPctOfPrincipal = bankPrincipal > 0 ? Math.min(1, numSell / bankPrincipal) : 0
  const bankGain = assetType === 'bank' && numReceived > 0 && numSell > 0 ? bankView.interest : null

  // Gold sells are quantity-based: chỉ to sell × the sale price per chỉ.
  const goldMaxUnits = h?.units ?? 0
  const numGoldSellQty = Number(goldSellQty) || 0
  const numGoldSellPrice = Number(goldSellPrice) || 0
  // Per-unit price for display; the basis divides once and states a full sell
  // exactly, so "sell all" can't post a đồng more than the holding has (#587).
  const goldBuyUnit = goldUnitCost(h?.purchasePrice, h?.units)
  const goldProceeds = Math.round(numGoldSellQty * numGoldSellPrice)
  const goldCost = goldCostBasis({ currentPrincipal: h?.purchasePrice, units: h?.units, sellUnits: numGoldSellQty })
  const goldProfit = goldProceeds > 0 && goldCost != null ? goldProceeds - goldCost : null
  const goldRemUnits = h?.units != null ? h.units - numGoldSellQty : null
  const isOverUnits = numGoldSellQty > goldMaxUnits && goldMaxUnits > 0

  const sellDisabled = dir === 'sell' && (
    !h ||
    (assetType === 'gold'
      ? (numGoldSellQty <= 0 || isOverUnits)
      : assetType === 'bank'
        ? (numSell <= 0 || sellOverMax || numReceived <= 0)
        : (numSell <= 0 || sellOverMax))
  )

  return {
    sellMax, numSell, sellOverMax, sellRemaining, sellNav, sellGainLoss, sellTax,
    numReceived, bankPctOfPrincipal, bankWithdrawPrincipal, bankGain,
    goldMaxUnits, numGoldSellQty, numGoldSellPrice, goldBuyUnit, goldProceeds, goldCost,
    goldProfit, goldRemUnits, isOverUnits, sellDisabled,
  }
}

/**
 * Prefill for the bank "amount you'll receive" field, given the principal being
 * withdrawn. The amount field is principal, so the accrued interest has to be
 * added back or an unedited field would record a withdrawal that earned nothing.
 */
export function bankReceivedPrefill(holding: PreviewHolding | null, amount: number): number {
  return estimateReceivedForPrincipal({
    currentPrincipal: holding?.purchasePrice ?? holding?.currentValue ?? 0,
    currentValue: holding?.currentValue ?? 0,
    amount,
  })
}

// ── DB-write payload builders ────────────────────────────────────────────────
// Pure `form → { payload } | { errorKey }` transforms for the three write paths
// (#467). They own all the money math that persists — gold luông→chỉ normalization,
// `units = amount ÷ NAV`, the fund sell's proportional `principal_withdrawn` split —
// while the component keeps the fetch/`setError(t(errorKey))`. `errorKey` values are
// the sheet's existing i18n keys.

export type BuildResult =
  | { ok: true; payload: Record<string, unknown> }
  | { ok: false; errorKey: string }

const FIELD_BY_ERROR: Record<string, TxField> = {
  fundRequired: 'fund', bankRequired: 'bank', termRateRequired: 'rate', rateRequired: 'rate',
  maturityRequired: 'maturity', maturityNotAfterDeposit: 'maturity',
  goldQtyRequired: 'goldQty', goldPriceRequired: 'goldPrice', holdingRequired: 'holding', dateRequired: 'date',
}

/** The input a builder's refusal is about, so the form can point at it (#880). */
export function errorField(errorKey: string, at: { dir: 'buy' | 'sell'; assetType: AssetType; sellOverMax: boolean; numSell: number }): TxField {
  const known = FIELD_BY_ERROR[errorKey]
  if (known) return known
  // What is left is an amount: missing, or more than there is.
  if (at.dir === 'buy') return 'amount'
  if (at.assetType === 'gold') return 'goldQty'
  return at.assetType === 'bank' && at.numSell > 0 && !at.sellOverMax ? 'received' : 'sellAmount'
}

// Every form field the buy/edit builders read. The sheet keeps fund `amount` and
// bank `bankAmount` as separate inputs, mirrored here.
export interface TxForm {
  assetType: AssetType
  date: string
  goalId: string
  note: string
  fundId: string
  amount: string
  units: string
  nav: string
  selectedFundNav?: number | null
  bankCode: string
  selectedBankName: string
  depositType: 'term' | 'flex' | 'accumulating'
  bankAmount: string
  rate: string
  maturity: string
  topUpLockDays?: string
  /** Bank only: join this existing book (its anchor id) instead of opening a deposit. */
  topUpBookId?: string
  /** Term deposit only: the fund its money moves to when it is not renewed. */
  targetFundId?: string
  goldProvider: string
  goldUnit: 'chi' | 'luong'
  goldQty: string
  goldPrice: string
}

/** What the edited row held before: a gap saved long ago does not block its next edit. */
export interface StoredTerm {
  bank_code?: string | null
  interest_rate: number | null
  expiry_date: string | null
  deposit_group_id?: string | null
  notes?: string | null
}

/**
 * Whether a stored note is only the name of the bank the deposit is stored under,
 * written there because the user left the note empty. Another bank's name is a
 * note the user typed.
 */
export function isBankLabel(note: string, storedBankName: string | undefined): boolean {
  const n = note.trim().toLowerCase()
  return n !== '' && n === storedBankName?.toLowerCase()
}

// A deposit is shown by its notes: what the user wrote, else the bank's name (#943).
const depositNotes = (form: TxForm) => form.note.trim() || form.selectedBankName || null

// Editing any tranche of a book writes its notes to every tranche: they are the
// book's name. A note left as it was, at the same bank, is therefore not sent.
function leavesBookName(form: TxForm, stored?: StoredTerm): boolean {
  if (!stored?.deposit_group_id || form.bankCode !== (stored.bank_code ?? '')) return false
  return form.note.trim() === (stored.notes ?? '').trim()
}

// Why a deposit cannot be saved yet (#815). A term deposit names its bank, rate
// and maturity: without them it has no name and earns nothing. Whatever has a
// maturity matures after the day it was opened; ISO dates compare as strings.
function depositGap(form: TxForm, stored?: StoredTerm): string | null {
  if (form.depositType === 'flex') return null
  if (form.depositType === 'term') {
    // A maturity is what makes a deposit a term one; a flexible one may have a rate too (#870).
    const wasTerm = stored?.interest_rate != null && Boolean(stored.expiry_date)
    if (!form.bankCode && !(wasTerm && !stored?.bank_code)) return 'bankRequired'
    if (!form.rate) return 'termRateRequired'
    if (!form.maturity) return 'maturityRequired'
  }
  return form.maturity && form.maturity <= form.date ? 'maturityNotAfterDeposit' : null
}

// The first gap in the order the form shows the fields: the bank comes before the amount.
function firstBankGap(amount: number, gap: string | null): string | null {
  return !amount && gap !== 'bankRequired' ? 'amountRequired' : gap
}

// A flexible deposit has no maturity: one typed before switching to it is out of
// sight, so it is not sent.
const maturityOf = (form: TxForm) => (form.depositType === 'flex' ? null : form.maturity || null)

// Only a single term deposit has a target fund (20261001000001): a book's
// tranches are settled by the book flows, a flex deposit never matures. An old
// "term" deposit saved without a maturity is not one either — the server would
// refuse the target, and with it an edit that is otherwise fine.
function targetFund(form: TxForm): string | null {
  const isTerm = form.depositType === 'term' && Boolean(form.rate) && Boolean(form.maturity)
  return isTerm ? form.targetFundId || null : null
}

// Fund units: an explicit entry wins; otherwise derive amount ÷ NAV when NAV known.
function fundUnits(units: string, amount: number, navV: number | null): number | null {
  return units ? Number(units) : (navV ? amount / navV : null)
}

// Gold qty/price are in the selected unit; normalize to chỉ for storage (gold is
// valued per chỉ). Says which one when the qty or the price is missing/zero.
/** The gold form's two raw fields: a decimal quantity and a whole-đồng price per unit. */
export interface GoldEntry { qty: string; price: string }

/** Moves a decimal point without going through a float, so 0.3 × 10 is "3". */
function shiftPoint(value: string, places: 1 | -1): string {
  if (!value || !Number.isFinite(Number(value))) return value
  const [int, frac = ''] = value.split('.')
  const digits = places === 1
    ? `${int}${frac[0] ?? '0'}.${frac.slice(1)}`
    : `${int.slice(0, -1) || '0'}.${int.slice(-1) || '0'}${frac}`
  const [a, b = ''] = digits.split('.')
  const tail = b.replace(/0+$/, '')
  return (a.replace(/^0+(?=\d)/, '') || '0') + (tail ? `.${tail}` : '')
}

/**
 * The same gold in the other unit: 1 lượng = 10 chỉ, so the quantity goes one way
 * and the price per unit the other, and the total stays. Only the price used to
 * move, which multiplied the total by ten.
 */
export function convertGold(entry: GoldEntry, to: 'chi' | 'luong'): GoldEntry {
  const price = Number(entry.price.replace(/\D/g, ''))
  return to === 'luong'
    ? { qty: shiftPoint(entry.qty, -1), price: price ? String(price * 10) : entry.price }
    : { qty: shiftPoint(entry.qty, 1), price: price ? String(Math.round(price / 10)) : entry.price }
}

function normalizeGold(goldQty: string, goldPrice: string, goldUnit: 'chi' | 'luong'):
  { amountVnd: number; unitsInChi: number; pricePerChi: number } | { errorKey: string } {
  const qty = Number(goldQty)
  const price = Number(goldPrice.replace(/\./g, ''))
  if (!qty) return { errorKey: 'goldQtyRequired' }
  if (!price) return { errorKey: 'goldPriceRequired' }
  const unitsInChi = goldUnit === 'luong' ? qty * 10 : qty
  const pricePerChi = goldUnit === 'luong' ? Math.round(price / 10) : price
  return { amountVnd: Math.round(qty * price), unitsInChi, pricePerChi }
}

// Edit an existing investment (PUT). No transaction_type / plan_id; bank & gold
// carry an explicit fund_id: null.
export function buildEditPayload(form: TxForm, stored?: StoredTerm): BuildResult {
  const { assetType, date, goalId, note } = form
  if (assetType === 'fund') {
    const amt = Number(form.amount.replace(/\./g, ''))
    if (!form.fundId) return { ok: false, errorKey: 'fundRequired' }
    if (!amt) return { ok: false, errorKey: 'amountRequired' }
    const navV = Number(form.nav) || form.selectedFundNav || null
    return { ok: true, payload: {
      asset_type: 'fund', fund_id: form.fundId, investment_date: date,
      amount_vnd: amt, units: fundUnits(form.units, amt, navV), unit_price: navV,
      goal_id: goalId || null, notes: note || null,
    } }
  }
  if (assetType === 'bank') {
    const amt = Number(form.bankAmount.replace(/\./g, ''))
    const gap = firstBankGap(amt, depositGap(form, stored))
    if (gap) return { ok: false, errorKey: gap }
    return { ok: true, payload: {
      asset_type: 'bank', fund_id: null, investment_date: date, amount_vnd: amt,
      interest_rate: form.rate ? Number(form.rate) : null, expiry_date: maturityOf(form),
      goal_id: goalId || null, ...(leavesBookName(form, stored) ? {} : { notes: depositNotes(form) }),
      bank_code: form.bankCode || null,
      // A book is edited through update_deposit_book, which has no target fund,
      // so the field is left out rather than sent as a no-op.
      ...(form.depositType === 'accumulating' ? {} : { target_fund_id: targetFund(form) }),
      // "Tích luỹ" on a term deposit makes it a book: the route self-groups it.
      // On a row that already is one, the route reads this as nothing to do.
      ...(form.depositType === 'accumulating' ? { accumulating: true } : {}),
      ...(form.depositType === 'accumulating' && form.topUpLockDays != null && form.topUpLockDays !== '' ? { top_up_lock_days: Number(form.topUpLockDays) } : {}),
    } }
  }
  const gold = normalizeGold(form.goldQty, form.goldPrice, form.goldUnit)
  if ('errorKey' in gold) return { ok: false, errorKey: gold.errorKey }
  return { ok: true, payload: {
    asset_type: 'gold', fund_id: null, investment_date: date,
    amount_vnd: gold.amountVnd, units: gold.unitsInChi, unit_price: gold.pricePerChi,
    goal_id: goalId || null, notes: form.goldProvider || null,
  } }
}

// Buy / create a new investment (POST). Adds the transaction_type + plan_id envelope
// (logging from the Plan page ties it to the month's plan).
export function buildBuyPayload(form: TxForm, planId: string | null): BuildResult {
  const { assetType, date, goalId, note } = form
  const base = {
    asset_type: assetType, transaction_type: 'investment', investment_date: date,
    notes: note || null, goal_id: goalId || null, plan_id: planId,
  }
  if (assetType === 'fund') {
    const amt = Number(form.amount.replace(/\./g, ''))
    if (!form.fundId) return { ok: false, errorKey: 'fundRequired' }
    if (!amt) return { ok: false, errorKey: 'amountRequired' }
    const navV = Number(form.nav) || form.selectedFundNav || null
    return { ok: true, payload: {
      ...base, fund_id: form.fundId, amount_vnd: amt,
      units: fundUnits(form.units, amt, navV), unit_price: navV,
    } }
  }
  if (assetType === 'bank') {
    const amt = Number(form.bankAmount.replace(/\./g, ''))
    // Joining a book: its goal, bank and maturity are the book's, copied down by
    // the route — sending ours would only say them twice.
    if (form.topUpBookId) {
      if (!amt) return { ok: false, errorKey: 'amountRequired' }
      const { goal_id: _goal, ...joining } = base
      return { ok: true, payload: {
        ...joining, amount_vnd: amt, notes: form.note || null,
        interest_rate: form.rate ? Number(form.rate) : null,
        tops_up_deposit_id: form.topUpBookId,
      } }
    }
    const gap = firstBankGap(amt, depositGap(form))
    if (gap) return { ok: false, errorKey: gap }
    return { ok: true, payload: {
      ...base, amount_vnd: amt, notes: depositNotes(form),
      bank_code: form.bankCode || null, interest_rate: form.rate ? Number(form.rate) : null,
      expiry_date: maturityOf(form),
      ...(form.depositType === 'term' ? { target_fund_id: targetFund(form) } : {}),
      // An accumulating book: the route self-groups this anchor row for later top-ups.
      ...(form.depositType === 'accumulating' ? { accumulating: true } : {}),
      ...(form.depositType === 'accumulating' && form.topUpLockDays != null && form.topUpLockDays !== '' ? { top_up_lock_days: Number(form.topUpLockDays) } : {}),
    } }
  }
  const gold = normalizeGold(form.goldQty, form.goldPrice, form.goldUnit)
  if ('errorKey' in gold) return { ok: false, errorKey: gold.errorKey }
  return { ok: true, payload: {
    ...base, amount_vnd: gold.amountVnd, units: gold.unitsInChi, unit_price: gold.pricePerChi,
    notes: form.goldProvider || null,
  } }
}

// The subset of a holding the sell builder needs (superset-compatible with the
// sheet's Holding).
export interface SellHolding {
  type: AssetType
  transactionId?: string
  fundId?: string
  /**
   * The goal the holding sits in, null when unallocated. A fund's balance is the
   * (goal, fund) bucket the dashboard aggregates — and the one the server measures
   * a sell against (#587) — so a sell that dropped this drew down the wrong
   * bucket: the goal's holding stayed put and the sell is now refused outright.
   */
  goalId?: string | null
  purchasePrice?: number | null
  /**
   * Fund only: the bucket's remaining cost basis (Σ amount_vnd, net of prior
   * sells) as the dashboard reports it. A sale takes it out directly instead of
   * reconstructing it from the averaged purchasePrice (#587, lib/fundWithdrawal).
   */
  costBasis?: number | null
  currentValue: number
  units?: number | null
}

// Sell / withdraw from a holding (POST). Reuses the already-computed SellPreview so
// the derived figures (proceeds, cost basis, principal portions) aren't re-derived.
export function buildSellPayload(
  holding: SellHolding | null,
  preview: Pick<SellPreview,
    'numSell' | 'sellOverMax' | 'sellNav' | 'numGoldSellQty' | 'isOverUnits' |
    'goldProceeds' | 'goldCost' | 'numReceived' | 'bankWithdrawPrincipal'>,
  opts: { date: string; note: string },
): BuildResult {
  const { date, note } = opts
  if (!holding) return { ok: false, errorKey: 'holdingRequired' }

  if (holding.type === 'gold' && holding.transactionId) {
    if (preview.numGoldSellQty <= 0) return { ok: false, errorKey: 'goldQtyRequired' }
    if (preview.isOverUnits) return { ok: false, errorKey: 'exceedsBalance' }
    if (preview.goldProceeds <= 0) return { ok: false, errorKey: 'goldPriceRequired' }
    return { ok: true, payload: {
      transaction_type: 'withdrawal', asset_type: 'gold',
      parent_transaction_id: holding.transactionId,
      investment_date: date, amount_vnd: preview.goldProceeds,
      units_withdrawn: parseFloat(preview.numGoldSellQty.toFixed(4)),
      principal_withdrawn: preview.goldCost ?? preview.goldProceeds,
      goal_id: holding.goalId ?? null, notes: note || null,
    } }
  }
  if (holding.type === 'fund' && holding.fundId) {
    if (!preview.numSell) return { ok: false, errorKey: 'amountRequired' }
    if (preview.sellOverMax) return { ok: false, errorKey: 'exceedsBalance' }
    // Quantity from the gross, basis from the quantity, cash from what the user
    // says arrived — three figures, not one (lib/fundWithdrawal).
    const sale = fundSaleFigures({
      gross: preview.numSell, navPerUnit: preview.sellNav,
      heldUnits: holding.units, totalBasis: holding.costBasis,
      received: preview.numReceived,
    })
    return { ok: true, payload: {
      transaction_type: 'withdrawal', asset_type: 'fund', fund_id: holding.fundId,
      investment_date: date, amount_vnd: sale.proceeds,
      units_withdrawn: sale.units,
      principal_withdrawn: sale.principal,
      goal_id: holding.goalId ?? null, notes: note || null,
    } }
  }
  if (holding.transactionId) {
    if (!preview.numSell) return { ok: false, errorKey: 'amountRequired' }
    if (preview.sellOverMax) return { ok: false, errorKey: 'exceedsBalance' }
    // Bank: received cash is what the user gets; the principal withdrawn is the
    // amount they entered, so the gain/loss is recorded accurately (#578).
    const isBankSell = holding.type === 'bank'
    if (isBankSell && preview.numReceived <= 0) return { ok: false, errorKey: 'amountRequired' }
    return { ok: true, payload: {
      transaction_type: 'withdrawal', asset_type: holding.type,
      parent_transaction_id: holding.transactionId, investment_date: date,
      amount_vnd: isBankSell ? Math.round(preview.numReceived) : Math.round(preview.numSell),
      principal_withdrawn: isBankSell ? preview.bankWithdrawPrincipal : Math.round(preview.numSell),
      goal_id: holding.goalId ?? null, notes: note || null,
    } }
  }
  return { ok: false, errorKey: 'holdingRequired' }
}

/** The subset of a bank transaction row that decides whether it is a book to top up. */
export interface BookCandidateRow {
  transaction_id: string
  goal_id: string | null
  asset_type: string
  transaction_type: string
  deposit_group_id: string | null
  successor_deposit_tx_id: string | null
  expiry_date: string | null
  top_up_lock_days: number | null
  notes: string | null
  interest_rate: number | null
  amount_vnd?: number
  bank_code?: string | null
  investment_date?: string
}

type TopUpBookStatus = 'open' | 'locked' | 'matured'

export interface TopUpBook {
  id: string
  name: string
  rate: number | null
  expiryDate: string | null
  lockDays: number | null
  status: TopUpBookStatus
  /** Locked / matured only: days left to maturity on the entered date. */
  daysRemaining?: number
}

// The live books of `goalId` ('' = unallocated) a deposit entered on `date` could
// go into: the ANCHOR of each accumulating book that has not handed over. One the
// bank refuses on that date (matured, or inside its lock window — the rules the
// POST route enforces) is kept and marked, not dropped: a book that vanishes
// without a word reads as a bug, and its way out is a successor book.
export function listTopUpBooks(rows: BookCandidateRow[], goalId: string, date: string): TopUpBook[] {
  return rows
    .filter((r) =>
      r.asset_type === 'bank' && r.transaction_type === 'investment' &&
      r.deposit_group_id != null && r.deposit_group_id === r.transaction_id &&
      !r.successor_deposit_tx_id &&
      (r.goal_id ?? '') === goalId)
    .map((r) => {
      const book = { id: r.transaction_id, name: r.notes ?? '', rate: r.interest_rate, expiryDate: r.expiry_date, lockDays: r.top_up_lock_days }
      const e = classifyAccumulatingTopUp({ topUpDate: date, expiryDate: r.expiry_date, lockDays: r.top_up_lock_days })
      if (e.status === 'allowed') return { ...book, status: 'open' as const }
      return { ...book, status: e.status === 'matured' ? 'matured' as const : 'locked' as const, daysRemaining: e.daysRemaining }
    })
}

// What "Deposit into" starts on. Money must not land in a book the user did not
// pick, so a choice is made for them only when there is one place it can go: the
// only open book, or a new one when no book is open. Otherwise '' — choose.
export function defaultBookChoice(books: TopUpBook[]): string {
  const open = books.filter((b) => b.status === 'open')
  if (open.length === 1) return open[0].id
  return open.length === 0 ? 'new' : ''
}

// A bank deposit of the plan month, goal and amount of a recurring saving counts
// as that saving (lib/finance realizedRecurringContributions, lib/planning
// buildByGoal). The name of the one this amount would count as, so the sheet can
// say it before saving rather than the line silently turning "Saved" after.
export function matchingRecurring(pending: Array<{ name: string; amount: number }> | undefined, amount: string): string | null {
  const amt = Number(amount.replace(/\./g, ''))
  if (!pending || !(amt > 0)) return null
  return pending.find((r) => r.amount === amt)?.name ?? null
}

// A plain ISO date (YYYY-MM-DD) as the user writes it, dd/mm/yyyy — read off the
// string, never through Date, so no timezone can move it a day.
export function displayIsoDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso
}

/** "Record" on a recurring line: which saving, for which plan month, linked where. */
export interface RecordContext {
  savingId: string
  name: string
  /** To record now: the planned amount, or what is left of it. */
  amount: number
  /** Planned for the month and already in; absent = nothing in yet, `amount` planned. */
  planned?: number
  contributed?: number
  ym: string
  planId: string | null
  linkedBookId: string | null
}

/** What the last recording of a recurring lends the next one. */
export interface LastRecording {
  bankCode: string
  /** Null when only the bank is known: the recurring is named after it. */
  deposit: { date: string; rate: number | null; expiry: string | null } | null
}

/**
 * The deposit this recurring was last recorded as, out of the goal's bank rows.
 * Recording leaves no link to the recurring, so it is found the way the month is
 * settled: same goal, same amount. A recurring named after a bank ("VCB") only
 * takes that bank's deposits, so that a second recurring of the same goal and
 * amount cannot lend it another bank — and once its amount is edited, that
 * bank's newest deposit still answers. Books are left out: their terms belong to
 * the anchor, and a top-up already takes them from there.
 */
export function lastRecording(
  rec: Pick<RecordContext, 'name' | 'amount'>, rows: BookCandidateRow[], banks: { code: string; name: string }[],
): LastRecording | null {
  const name = ` ${rec.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
  const named = banks.find((b) => [b.code, b.name].some((w) => name.includes(` ${w.toLowerCase()} `)))
  const deposits = rows
    .filter((r) => r.asset_type === 'bank' && r.transaction_type === 'investment' && !r.deposit_group_id
      && !!r.bank_code && !!r.investment_date && (!named || r.bank_code === named.code))
    .sort((a, b) => b.investment_date!.localeCompare(a.investment_date!))
  const last = deposits.find((r) => Number(r.amount_vnd) === rec.amount) ?? (named ? deposits[0] : undefined)
  if (last) {
    return { bankCode: last.bank_code!, deposit: { date: last.investment_date!, rate: last.interest_rate, expiry: last.expiry_date } }
  }
  return named ? { bankCode: named.code, deposit: null } : null
}

/** The maturity date of a deposit made on `date` for the same term as an earlier one. */
export function sameTermMaturity(last: { date: string; expiry: string }, date: string): string {
  const days = daysUntilIso(last.expiry, last.date)
  // A bank's term is in months; only an odd one falls back to a count of days.
  const months = Math.round(days / 30.44)
  return months > 0 && addMonths(last.date, months) === last.expiry ? addMonths(date, months) : addDaysIso(date, days)
}

// Paying the month into the book the recurring is linked to goes through the
// recurring's own top-up endpoint, which adds the tranche AND files the month's
// fulfillment in one RPC — so the month counts once, at whatever amount. Null
// for any other target: that is an ordinary deposit (buildBuyPayload).
export function buildRecordTopUp(
  rec: RecordContext,
  chosen: string,
  form: { bankAmount: string; rate: string; date: string },
): { ok: true; url: string; payload: Record<string, unknown> } | { ok: false; errorKey: string } | null {
  if (!rec.linkedBookId || chosen !== rec.linkedBookId) return null
  const amt = Number(form.bankAmount.replace(/\./g, ''))
  if (!amt) return { ok: false, errorKey: 'amountRequired' }
  // The endpoint refuses a tranche without its own rate (a book values each on it).
  if (form.rate === '') return { ok: false, errorKey: 'rateRequired' }
  return {
    ok: true,
    url: `/api/v1/recurring-savings/${rec.savingId}/topup`,
    payload: { book_id: rec.linkedBookId, amount_vnd: amt, interest_rate: Number(form.rate), investment_date: form.date, ym: rec.ym, plan_id: rec.planId },
  }
}

// Where "Record" starts: the linked book when it takes money today. When it does
// not, nothing — another open book would quietly move the month out of the book
// the plan names; the user sees why, and the successor that carries the month.
export function recordDefaultChoice(books: TopUpBook[], linkedBookId: string | null): string {
  const linked = linkedBookId ? books.find((b) => b.id === linkedBookId) : undefined
  if (linked) return linked.status === 'open' ? linked.id : ''
  return defaultBookChoice(books)
}

// Whether saving this folds the month into a NEW deposit that holds it on top of
// other money (a deposit split out of a settled one, plus this month's saving):
// only the planned part is this month's, unless the user says the whole deposit
// is (`wholeCounts`). The route writes the month's fulfillment with the deposit
// (lib/recurringFold). A month with money in it already takes a plain top-up.
export function recordFolds(rec: RecordContext, chosen: string, amount: string, wholeCounts = false): boolean {
  if (chosen !== 'new' || wholeCounts || rec.contributed) return false
  return Number(amount.replace(/\./g, '')) > rec.amount
}

/** The plan line a purchase or deposit is recorded for. */
export interface PlanLineContext {
  name: string
  /** The plan's month, 'YYYY-MM'. */
  ym?: string
  planned: number
  /** Already in this month, before this one. */
  contributed: number
  /** A fund line: another fund or goal chosen in the form is not this line's. */
  fundId?: string | null
  goalId?: string | null
}

// A purchase turned to another fund, or away from the goal the line feeds, is a
// contribution to that one: the line it was opened from still waits for its own.
// A line with no goal yet takes whichever goal the purchase is given.
export function leavesPlanLine(line: PlanLineContext, chosen: { fundId: string; goalId: string }): boolean {
  if (line.fundId && chosen.fundId !== line.fundId) return true
  return !!line.goalId && chosen.goalId !== line.goalId
}
