'use client'

import { useState, useEffect, useMemo, useRef, useId } from 'react'
import { X, TrendingUp, Building2, Coins, ArrowUpRight, ArrowDownRight } from 'lucide-react'
import { iconHit } from './iconHit'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import DialogShell from '@/components/ui/DialogShell'
import PendingButton from '@/components/ui/PendingButton'
import { useKeyboardViewport } from '@/components/ui/useKeyboardViewport'
import { todayIso } from '@/lib/dates'
import { formatIntVN } from '@/lib/numberFormat'
import { fundSaveErrorKey } from '@/features/funds/fundListModel'
import PlanLinePreview from './PlanLinePreview'
import PlanMonthChoice from './PlanMonthChoice'
import { ymOf } from '@/lib/planPeriod'
import { lastRecording, sameTermMaturity, displayIsoDate, computeFundPricing, computeSellPreview, buildBuyPayload, buildEditPayload, isBankLabel, buildSellPayload, listTopUpBooks, defaultBookChoice, matchingRecurring, buildRecordTopUp, recordDefaultChoice, recordFolds, errorField, type PlanLineContext, type RecordContext, type TxForm, type BookCandidateRow, type TopUpBook } from './addTransactionModel'
import { BuyFundFields, BuyBankFields, BuyGoldFields, SellForm, DepositTargetPicker, NEW_FUND_ID } from './addTransactionForms'
import NewFundFields, { EMPTY_NEW_FUND, type NewFund } from './NewFundFields'
import { apiErrorText, isFutureDateError } from '@/lib/apiErrors'
import { FormErrorProvider, type TxField } from './formFieldError'
import SuccessorBookSheet, { type SuccessorTarget } from './SuccessorBookSheet'
import { SHEET_FILL } from '@/components/ui/sheetFill'
import DateInput from '@/components/ui/DateInput'
import { useResetOnOpen } from '@/components/ui/useDialogMount'

export interface Fund { id: string; name: string; nav: number; code: string | null; fund_type?: string; is_dca?: boolean; dca_goal_id?: string | null }
interface Goal { goal_id: string; goal_name: string; completed_at?: string | null }
export interface Bank { code: string; name: string; logo_url?: string | null }

// A sellable position, collected from the dashboard overview. Funds live in
// goals or unallocated; bank/gold live in unallocated.
export interface Holding {
  key: string
  name: string
  source: string
  /**
   * The goal this position sits in (null = unallocated). `source` is its NAME,
   * for display; the sell payload needs the id — a fund's balance is the
   * (goal, fund) bucket, so a sell without it draws down the wrong one (#587).
   */
  goalId: string | null
  type: AssetType
  currentValue: number
  units: number | null
  navPerUnit: number | null
  gainPct: number | null
  interestRate: number | null
  fundId?: string
  transactionId?: string
  purchasePrice?: number
  /** Fund only: the bucket's remaining cost basis, which a sale draws from (#587). */
  costBasis?: number
}

function collectHoldings(d: {
  goals?: { goalId?: string; goalName: string; funds?: FundLike[]; nonFunds?: NonFundLike[] }[]
  unallocated?: { funds?: FundLike[]; nonFunds?: NonFundLike[] }
}, isVI: boolean): Holding[] {
  const unallocated = isVI ? 'Chưa phân bổ' : 'Unallocated'
  const out: Holding[] = []
  // Funds: allocated to goals or unallocated. Each position keeps the goal's id
  // as well as its name — the sell posts the id (#587).
  const fundSources: { f: FundLike; source: string; goalId: string | null }[] = [
    ...(d.goals ?? []).flatMap((g) => (g.funds ?? []).map((f) => ({ f, source: g.goalName, goalId: g.goalId ?? null }))),
    ...((d.unallocated?.funds) ?? []).map((f) => ({ f, source: unallocated, goalId: null })),
  ]
  fundSources.forEach(({ f, source, goalId }, i) => {
    out.push({
      key: `fund-${f.fundId}-${i}`, name: f.fundName, source, goalId, type: 'fund',
      currentValue: f.currentValue, units: f.quantity, navPerUnit: f.currentNAV,
      gainPct: f.profitLossPercentage, interestRate: null,
      fundId: f.fundId, purchasePrice: f.purchasePrice, costBasis: f.costBasis,
    })
  })
  // Bank / gold: also allocated to goals or unallocated.
  const nonFundSources: { it: NonFundLike; source: string; goalId: string | null }[] = [
    ...(d.goals ?? []).flatMap((g) => (g.nonFunds ?? []).map((it) => ({ it, source: g.goalName, goalId: g.goalId ?? null }))),
    ...((d.unallocated?.nonFunds) ?? []).map((it) => ({ it, source: unallocated, goalId: null })),
  ]
  nonFundSources.forEach(({ it, source, goalId }, i) => {
    if (it.type !== 'bank' && it.type !== 'gold') return
    out.push({
      key: `nf-${it.transactionId}-${i}`, name: it.notes || (it.type === 'bank' ? (isVI ? 'Tiền gửi' : 'Bank deposit') : (isVI ? 'Vàng' : 'Gold')), source, goalId,
      type: it.type as AssetType,
      currentValue: it.currentValue, units: it.units,
      navPerUnit: it.units && it.units > 0 ? it.currentValue / it.units : null,
      gainPct: null, interestRate: it.interestRate,
      transactionId: it.transactionId, purchasePrice: it.amount,
    })
  })
  return out
}

interface FundLike { fundId: string; fundName: string; quantity: number; currentNAV: number; currentValue: number; purchasePrice: number; costBasis?: number; profitLossPercentage: number }
interface NonFundLike { transactionId: string; type: string; amount: number; currentValue: number; interestRate: number | null; units: number | null; notes: string | null }

// When set, the sheet opens in edit mode: fields are prefilled from this
// transaction and saving issues a PUT instead of a POST. Editing is limited to
// investments (buy/deposit) — withdrawals are managed via the sell flow.
export interface EditableTransaction {
  transaction_id: string
  asset_type: string | null
  investment_date: string
  amount_vnd: number
  unit_price: number | null
  units: number | null
  interest_rate: number | null
  expiry_date: string | null
  notes: string | null
  fund_id: string | null
  goal_id: string | null
  // Structured bank reference (FK to banks.code). Null on legacy deposits.
  bank_code?: string | null
  // A term deposit's fund for when it is not renewed at maturity (20261001000001).
  target_fund_id?: string | null
  // Set on every row of an accumulating book (anchor and tranches alike). It is
  // what makes the deposit a book — there is no separate "type" column — so the
  // edit form reads the savings type from it.
  deposit_group_id?: string | null
  top_up_lock_days?: number | null
  /** The month it counts for in planning (first day), when it is a contribution. */
  plan_month?: string | null
}

// When set (and `existing` is not), the sheet opens in create mode with these
// fields pre-filled — e.g. logging a contribution toward a goal, or recording a
// recurring bank deposit. Saving still issues a POST (a brand-new transaction).
export interface PrefillTransaction {
  asset_type?: string | null
  fund_id?: string | null
  amount_vnd?: number | null
  goal_id?: string | null
  investment_date?: string | null
  // Associates the new transaction with a monthly plan so it counts toward that
  // month's By-goal contributions (the plan queries transactions by plan_id).
  plan_id?: string | null
}

interface Props {
  open: boolean
  onClose: () => void
  /** A bank deposit says where it went, so the opener's toast can name the book. */
  onSaved?: (summary?: DepositSummary) => void
  /**
   * The row being edited turned out to be gone: this sheet's opener is holding a
   * list that is out of date and needs to reload it. Distinct from `onSaved` —
   * nothing was saved — and from `onClose`, which is the user leaving.
   */
  onStale?: () => void
  desktop?: boolean
  existing?: EditableTransaction | null
  prefill?: PrefillTransaction | null
  /** Opened to add money (the Plan page's "Add more" / "Record"): no Sell/Withdraw. */
  depositOnly?: boolean
  /**
   * The goal's recurring savings not yet recorded this month. A bank deposit of
   * one's amount counts as it (lib/finance, lib/planning) — said before saving.
   */
  pendingRecurring?: Array<{ name: string; amount: number }>
  /**
   * "Record" on a recurring line: the same sheet, told which saving it records.
   * Its linked book is the starting target and is paid through the recurring's
   * top-up endpoint (which files the month); the sheet says whether the line
   * will count before saving.
   */
  record?: RecordContext | null
  /** The plan line this is recorded for: the form shows where it leaves the line. */
  planLine?: PlanLineContext | null
  /** 'YYYY-MM' of the plan the form was opened from. */
  planYm?: string | null
}

export interface DepositSummary { amount: number; bookName: string | null }

const inputStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box',
  padding: '10px 12px', fontSize: 16,
  background: 'var(--c-card-2)', border: '1px solid var(--c-line)',
  borderRadius: 10, color: 'var(--c-ink)', fontFamily: 'inherit',
  outline: 'none',
}

const labelStyle: React.CSSProperties = {
  display: 'block', fontSize: 11, fontWeight: 600,
  letterSpacing: '0.06em', textTransform: 'uppercase',
  color: 'var(--c-muted)', marginBottom: 6,
}

const ASSET_TYPES = [
  { v: 'fund', Icon: TrendingUp, enLabel: 'Fund', viLabel: 'Quỹ đầu tư', color: '#2563eb', bg: 'rgba(37,99,235,0.10)' },
  { v: 'bank', Icon: Building2,  enLabel: 'Bank', viLabel: 'Ngân hàng', color: '#047857', bg: 'rgba(4,120,87,0.10)' },
  { v: 'gold', Icon: Coins,      enLabel: 'Gold', viLabel: 'Vàng',      color: 'var(--c-fund-gold)', bg: 'rgba(180,83,9,0.10)' },
] as const

type AssetType = typeof ASSET_TYPES[number]['v']

// The visible heading is the dialog's accessible name. One id for both
// wrappers: only ever one of them is on screen.
const TITLE_ID = 'add-transaction-title'

export default function AddTransactionSheet({ open, onClose, onSaved, onStale, desktop, existing, prefill, depositOnly, pendingRecurring, record, planLine, planYm: openedYm }: Props) {
  // A deposit larger than planned: only the planned part is this month's saving,
  // unless the user says all of it is.
  const [wholeCounts, setWholeCounts] = useState(false)
  const t = useTranslations('addTx')
  const tFunds = useTranslations('funds')
  const tc = useTranslations('common')
  const isVI = useLocale() === 'vi'

  const [mounted, setMounted] = useState(open)
  const [funds, setFunds] = useState<Fund[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [banks, setBanks] = useState<Bank[]>([])

  // form state
  const [assetType, setAssetType] = useState<AssetType>('fund')
  const [dir, setDir] = useState<'buy' | 'sell'>('buy')
  const [goalId, setGoalId] = useState('')
  // A finished goal is an archive, so it is never a destination — except for the
  // one this very holding is already filed under, which is listed (disabled) so
  // the select states where the money sits instead of silently reading
  // "No goal" (#650).
  const goalOptions = useMemo(() => {
    const active = goals.filter((g) => !g.completed_at)
    const own = goals.find((g) => g.goal_id === goalId && g.completed_at)
    return own ? [own, ...active] : active
  }, [goals, goalId])
  const [date, setDate] = useState(todayIso())
  // The sheet outlives midnight when the page is left open; the day it offers must not.
  useResetOnOpen(open, () => setDate(todayIso()))
  // A contribution counts for the month of its day; the user may say it is still
  // the plan's month it was opened from (or is filed under).
  const [keepsPlanYm, setKeepsPlanYm] = useState(false)
  const planYm = openedYm || ymOf(existing?.plan_month)
  const dateYm = ymOf(date)
  const otherMonth = dir === 'buy' && !!planYm && !!dateYm && dateYm !== planYm
  const countedYm = otherMonth && !keepsPlanYm ? dateYm : planYm
  const [note, setNote] = useState('')
  const [noteTouched, setNoteTouched] = useState(false)

  // fund fields
  const [fundId, setFundId] = useState('')
  const [amount, setAmount] = useState('')
  const [units, setUnits] = useState('')
  // A fund being added along with this purchase, while fundId is NEW_FUND_ID (#843).
  const [newFund, setNewFund] = useState<NewFund>(EMPTY_NEW_FUND)
  const [typingFund, setTypingFund] = useState(false)
  const [nav, setNav] = useState('')  // editable unit price; defaults to the fund's current NAV

  // bank fields
  const [bankCode, setBankCode] = useState('')
  const [depositType, setDepositType] = useState<'term' | 'flex' | 'accumulating'>('term')
  const [bankAmount, setBankAmount] = useState('')
  const [rate, setRate] = useState('')
  const [maturity, setMaturity] = useState('')
  const [topUpLockDays, setTopUpLockDays] = useState('')
  // The user's own pick for "Deposit into": a book's anchor id or 'new' ('' =
  // not picked). Until they pick, the target follows defaultBookChoice.
  const [bookPick, setBookPick] = useState('')
  const [bookRows, setBookRows] = useState<BookCandidateRow[]>([])
  // The goal the loaded rows belong to — the books are ready only for that goal.
  const [booksGoal, setBooksGoal] = useState<string | null>(null)
  const [booksError, setBooksError] = useState(false)
  const [booksReload, setBooksReload] = useState(0)
  const [successor, setSuccessor] = useState<SuccessorTarget | null>(null)
  // Where a term deposit's money goes at maturity when not renewed. Defaults to
  // the fund whose DCA feeds the deposit's goal — the money was parked from
  // that DCA — until the user picks for themselves (or an edit loads a stored
  // choice), after which the default never overrides them.
  const [targetFundId, setTargetFundId] = useState('')
  const [targetTouched, setTargetTouched] = useState(false)

  // gold fields
  const [goldProvider, setGoldProvider] = useState('PNJ')
  const submitting = useRef(false)
  const [goldUnit, setGoldUnit] = useState<'chi' | 'luong'>('chi')
  const [goldQty, setGoldQty] = useState('')
  const [goldPrice, setGoldPrice] = useState('')

  // sell fields — holdings collected lazily from the overview
  const [holdings, setHoldings] = useState<Holding[]>([])
  const [holdingsLoaded, setHoldingsLoaded] = useState(false)
  const [holdingsError, setHoldingsError] = useState(false)
  // Bumped by the retry button to re-run the holdings fetch after a failure.
  const [holdingsReload, setHoldingsReload] = useState(0)
  const [holdingKey, setHoldingKey] = useState('')
  const [sellAmount, setSellAmount] = useState('')        // fund / bank sell amount (₫)
  const [fundSellUnits, setFundSellUnits] = useState('')  // fund sell units (linked to amount)
  const [received, setReceived] = useState('')            // bank cash actually received (₫)
  const [goldSellQty, setGoldSellQty] = useState('')      // gold sell quantity (chỉ)
  const [goldSellPrice, setGoldSellPrice] = useState('')  // gold sale price per chỉ (₫)

  const [saving, setSaving] = useState(false)
  // `field` names the input a refused save is about; without one it is the
  // server's answer to the whole form, shown above the buttons (#880).
  const [error, setErrorState] = useState<{ field: TxField | null; message: string } | null>(null)
  const setError = (message: string, field: TxField | null = null) => setErrorState(message ? { field, message } : null)
  const idPrefix = useId()
  const keyboard = useKeyboardViewport(open && !desktop)

  // A bank deposit has no separate name field: it is shown by its note, or by the
  // selected bank when the note is empty (#943).
  const selectedBankName = banks.find((b) => b.code === bankCode)?.name ?? ''
  // An edited deposit's stored note may be just the bank's name, put there because
  // the user wrote none. It is not their note, and must not outlive a change of
  // bank. Once they type, the field is theirs, bank's name or not.
  const storedBankName = banks.find((b) => b.code === existing?.bank_code)?.name
  const shownNote = !noteTouched && assetType === 'bank' && isBankLabel(note, storedBankName) ? '' : note

  const typed = useRef(false)
  const [asking, setAsking] = useState(false)

  useEffect(() => {
    if (open) {
      setMounted(true)
      typed.current = false
      setAsking(false)
      // Fetch funds + goals in parallel
      Promise.all([
        fetch('/api/funds').then(r => r.json()),
        // Archived goals come along (#650): a holding filed under a finished goal
        // still opens in this sheet, and without its goal in the list the select
        // would show "No goal" over a form that still holds the finished id.
        // goalOptions decides which of them can actually be chosen.
        fetch('/api/v1/savings-goals?status=all').then(r => r.json()),
        fetch('/api/v1/banks').then(r => r.json()).catch(() => []),
      ]).then(([fundsData, goalsData, banksData]) => {
        // Canonical funds-list contract: GET /api/funds → { funds: [...] } (#470).
        const fundList: Fund[] = Array.isArray(fundsData?.funds) ? fundsData.funds : []
        // /api/v1/savings-goals returns { goals: [...] }, not a bare array.
        const goalList: Goal[] = Array.isArray(goalsData)
          ? goalsData
          : (Array.isArray(goalsData?.goals) ? goalsData.goals : [])
        setFunds(fundList)
        setGoals(goalList)
        setBanks(Array.isArray(banksData) ? banksData : [])
        if (fundList.length > 0 && !existing) setFundId((chosen) => chosen || fundList[0].id)
        // An empty library, not one that failed to load.
        if (Array.isArray(fundsData?.funds) && fundList.length === 0 && !existing) setFundId(NEW_FUND_ID)
      }).catch(() => {})
    } else {
      const t = setTimeout(() => {
        setMounted(false)
        resetForm()
      }, 220)
      return () => clearTimeout(t)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // Edit mode: prefill the form from the existing investment. Only fund / bank
  // / gold are editable here (the asset types this sheet supports); the ledger
  // routes other types to its inline form.
  useEffect(() => {
    if (!open || !existing) return
    setNoteTouched(false)
    const at: AssetType = (existing.asset_type === 'bank' || existing.asset_type === 'gold') ? existing.asset_type : 'fund'
    setAssetType(at)
    setDir('buy')
    setGoalId(existing.goal_id || '')
    setDate(existing.investment_date || todayIso())
    // Filed under another month than its day's: that was the user's choice.
    setKeepsPlanYm(!!existing.plan_month && ymOf(existing.plan_month) !== ymOf(existing.investment_date))
    if (at === 'fund') {
      setFundId(existing.fund_id || '')
      setAmount(existing.amount_vnd != null ? String(existing.amount_vnd) : '')
      setUnits(existing.units != null ? String(existing.units) : '')
      setNav(existing.unit_price != null ? String(existing.unit_price) : '')
      setNote(existing.notes || '')
    } else if (at === 'bank') {
      setBankAmount(existing.amount_vnd != null ? String(existing.amount_vnd) : '')
      setRate(existing.interest_rate != null ? String(existing.interest_rate) : '')
      setMaturity(existing.expiry_date || '')
      // A book is a book because it is grouped, whatever its rate — checking the
      // rate first showed every accumulating deposit as "term" on every edit.
      setDepositType(existing.deposit_group_id != null ? 'accumulating' : existing.expiry_date != null ? 'term' : 'flex')
      setTopUpLockDays(existing.top_up_lock_days != null ? String(existing.top_up_lock_days) : '')
      setBankCode(existing.bank_code || '')
      setTargetFundId(existing.target_fund_id || '')
      setTargetTouched(true)
      // A note that only repeats the bank's name shows as empty (shownNote).
      setNote(existing.notes || '')
    } else {
      setGoldProvider(existing.notes || 'PNJ')
      setGoldUnit('chi')
      setGoldQty(existing.units != null ? String(existing.units) : '')
      setGoldPrice(existing.unit_price != null ? String(existing.unit_price) : '')
    }
  }, [open, existing])

  // Create mode with prefilled defaults (e.g. logging a contribution from the
  // Plan page). Unlike `existing`, this stays a POST — it just seeds the form.
  useEffect(() => {
    if (!open || existing || !prefill) return
    const at: AssetType = prefill.asset_type === 'bank' || prefill.asset_type === 'gold' ? prefill.asset_type : 'fund'
    setAssetType(at)
    setDir('buy')
    if (prefill.goal_id != null) setGoalId(prefill.goal_id)
    if (prefill.fund_id) setFundId(prefill.fund_id)
    if (prefill.investment_date) setDate(prefill.investment_date)
    if (prefill.amount_vnd != null) {
      const amt = String(prefill.amount_vnd)
      if (at === 'bank') setBankAmount(amt)
      else if (at === 'fund') setAmount(amt)
    }
  }, [open, existing, prefill])

  useEffect(() => {
    if (!open || existing || targetTouched || assetType !== 'bank' || depositType !== 'term') return
    const dca = goalId ? funds.find((f) => f.is_dca && f.dca_goal_id === goalId) : undefined
    setTargetFundId(dca?.id ?? '')
  }, [open, existing, targetTouched, assetType, depositType, goalId, funds])

  // A bank deposit can go into a book the goal already has (#782). Only the
  // chosen goal's bank rows are fetched — a book's anchor is its oldest row, so a
  // page of the newest rows across every goal would lose it as tranches pile up.
  const asksTarget = open && !existing && dir === 'buy' && assetType === 'bank'
  useEffect(() => {
    if (!asksTarget) return
    let cancelled = false
    setBooksError(false)
    const scope = goalId ? `goal_id=${encodeURIComponent(goalId)}` : 'unassigned=true'
    fetch(`/api/v1/investment-transactions?asset_type=bank&limit=1000&${scope}`)
      .then((r) => { if (!r.ok) throw new Error('load failed'); return r.json() })
      .then((d) => {
        if (cancelled) return
        setBookRows(Array.isArray(d?.transactions) ? d.transactions : [])
        setBooksGoal(goalId)
      })
      .catch(() => { if (!cancelled) setBooksError(true) })
    return () => { cancelled = true }
  }, [asksTarget, goalId, booksReload])
  const booksLoading = asksTarget && !booksError && booksGoal !== goalId

  const books = useMemo(() => listTopUpBooks(bookRows, goalId, date), [bookRows, goalId, date])
  // A pick the goal or date has since ruled out (no longer an open book) gives
  // way to the default, like no pick at all.
  const pickValid = bookPick === 'new' || books.some((b) => b.id === bookPick && b.status === 'open')
  const bookChoice = booksLoading || booksError ? ''
    : pickValid ? bookPick
    : record ? recordDefaultChoice(books, record.linkedBookId)
    : defaultBookChoice(books)
  const chosenBook = books.find((b) => b.id === bookChoice) ?? null

  // A different goal is a different set of books: a pick was for the old one.
  useEffect(() => { setBookPick('') }, [goalId])
  // A tranche's rate defaults to its book's. Picking a book fills it in at once;
  // a book chosen by default lends its rate while the field is still empty —
  // derived here, not set by an effect, so a save in the same instant cannot
  // go out without it.
  function pickTarget(choice: string) {
    setBookPick(choice)
    const b = books.find((x) => x.id === choice)
    if (b?.rate != null) setRate(String(b.rate))
  }

  // Recording a recurring as a new deposit starts from the last one: same bank,
  // rate and term (#861). Only empty fields are filled. It waits for the banks:
  // without them a recurring named after one could be lent another's deposit.
  const last = record && asksTarget && bookChoice === 'new' && banks.length > 0 ? lastRecording({ name: record.name, amount: record.planned ?? record.amount }, bookRows, banks) : null
  const lastKey = last ? `${last.bankCode}:${last.deposit?.date ?? ''}` : ''
  const suggestedMaturity = last?.deposit?.expiry ? sameTermMaturity({ date: last.deposit.date, expiry: last.deposit.expiry }, date) : ''
  useEffect(() => {
    if (!last) return
    setBankCode((v) => v || last.bankCode)
    if (!last.deposit) return
    const { rate: lastRate, expiry } = last.deposit
    if (lastRate != null) setRate((v) => v || String(lastRate))
    if (!expiry) setDepositType('flex')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastKey])
  // The term is what is remembered, so the maturity moves with the deposit date
  // until the user enters their own.
  const autoMaturity = useRef('')
  useEffect(() => {
    if (!suggestedMaturity) return
    setMaturity((v) => (v === '' || v === autoMaturity.current ? suggestedMaturity : v))
    autoMaturity.current = suggestedMaturity
  }, [suggestedMaturity])

  const effectiveRate = chosenBook && rate === '' && chosenBook.rate != null ? String(chosenBook.rate) : rate

  function openSuccessor(b: TopUpBook) {
    setSuccessor({
      bookId: b.id, bookName: b.name, amount: Number(bankAmount.replace(/\./g, '')) || 0, date,
      rate: b.rate, lockDays: b.lockDays, sourceExpiry: b.expiryDate,
      // Recording the month of the recurring linked to this book: the successor
      // takes the month along (files the fulfillment, moves the link).
      ...(record && record.linkedBookId === b.id ? { savingId: record.savingId, ym: countedYm || record.ym, planId: otherMonth && !keepsPlanYm ? null : record.planId } : {}),
    })
  }

  // Lazily load sellable holdings from the overview the first time the user
  // switches to "Sell" — most opens are buys, so we don't pay for it up front.
  useEffect(() => {
    if (!open || dir !== 'sell' || holdingsLoaded) return
    setHoldingsError(false)
    fetch('/api/v1/dashboard/overview')
      .then(r => { if (!r.ok) throw new Error('load failed'); return r.json() })
      .then((d) => { setHoldings(collectHoldings(d ?? {}, isVI)); setHoldingsLoaded(true) })
      // A failed load must show a retry — not the "no holdings" empty state,
      // which would falsely tell a user with holdings they have nothing to sell.
      .catch(() => setHoldingsError(true))
  }, [open, dir, holdingsLoaded, holdingsReload, isVI])

  // Take the user to the field that stopped the save: it can be a screen away.
  useEffect(() => {
    if (!error?.field) return
    const el = document.getElementById(`${idPrefix}-${error.field}`)
    el?.scrollIntoView?.({ block: 'center' })
    el?.focus({ preventScroll: true })
  }, [error, idPrefix])

  // The keyboard has just taken half the form: bring the field being typed in back.
  const keyboardHeight = keyboard?.height
  useEffect(() => {
    if (keyboardHeight != null) document.activeElement?.scrollIntoView?.({ block: 'nearest' })
  }, [keyboardHeight])

  // Lock background scroll while the sheet is open so the page behind it can't move.
  useEffect(() => {
    if (!open) return
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [open])

  function resetForm() {
    setAssetType('fund')
    setDir('buy')
    setGoalId('')
    setDate(todayIso())
    setKeepsPlanYm(false)
    setNote('')
    setNoteTouched(false)
    setFundId('')
    setNewFund(EMPTY_NEW_FUND)
    setTypingFund(false)
    setAmount('')
    setUnits('')
    setNav('')
    setBankCode('')
    setDepositType('term')
    setBankAmount('')
    setRate('')
    setMaturity('')
    setTopUpLockDays('')
    setBookPick('')
    setBookRows([])
    setBooksGoal(null)
    setBooksError(false)
    setSuccessor(null)
    setTargetFundId('')
    setTargetTouched(false)
    setGoldProvider('PNJ')
    setGoldUnit('chi')
    setGoldQty('')
    setGoldPrice('')
    setHoldingKey('')
    setSellAmount('')
    setFundSellUnits('')
    setReceived('')
    setGoldSellQty('')
    setGoldSellPrice('')
    setError('')
  }

  function handleAssetTypeChange(v: AssetType) {
    setAssetType(v)
    setDir('buy')
    setHoldingKey('')
    setSellAmount('')
    setFundSellUnits('')
    setReceived('')
    setGoldSellQty('')
    setGoldSellPrice('')
    setError('')
  }

  function handleDirChange(d: 'buy' | 'sell') {
    setDir(d)
    setHoldingKey('')
    setSellAmount('')
    setFundSellUnits('')
    setReceived('')
    setGoldSellQty('')
    setGoldSellPrice('')
    setError('')
  }

  // Fund buy pricing + all sell-side preview math live in addTransactionModel (#467);
  // destructured back into the same names the summary UI and handleSave read.
  const addingFund = fundId === NEW_FUND_ID
  const selectedFund: Fund | undefined = addingFund && newFund.listedNav != null
    ? { id: NEW_FUND_ID, name: newFund.code, code: newFund.code, nav: newFund.listedNav }
    : funds.find(f => f.id === fundId)
  const { navNum, displayNav, navIsCurrent, autoUnits } = computeFundPricing({ nav, amount, units, currentNav: selectedFund?.nav })

  const sellHoldings = holdings.filter(h => h.type === assetType)
  const selectedHolding = sellHoldings.find(h => h.key === holdingKey) ?? sellHoldings[0] ?? null
  const sell = computeSellPreview({ assetType, dir, holding: selectedHolding, sellAmount, received, goldSellQty, goldSellPrice })
  // The SellForm renders from the full `sell` preview; the sheet only needs these
  // for the submit gate, the buildSellPayload call, and the gold-price prefill.
  const { sellDisabled, numSell, sellOverMax, sellNav, numReceived, bankWithdrawPrincipal, numGoldSellQty, isOverUnits, goldProceeds, goldCost } = sell

  // Prefill the gold sale price with the holding's current price per chỉ.
  useEffect(() => {
    if (dir === 'sell' && assetType === 'gold' && sellNav) {
      setGoldSellPrice(String(Math.round(sellNav)))
    }
  }, [dir, assetType, holdingKey, sellNav])

  async function submitTransaction(url: string, method: 'POST' | 'PUT', payload: Record<string, unknown>, summary?: DepositSummary) {
    // The button only turns off on the next render; two taps in one frame both get
    // here, and the second would record the purchase twice.
    if (submitting.current) return
    submitting.current = true
    setSaving(true)
    try {
      const res = await fetch(url, {
        method, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      // A 404 on an edit is not a failure the user can retry: the row is gone.
      // A pending DCA row's transaction_id is not stable — seed_and_sync_plan_dca
      // deletes it when the month is skipped or the fund's DCA goes off, and
      // re-inserts a *new* row when that reverses — so any page still holding the
      // old id saves onto nothing (#721). Keeping the form open over the server's
      // English "Transaction not found" offered a Save button that could only fail
      // again; hand the screen back and have the opener reload instead.
      if (res.status === 404 && existing) {
        onClose()
        onStale?.()
        toast.error(t('goneReload'))
        return
      }
      if (!res.ok) {
        const d = await res.json()
        const text = apiErrorText(d.error, isVI) ?? tc('error')
        if (isFutureDateError(d.error)) setError(text, 'date')
        else setError(text)
        return
      }
      onClose()
      onSaved?.(summary)
    } catch {
      setError(tc('error'))
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  /** Creates the fund this purchase is the first of. Null when it was refused, with the reason on screen. */
  async function createFund(): Promise<string | null> {
    setSaving(true)
    try {
      const res = await fetch('/api/funds', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // The code stands in when the source gives no name; the Funds page can change it.
          name: newFund.name || newFund.code.trim(), code: newFund.code.trim(), fund_type: newFund.type,
          // The fund's price is today's; what was paid belongs to the purchase.
          nav: newFund.listedNav ?? Number(nav), nav_auto_sync: newFund.listedNav != null,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (res.status === 409) setError(t('newFundExists'), 'fundCode')
        else setError(tFunds(fundSaveErrorKey(res.status, data.code), { code: newFund.code.trim() }))
        return null
      }
      // It exists from here on: should the purchase fail, a second try must use
      // this fund instead of creating it again.
      setFunds((list) => [...list, data])
      setFundId(data.id)
      return data.id
    } catch {
      setError(tc('error'))
      return null
    } finally {
      setSaving(false)
    }
  }

  async function handleSave() {
    setError('')
    const refuse = (errorKey: string) => setError(t(errorKey), errorField(errorKey, { dir, assetType, sellOverMax, numSell }))
    const form: TxForm = {
      assetType, date, goalId, note: shownNote,
      fundId, amount, units, nav, selectedFundNav: selectedFund?.nav,
      bankCode, selectedBankName, depositType, bankAmount, rate: effectiveRate, maturity, topUpLockDays, topUpBookId: asksTarget && chosenBook ? chosenBook.id : '', targetFundId,
      goldProvider, goldUnit, goldQty, goldPrice,
    }

    // Edit an existing investment (PUT).
    if (existing) {
      const r = buildEditPayload(form, existing)
      if (!r.ok) { refuse(r.errorKey); return }
      if (!date) { refuse('dateRequired'); return }
      if (countedYm) r.payload.plan_month = countedYm
      await submitTransaction(`/api/v1/investment-transactions/${existing.transaction_id}`, 'PUT', r.payload)
      return
    }

    // Sell / withdraw from the chosen holding (POST).
    if (dir === 'sell') {
      const r = buildSellPayload(selectedHolding, {
        numSell, sellOverMax, sellNav, numGoldSellQty, isOverUnits, goldProceeds, goldCost, numReceived, bankWithdrawPrincipal,
      }, { date, note })
      if (!r.ok) { refuse(r.errorKey); return }
      if (!date) { refuse('dateRequired'); return }
      await submitTransaction('/api/v1/investment-transactions', 'POST', r.payload)
      return
    }

    // Recording a recurring into its linked book: the recurring's own top-up.
    if (record && asksTarget) {
      const rt = buildRecordTopUp({ ...record, ym: countedYm || record.ym }, bookChoice, { bankAmount, rate: effectiveRate, date })
      if (rt) {
        if (!rt.ok) { refuse(rt.errorKey); return }
        if (!date) { refuse('dateRequired'); return }
        await submitTransaction(rt.url, 'POST', rt.payload, { amount: Number(bankAmount.replace(/\./g, '')), bookName: chosenBook ? (chosenBook.name || null) : null })
        return
      }
    }

    // Recording a recurring into a new deposit that holds more than the month:
    // the month is folded in, and the deposit is not tied to the plan — only the
    // folded part is this month's saving (lib/recurringFold).
    const folds = !!record && asksTarget && recordFolds(record, bookChoice, bankAmount, wholeCounts)

    const createsFund = assetType === 'fund' && addingFund
    if (createsFund) {
      if (!newFund.code.trim()) { setError(t('fundRequired'), 'fundCode'); return }
      if (!newFund.type) { setError(t('newFundTypeRequired'), 'fundType'); return }
    }

    // Buy / create a new investment (POST).
    const r = buildBuyPayload(form, folds ? null : prefill?.plan_id ?? null)
    if (!r.ok) { refuse(r.errorKey); return }
    if (createsFund && !(navNum > 0)) { setError(t('newFundNavRequired'), 'nav'); return }
    if (!date) { refuse('dateRequired'); return }
    if (createsFund) {
      const id = await createFund()
      if (!id) return
      r.payload.fund_id = id
    }
    if (prefill?.plan_id && countedYm) r.payload.plan_month = countedYm
    if (folds && record) r.payload.folds_recurring_saving_id = record.savingId
    // Any other deposit is tied to the saving it is recorded for, so it counts
    // toward the month at whatever amount.
    else if (record?.planId && asksTarget) r.payload.recurring_saving_id = record.savingId
    const summary = assetType === 'bank'
      ? { amount: Number(bankAmount.replace(/\./g, '')), bookName: chosenBook ? (chosenBook.name || null) : null }
      : undefined
    await submitTransaction('/api/v1/investment-transactions', 'POST', r.payload, summary)
  }

  if (desktop ? !open : !mounted) return null

  const dirLabels = {
    fund:  { buy: t('buy'),      sell: t('sell')     },
    bank:  { buy: t('deposit'),  sell: t('withdraw') },
    gold:  { buy: t('buy'),      sell: t('sell')     },
  }

  // The bank form waits for "Deposit into": while the books load, after they
  // failed, or while several are open and none is chosen, there is nothing to ask.
  const bankFormReady = !booksLoading && !booksError && (bookChoice === 'new' || !!chosenBook)
  const targetBlocked = asksTarget && !bankFormReady
  // Recording says whether THIS line will count; adding more says which line a
  // same-amount deposit would count as.
  const recurringMatch = asksTarget && !record ? matchingRecurring(pendingRecurring, bankAmount) : null
  // Larger than planned, into a deposit of its own: how much of it is the month's?
  const recordAsksWhole = !!record && asksTarget && bankFormReady && recordFolds(record, bookChoice, bankAmount)
  const entered = Number((assetType === 'bank' ? bankAmount : amount).replace(/\./g, '')) || 0
  const countedNow = recordAsksWhole && !wholeCounts && record ? record.amount : entered
  // A planned DCA buy that was never recorded: the row exists, the purchase does not.
  const recordingBuy = existing?.asset_type === 'fund' && existing.units == null
  const toppingUp = !!planLine && planLine.contributed > 0
  const title = toppingUp ? t('recordMoreTitle') : recordingBuy || (planLine?.fundId && !existing) ? t('recordBuyTitle') : existing ? t('editTitle') : record ? t('recordTitle') : t('title')

  // Nothing to sell: there is no form to point at, so the button stays off.
  const submitBlocked = targetBlocked || (dir === 'sell' && !selectedHolding)
  const dateId = `${idPrefix}-date`
  const dateError = error?.field === 'date' ? error.message : ''

  const formBody = (
        <FormErrorProvider value={{ idPrefix, field: error?.field ?? null, message: error?.message ?? '' }}>
        {/* Any edit answers the complaint; the next save checks again. */}
        <div style={{ display: 'grid', gap: 16 }} onChange={() => { if (error) setError('') }}>
          {recordingBuy && !toppingUp && (
            <p data-testid="record-buy-hint" style={{ margin: 0, background: 'var(--c-card-2)', borderRadius: 10, padding: '9px 12px', fontSize: 13, lineHeight: 1.5, color: 'var(--c-ink-2)' }}>
              {t('recordBuyHint')}
            </p>
          )}
          {record && (
            <div data-testid="record-context" style={{ background: 'var(--c-card-2)', borderRadius: 10, padding: '9px 12px', fontSize: 13, color: 'var(--c-ink)' }}>
              {t('recordContext', { name: record.name, amount: formatIntVN(String(record.planned ?? record.amount)), month: `${record.ym.slice(5)}/${record.ym.slice(0, 4)}` })}
            </div>
          )}

          {/* Asset type — not asked when recording a recurring: it is a bank
              deposit toward its own goal, so neither may change. */}
          {!record && (
          <div>
            <label style={labelStyle}>{t('assetType')}</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
              {ASSET_TYPES.map(({ v, Icon, enLabel, viLabel, color, bg }) => {
                const active = assetType === v
                return (
                  <button
                    key={v}
                    type="button"
                    onClick={() => handleAssetTypeChange(v)}
                    style={{
                      padding: '9px 4px',
                      background: active ? bg : 'var(--c-card-2)',
                      color: active ? color : 'var(--c-muted)',
                      border: `1.5px solid ${active ? color : 'transparent'}`,
                      borderRadius: 10,
                      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
                      cursor: 'pointer', fontFamily: 'inherit',
                      fontSize: 11, fontWeight: 600, transition: 'all 150ms',
                    }}
                  >
                    <Icon size={16} strokeWidth={active ? 2 : 1.6} />
                    {isVI ? viLabel : enLabel}
                  </button>
                )
              })}
            </div>
          </div>
          )}

          {/* Direction — hidden when editing (investments only) */}
          {!existing && !depositOnly && (
          <div>
            <label style={labelStyle}>{t('direction')}</label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              {(['buy', 'sell'] as const).map((d) => {
                const active = dir === d
                const col = d === 'buy' ? 'var(--c-pos, #16a34a)' : 'var(--c-neg, #dc2626)'
                const label = dirLabels[assetType][d]
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleDirChange(d)}
                    style={{
                      padding: '10px 8px',
                      background: active ? col : 'var(--c-card-2)',
                      color: active ? '#fff' : 'var(--c-ink)',
                      border: `1px solid ${active ? col : 'var(--c-line)'}`,
                      borderRadius: 10,
                      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                      cursor: 'pointer', fontFamily: 'inherit',
                      fontSize: 13, fontWeight: 600, transition: 'all 150ms',
                    }}
                  >
                    {d === 'buy'
                      ? <ArrowUpRight size={14} strokeWidth={2.2} />
                      : <ArrowDownRight size={14} strokeWidth={2.2} />}
                    {label}
                  </button>
                )
              })}
            </div>
          </div>
          )}

          {/* Goal — attribution applies to Buy/Deposit; for Sell the source
              holding determines the goal (mobile design). */}
          {dir === 'buy' && !record && (
            <div>
              <label style={labelStyle}>{t('goal')}</label>
              <select aria-label={t('goal')}
                data-testid="addtx-goal-select"
                value={goalId}
                onChange={(e) => setGoalId(e.target.value)}
                style={{ ...inputStyle }}
              >
                <option value="">{t('noGoal')}</option>
                {goalOptions.map(g => (
                  <option key={g.goal_id} value={g.goal_id} disabled={!!g.completed_at}>{g.goal_name}</option>
                ))}
              </select>
            </div>
          )}

          <div style={{ borderTop: '1px solid var(--c-line)', margin: '0 -2px' }} />

          {/* Fund-specific */}
          {dir === 'buy' && assetType === 'fund' && (
            <BuyFundFields
              funds={funds} selectedFund={selectedFund}
              fundId={fundId} setFundId={setFundId}
              amount={amount} setAmount={setAmount}
              units={units} setUnits={setUnits} setNav={setNav}
              displayNav={displayNav} navIsCurrent={navIsCurrent}
              autoUnits={autoUnits} navNum={navNum} compact={!desktop}
              inputStyle={inputStyle} labelStyle={labelStyle}
              newFundFields={existing ? undefined : (
                <NewFundFields
                  value={newFund}
                  // Another fund has another price.
                  onChange={(f) => { if (f.listedNav !== newFund.listedNav) { setNav(''); setUnits('') } setNewFund(f) }}
                  typing={typingFund} setTyping={setTypingFund}
                  inputStyle={inputStyle} labelStyle={labelStyle}
                />
              )}
            />
          )}

          {/* Bank-specific */}
          {asksTarget && (books.length > 0 || booksLoading || booksError) && (
            <DepositTargetPicker
              books={books} choice={bookChoice} setChoice={pickTarget}
              loading={booksLoading} error={booksError} onRetry={() => setBooksReload((n) => n + 1)}
              onSuccessor={openSuccessor} labelStyle={labelStyle}
            />
          )}

          {dir === 'buy' && assetType === 'bank' && (!asksTarget || bankFormReady) && (
            <BuyBankFields
              banks={banks} bankCode={bankCode} setBankCode={setBankCode}
              depositType={depositType} setDepositType={(v) => { setDepositType(v); setError('') }}
              bankAmount={bankAmount} setBankAmount={setBankAmount}
              rate={effectiveRate} setRate={setRate}
              maturity={maturity} setMaturity={setMaturity} date={date}
              topUpLockDays={topUpLockDays} setTopUpLockDays={setTopUpLockDays}
              funds={funds} targetFundId={targetFundId}
              setTargetFundId={(v) => { setTargetFundId(v); setTargetTouched(true) }}
              joining={asksTarget && !!chosenBook}
              lockType={Boolean(existing?.deposit_group_id)}
              inputStyle={inputStyle} labelStyle={labelStyle}
            />
          )}

          {last?.deposit && (
            <p data-testid="record-prefilled" style={{ margin: 0, fontSize: 12, lineHeight: 1.45, color: 'var(--c-muted)' }}>
              {t('recordPrefilled', { date: displayIsoDate(last.deposit.date) })}
            </p>
          )}

          {recordAsksWhole && record && (
            <div data-testid="record-folds" style={{ background: 'var(--c-pos-tint)', color: 'var(--c-pos)', borderRadius: 10, padding: '9px 12px', fontSize: 12, lineHeight: 1.45, display: 'grid', gap: 8 }}>
              {!wholeCounts && <span>{t('recordFolds', { name: record.name, amount: formatIntVN(String(record.amount)) })}</span>}
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, minHeight: 24, color: 'var(--c-ink)', cursor: 'pointer' }}>
                <input type="checkbox" checked={wholeCounts} onChange={(e) => setWholeCounts(e.target.checked)} style={{ marginTop: 2 }} />
                {t('recordWhole')}
              </label>
            </div>
          )}

          {planLine && dir === 'buy' && (!record || bankFormReady) && (
            <PlanLinePreview countedYm={countedYm} line={planLine} amount={countedNow} fundId={assetType === 'fund' ? fundId : ''} goalId={goalId} isVI={isVI} />
          )}

          {recurringMatch && (
            <div data-testid="recurring-match" style={{ background: 'var(--c-navy-tint)', color: 'var(--c-navy)', borderRadius: 10, padding: '9px 12px', fontSize: 12, lineHeight: 1.45 }}>
              {t('countsAsRecurring', { name: recurringMatch })}
            </div>
          )}

          {/* Gold-specific */}
          {dir === 'buy' && assetType === 'gold' && (
            <BuyGoldFields
              goldProvider={goldProvider} setGoldProvider={setGoldProvider}
              goldUnit={goldUnit} setGoldUnit={setGoldUnit}
              goldQty={goldQty} setGoldQty={setGoldQty}
              goldPrice={goldPrice} setGoldPrice={setGoldPrice}
              inputStyle={inputStyle} labelStyle={labelStyle}
            />
          )}


          {/* Sell / withdraw — pick a holding, then confirm the amount */}
          {dir === 'sell' && (
            <SellForm
              sell={sell} assetType={assetType} isVI={isVI}
              holdingsLoading={!holdingsLoaded} holdingsError={holdingsError} setHoldingsError={setHoldingsError} setHoldingsReload={setHoldingsReload}
              sellHoldings={sellHoldings} selectedHolding={selectedHolding} setHoldingKey={setHoldingKey}
              sellAmount={sellAmount} setSellAmount={(v) => { setSellAmount(v); setError('') }}
              fundSellUnits={fundSellUnits} setFundSellUnits={setFundSellUnits}
              received={received} setReceived={setReceived}
              goldSellQty={goldSellQty} setGoldSellQty={(v) => { setGoldSellQty(v); setError('') }}
              goldSellPrice={goldSellPrice} setGoldSellPrice={setGoldSellPrice}
              inputStyle={inputStyle} labelStyle={labelStyle}
            />
          )}


          {/* Common: date + note */}
          <div>
            <label htmlFor={dateId} style={labelStyle}>{t('date')}</label>
            <DateInput
              id={dateId}
              {...(dateError ? { 'aria-invalid': true, 'aria-describedby': `${dateId}-error` } : null)}
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              style={inputStyle}
            />
            {dateError && <div id={`${dateId}-error`} role="alert" data-testid="field-error-date" style={{ fontSize: 12, color: 'var(--c-neg)', marginTop: 5 }}>{dateError}</div>}
          </div>

          {otherMonth && (
            <PlanMonthChoice dateYm={dateYm} planYm={planYm} keepsPlanYm={keepsPlanYm} onChange={setKeepsPlanYm} labelStyle={labelStyle} />
          )}

          <div>
            <label style={labelStyle}>{t('note')}</label>
            <textarea aria-label={t('note')}
              rows={2}
              value={shownNote}
              onChange={(e) => { setNoteTouched(true); setNote(e.target.value) }}
              placeholder={t('notePlaceholder')}
              style={{ ...inputStyle, resize: 'none' }}
            />
          </div>

          <SuccessorBookSheet
            target={successor} isVi={isVI}
            onClose={() => setSuccessor(null)}
            onDone={() => { setSuccessor(null); onClose(); onSaved?.() }}
          />
        </div>
        </FormErrorProvider>
  )

  // Outside the scrolling body, so Save is in reach however long the form is (#908).
  // A tap beside the sheet, Escape or ✕ is easy to do by accident; with something
  // typed it asks first. "Cancel" says what it does and needs no second question.
  const leave = () => {
    if (typed.current && !asking) setAsking(true)
    else onClose()
  }

  const footer = asking ? (
    <div role="alertdialog" aria-labelledby={`${TITLE_ID}-discard`} data-testid="addtx-discard" style={{
      flexShrink: 0, display: 'grid', gap: 10, borderTop: '1px solid var(--c-line)',
      padding: desktop ? '12px 20px 16px' : '12px 16px calc(12px + env(safe-area-inset-bottom, 0px))',
    }}>
      <p id={`${TITLE_ID}-discard`} style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{t('discardTitle')}</p>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={onClose} className="cn-btn" style={{ flex: 1, justifyContent: 'center', minHeight: 44, color: 'var(--c-neg)' }}>{t('discard')}</button>
        <button type="button" autoFocus onClick={() => setAsking(false)} className="cn-btn primary" style={{ flex: 2, justifyContent: 'center', minHeight: 44 }}>{t('keepEditing')}</button>
      </div>
    </div>
  ) : (
    <div data-testid="addtx-footer" style={{
      flexShrink: 0, display: 'grid', gap: 8, borderTop: '1px solid var(--c-line)',
      padding: desktop ? '12px 20px 16px' : '12px 16px calc(12px + env(safe-area-inset-bottom, 0px))',
    }}>
      {error && !error.field && <p role="alert" data-testid="form-error" style={{ margin: 0, fontSize: 13, color: 'var(--c-neg)' }}>{error.message}</p>}

      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          onClick={onClose}
          style={{
            flex: 1, padding: '12px 16px', borderRadius: 10,
            background: 'var(--c-card-2)', border: '1px solid var(--c-line)',
            color: 'var(--c-ink)', fontSize: 14, fontWeight: 600,
            cursor: 'pointer', fontFamily: 'inherit',
          }}
        >
          {tc('cancel')}
        </button>
        <PendingButton
          pending={saving}
          pendingLabel={tc('saving')}
          onClick={handleSave}
          data-testid="addtx-submit"
          disabled={submitBlocked}
          style={{
            flex: 2, padding: '12px 16px', borderRadius: 10,
            background: dir === 'sell' ? 'var(--c-neg-fill)' : 'var(--c-btn-primary)', border: 'none',
            color: '#fff', fontSize: 14, fontWeight: 600,
            cursor: (saving || submitBlocked) ? 'not-allowed' : 'pointer',
            fontFamily: 'inherit', opacity: (submitBlocked || sellDisabled) ? 0.7 : 1,
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
          }}
        >
          {dir === 'sell'
            ? (assetType === 'bank' ? t('confirmWithdrawal') : t('confirmSale'))
            : recordingBuy ? t('recordBuyConfirm')
            : existing ? t('saveChanges')
            : asksTarget && bookChoice === '' && !booksLoading && !booksError ? t('chooseBook')
            : asksTarget && chosenBook ? t('depositIntoBook', { name: chosenBook.name || t('topUpBookUnnamed') })
            : tc('save')}
        </PendingButton>
      </div>
    </div>
  )

  if (desktop) {
    return (
      <DialogShell
        onClose={leave}
        labelledBy={TITLE_ID}
        overlayStyle={{
          zIndex: 200, padding: 24,
          animation: 'fade-in 150ms ease', backdropFilter: 'blur(2px)',
        }}
        panelStyle={{
          width: '100%', maxWidth: 520, maxHeight: 'calc(100vh - 48px)',
          background: 'var(--c-card)', borderRadius: 16,
          boxShadow: '0 24px 48px rgba(15,23,42,0.18), 0 8px 16px rgba(15,23,42,0.08)',
          display: 'flex', flexDirection: 'column',
          animation: 'modal-in 200ms cubic-bezier(0.2,0.8,0.2,1)', overflow: 'hidden',
        }}
      >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 20px 14px', borderBottom: '1px solid var(--c-line)', flexShrink: 0 }}>
            <h3 id={TITLE_ID} style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>{title}</h3>
            <button onClick={leave} style={{ ...iconHit, border: 'none', background: 'transparent', borderRadius: 8, cursor: 'pointer', color: 'var(--c-muted)' }} aria-label={isVI ? 'Đóng' : 'Close'}><X size={18} /></button>
          </div>
          <div style={{ flex: 1, padding: '18px 20px', overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain' }} onInput={() => { typed.current = true }}>
            {formBody}
          </div>
          {footer}
      </DialogShell>
    )
  }

  return (
    <DialogShell
      onClose={leave}
      labelledBy={TITLE_ID}
      overlayStyle={{
        background: 'rgba(15, 23, 42, 0.45)',
        zIndex: 100,
        alignItems: 'flex-end',
        animation: open ? 'fade-in 180ms ease' : 'fade-out 180ms ease forwards',
        pointerEvents: open ? 'auto' : 'none',
        ...(keyboard ? { inset: `${keyboard.top}px 0 auto 0`, height: keyboard.height } : null),
      }}
      panelStyle={{
          width: '100%', maxWidth: 480, maxHeight: keyboard ? '100%' : '90dvh',
          background: 'var(--c-card)',
          borderTopLeftRadius: 20, borderTopRightRadius: 20,
          display: 'flex', flexDirection: 'column', overflow: 'hidden',
          animation: open ? 'slide-up 220ms cubic-bezier(0.2, 0.8, 0.2, 1)' : 'slide-down 180ms ease forwards',
          boxShadow: `${SHEET_FILL}, 0 -8px 24px rgba(0,0,0,0.12)`,
        }}
      >
        {/* Drag handle */}
        <div style={{ width: 36, height: 4, background: 'var(--c-line-strong)', borderRadius: 999, margin: '6px auto 14px', flexShrink: 0 }} />

        {/* Header — pinned, sits outside the scrollable body so the title stays put */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px 20px', flexShrink: 0 }}>
          <h3 id={TITLE_ID} style={{ margin: 0, fontSize: 17, fontWeight: 600, color: 'var(--c-ink)' }}>
            {title}
          </h3>
          <button
            onClick={leave}
            style={{ ...iconHit, border: 'none', background: 'transparent', borderRadius: 8, cursor: 'pointer', color: 'var(--c-muted)' }}
            aria-label={isVI ? 'Đóng' : 'Close'}
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable form body */}
        <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain', touchAction: 'pan-y', padding: '0 16px 20px' }} onInput={() => { typed.current = true }}>
          {formBody}
        </div>
        {footer}
    </DialogShell>
  )
}
