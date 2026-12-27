// Pure `form → payload` transforms and the rules around them for
// AddTransactionSheet (#467), free of React state and fetch so the numbers can be
// unit-tested directly. Selling is saleModel's.

import { classifyAccumulatingTopUp } from '@/lib/accumulatingTopUp'
import { addDaysIso, addMonths, daysUntilIso } from '@/lib/dates'
import { fundPurchase, type FundPurchase } from '@/lib/trade'
import type { GoldKind } from '@/lib/tradeInput'
import type { TxField } from './formFieldError'
import type { UnitRule } from '@/lib/fundUnits'

export type AssetType = 'fund' | 'bank' | 'gold'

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
  goldQtyRequired: 'goldQty', goldPriceRequired: 'goldPrice', goldKindRequired: 'goldKind', goldProviderRequired: 'goldProvider',
  unitsRequired: 'units', feeTooLarge: 'fee', saleNavRequired: 'nav',
}

/** The input a builder's refusal is about, so the form can point at it (#880). What is not listed is the amount. */
export const errorField = (errorKey: string): TxField => FIELD_BY_ERROR[errorKey] ?? 'amount'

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
  /** The NAV is the one on the confirmation, not the reference one. */
  navConfirmed: boolean
  fee: string
  feeIncluded: boolean
  /** How finely the fund counts its units. */
  unitRule?: UnitRule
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
  goldKind: GoldKind | ''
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

/** What the fund fields add up to: what was typed, and what it leaves to work out. */
export function readPurchase(form: Pick<TxForm, 'amount' | 'units' | 'nav' | 'selectedFundNav' | 'fee' | 'feeIncluded' | 'unitRule'>): FundPurchase {
  return fundPurchase({
    amount: Number(form.amount) || null, units: Number(form.units) || null, nav: Number(form.nav) || form.selectedFundNav || null,
    fee: Number(form.fee) || 0, feeIncluded: form.feeIncluded, rule: form.unitRule,
  })
}

// The columns of a fund purchase, or why there are none yet. What is stored is all
// that was paid, with the fee in it said apart, so the fee is never counted twice.
function fundColumns(form: TxForm): { errorKey: string } | { columns: Record<string, unknown> } {
  if (!form.fundId) return { errorKey: 'fundRequired' }
  const { amount, units, total } = readPurchase(form)
  if (!amount) return { errorKey: 'amountRequired' }
  const fee = Number(form.fee) || 0
  if (form.feeIncluded && fee >= amount) return { errorKey: 'feeTooLarge' }
  if (units === 0) return { errorKey: 'unitsRequired' }
  return { columns: {
    fund_id: form.fundId, amount_vnd: total, units, unit_price: Number(form.nav) || form.selectedFundNav || null, fee_vnd: fee || null,
    // Units read off a confirmation are not an estimate, whatever the price beside them.
    units_estimated: !form.navConfirmed && form.units === '',
  } }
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
    const fund = fundColumns(form)
    if ('errorKey' in fund) return { ok: false, errorKey: fund.errorKey }
    return { ok: true, payload: { asset_type: 'fund', investment_date: date, ...fund.columns, goal_id: goalId || null, notes: note || null } }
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
    // Gold recorded before its kind was asked for may still be without one.
    goal_id: goalId || null, notes: form.goldProvider || null, gold_kind: form.goldKind || null,
  } }
}

/**
 * The part of an edit that is a purchase's own when a move paid for it. What was
 * paid, and when, is the move's: left out, it cannot disagree with the other half.
 * Units priced at a reference NAV still wait for the order's own, so those stay.
 */
export function outsideMove(payload: Record<string, unknown>, provisional: boolean): Record<string, unknown> {
  const shared = ['amount_vnd', 'investment_date', 'fee_vnd', ...(provisional ? [] : ['units', 'unit_price'])]
  return Object.fromEntries(Object.entries(payload).filter(([key]) => !shared.includes(key)))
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
    const fund = fundColumns(form)
    if ('errorKey' in fund) return { ok: false, errorKey: fund.errorKey }
    return { ok: true, payload: { ...base, ...fund.columns } }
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
  if (!form.goldProvider) return { ok: false, errorKey: 'goldProviderRequired' }
  if (!form.goldKind) return { ok: false, errorKey: 'goldKindRequired' }
  const gold = normalizeGold(form.goldQty, form.goldPrice, form.goldUnit)
  if ('errorKey' in gold) return { ok: false, errorKey: gold.errorKey }
  return { ok: true, payload: {
    ...base, amount_vnd: gold.amountVnd, units: gold.unitsInChi, unit_price: gold.pricePerChi,
    notes: form.goldProvider, gold_kind: form.goldKind,
  } }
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

/** How long a deposit really runs: whole months, else days. Null until both dates make a term. */
export function depositTerm(date: string, expiry: string): { unit: 'months' | 'days'; n: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{4}-\d{2}-\d{2}$/.test(expiry) || expiry <= date) return null
  const days = daysUntilIso(expiry, date)
  const months = Math.round(days / 30.44)
  return months > 0 && addMonths(date, months) === expiry ? { unit: 'months', n: months } : { unit: 'days', n: days }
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
