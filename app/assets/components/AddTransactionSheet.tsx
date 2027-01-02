'use client'

import { useState, useEffect, useMemo, useRef, useId } from 'react'
import Link from 'next/link'
import { X, TrendingUp, Building2, Coins, ArrowUpRight, ArrowDownRight } from 'lucide-react'
import { iconHit } from './iconHit'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import DialogShell from '@/components/ui/DialogShell'
import { useKeyboardViewport } from '@/components/ui/useKeyboardViewport'
import { todayIso } from '@/lib/dates'
import { useBonusFunding } from './BonusFunding'
import { refusedCode } from './bonusForm'
import { formatIntVN } from '@/lib/numberFormat'
import { fundSaveErrorKey } from '@/features/funds/fundListModel'
import PlanLinePreview from './PlanLinePreview'
import { NO_ANSWER, OpeningBalanceChoice, openingBalanceProblem, useOpeningBalance } from './OpeningBalance'
import { NO_RECORDED_ANSWER, RecordedBalanceEdit, RecordedBalanceNote, recordedAnswerProblem, useRecordedBalance, type RecordedAnswer } from './RecordedBalance'
import { partAt } from '@/lib/openingBalances'
import PlanMonthChoice from './PlanMonthChoice'
import { ymOf } from '@/lib/planPeriod'
import { lastRecording, sameTermMaturity, displayIsoDate, readPurchase, buildBuyPayload, buildEditPayload, outsideMove, isBankLabel, listTopUpBooks, defaultBookChoice, matchingRecurring, buildRecordTopUp, recordDefaultChoice, recordFolds, errorField, leavesPlanLine, type PlanLineContext, type RecordContext, type TxForm, type BookCandidateRow, type TopUpBook } from './addTransactionModel'
import { BuyFundFields, BuyBankFields, DepositTargetPicker, NEW_FUND_ID, buySummary } from './addTransactionForms'
import LoadError from './LoadError'
import EditSaleSheet from './EditSaleSheet'
import AssetPicker, { type AssetOption } from './AssetPicker'
import { collectHoldings, fundTitle, holdingOption, type Holding } from './holdings'
import { MoneyDestination, SaleFields, saleMessage, saleSummary, useSale } from './SaleForm'
import { DateAndNote, GoldAmountFields, GoldKindFields, Locked, Segmented, TradeFooter, inputStyle, labelStyle } from './tradeUi'
import { isBankLike, type TxProblem } from './saleModel'
import { savedToast } from './savedToast'
import { fmt, fmtNav } from '@/lib/formatters'
import { fundUnitRule } from '@/lib/fundUnits'
import { GOLD_KINDS, type GoldKind } from '@/lib/tradeInput'
import NewFundFields, { EMPTY_NEW_FUND, type NewFund } from './NewFundFields'
import { apiErrorText, isFutureDateError } from '@/lib/apiErrors'
import { FormErrorProvider, type TxField } from './formFieldError'
import SuccessorBookSheet, { type SuccessorTarget } from './SuccessorBookSheet'
import { SHEET_FILL } from '@/components/ui/sheetFill'
import { useResetOnOpen } from '@/components/ui/useDialogMount'

export interface Fund { id: string; name: string; nav: number; nav_updated_at?: string | null; code: string | null; fund_type?: string; is_dca?: boolean; dca_goal_id?: string | null }
interface Goal { goal_id: string; goal_name: string; completed_at?: string | null }
export interface Bank { code: string; name: string; logo_url?: string | null }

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
  /** The units were worked out from a reference NAV and still await the matched one. */
  units_estimated?: boolean | null
  /** The part of amount_vnd that was the purchase fee. */
  fee_vnd?: number | null
  gold_kind?: string | null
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
  /** Paid for with bonus money: the form says so, and records both in one save. */
  fromBonus?: boolean
  /** The opener says itself that it was saved. */
  ownToast?: boolean
  /** 'YYYY-MM' of the plan the form was opened from. */
  planYm?: string | null
}

export interface DepositSummary { amount: number; bookName: string | null }

const ASSET_TYPES = [
  { v: 'fund', Icon: TrendingUp, enLabel: 'Fund', viLabel: 'Quỹ đầu tư', color: 'var(--c-accent-fund)', bg: 'color-mix(in srgb, var(--c-accent-fund) 9%, var(--c-card))' },
  { v: 'bank', Icon: Building2,  enLabel: 'Bank', viLabel: 'Ngân hàng', color: 'var(--c-accent-bank)', bg: 'color-mix(in srgb, var(--c-accent-bank) 9%, var(--c-card))' },
  { v: 'gold', Icon: Coins,      enLabel: 'Gold', viLabel: 'Vàng',      color: 'var(--c-fund-gold)', bg: 'var(--c-fund-gold-bg)' },
] as const

type AssetType = typeof ASSET_TYPES[number]['v']

interface Request { url: string; method: 'POST' | 'PUT'; payload: Record<string, unknown>; summary?: DepositSummary }

// The visible heading is the dialog's accessible name. One id for both
// wrappers: only ever one of them is on screen.
const TITLE_ID = 'add-transaction-title'

export default function AddTransactionSheet({ open, onClose: closeSheet, onSaved, onStale, desktop, existing, prefill, depositOnly, pendingRecurring, record, planLine, planYm: openedYm, ownToast, fromBonus }: Props) {
  // A deposit larger than planned: only the planned part is this month's saving,
  // unless the user says all of it is.
  const [wholeCounts, setWholeCounts] = useState(false)
  const t = useTranslations('addTx')
  const tFunds = useTranslations('funds')
  const tc = useTranslations('common')
  const ts = useTranslations('saleEdit')
  const tb = useTranslations('openingBalance')
  const tBonus = useTranslations('bonuses')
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
  // The month may already count money of this saving that was never recorded.
  const [balanceReload, setBalanceReload] = useState(0)
  const savingId = open && record ? record.savingId : null
  const recordedYm = countedYm || record?.ym || ''
  const datesBalance = useOpeningBalance(savingId, recordedYm !== record?.ym ? recordedYm : '', balanceReload)
  // The plan's own month is asked about too when the day files the money elsewhere:
  // the day offered is today's, and a past month's money would count twice.
  const plansBalance = useOpeningBalance(savingId, record?.ym ?? '', balanceReload)
  const opening = datesBalance ?? plansBalance
  const openingYm = ymOf(opening?.month)
  // The answer is about one month's balance; another month asks again. Money already
  // there belongs to the month it is in, so filing it elsewhere takes that answer back.
  const [openingAnswer, setOpeningAnswer] = useState<{ id: string } & typeof NO_ANSWER | null>(null)
  const answer = opening && openingAnswer?.id === opening.id && !(openingAnswer.same && openingYm !== recordedYm) ? openingAnswer : NO_ANSWER
  // Corrected later, such a deposit still shares its money with that month.
  const recorded = useRecordedBalance(open && existing?.asset_type === 'bank' ? existing.transaction_id : null, balanceReload)
  // Said about one amount; another asks again.
  const [recordedAnswer, setRecordedAnswer] = useState<{ amount: string } & RecordedAnswer | null>(null)
  // The page asked for from this form, held until the user agrees to lose what is typed.
  const [leaveTo, setLeaveTo] = useState<string | null>(null)
  useResetOnOpen(open, () => { setOpeningAnswer(null); setRecordedAnswer(null); setLeaveTo(null) })
  const [note, setNote] = useState('')
  const [noteTouched, setNoteTouched] = useState(false)

  // fund fields
  const [fundId, setFundId] = useState('')
  const [amount, setAmount] = useState('')
  const [units, setUnits] = useState('')
  // A fund being added along with this purchase, while fundId is NEW_FUND_ID (#843).
  const [newFund, setNewFund] = useState<NewFund>(EMPTY_NEW_FUND)
  const [typingFund, setTypingFund] = useState(false)
  const [nav, setNav] = useState('')  // '' stands for the fund's current NAV
  const [navConfirmed, setNavConfirmed] = useState(false)
  const [fee, setFee] = useState('')
  const [feeIncluded, setFeeIncluded] = useState(false)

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
  const [goldProvider, setGoldProvider] = useState('')
  const [goldKind, setGoldKind] = useState<GoldKind | ''>('')
  const submitting = useRef(false)
  const [goldUnit, setGoldUnit] = useState<'chi' | 'luong'>('chi')
  const [goldQty, setGoldQty] = useState('')
  const [goldPrice, setGoldPrice] = useState('')

  // What is held, for the pickers: to sell from, or to buy more of. Collected
  // lazily from the overview.
  const [holdings, setHoldings] = useState<Holding[]>([])
  const [holdingsLoaded, setHoldingsLoaded] = useState(false)
  const [holdingsError, setHoldingsError] = useState(false)
  // Bumped by the retry button to re-run the holdings fetch after a failure.
  const [holdingsReload, setHoldingsReload] = useState(0)
  // The goal chosen before a fund already held brought its own along.
  const goalBeforePick = useRef<string | null>(null)
  const [changingFund, setChangingFund] = useState(false)
  const [holdingKey, setHoldingKey] = useState('')
  const selectedHolding = holdings.find((h) => h.key === holdingKey) ?? null
  const sale = useSale(selectedHolding, date)
  // Selling everything is asked once more, with what it leads to.
  const [confirmingAll, setConfirmingAll] = useState(false)

  const recordedSaid = recordedAnswer?.amount === bankAmount ? recordedAnswer : NO_RECORDED_ANSWER
  const recordedNext = { amount: Number(bankAmount.replace(/\./g, '')) || 0, rate: rate ? Number(rate) : null, date, expiry: depositType === 'flex' ? null : maturity || null }

  const [saving, setSaving] = useState(false)
  // `field` names the input a refused save is about; without one it is the
  // server's answer to the whole form, shown above the buttons (#880).
  const [error, setErrorState] = useState<{ field: TxField | null; message: string; dest?: boolean } | null>(null)
  const setError = (message: string, field: TxField | null = null, dest = false) => setErrorState(message ? { field, message, dest } : null)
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
      setMoveSaved(false)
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

  // A purchase another asset's sale paid for is half of a move: its amount and day
  // are changed there, on both sides at once. Only a hint, so a failed look-up
  // changes nothing; the route refuses such an edit itself, and that answer locks them.
  const [paidFor, setPaidFor] = useState<string | null>(null)
  const [moveOpen, setMoveOpen] = useState(false)
  const existingId = open ? existing?.transaction_id : undefined
  const paidBy = existingId && paidFor === existingId ? existingId : null
  const inMove = paidBy !== null
  const provisional = !!existing?.units_estimated
  // The move was saved while this form still held something of its own to save. The
  // opener hears of it when the form is left: told at once, some would close it.
  const [moveSaved, setMoveSaved] = useState(false)
  const onClose = () => { closeSheet(); if (moveSaved) onSaved?.() }
  useEffect(() => {
    if (!existingId) return
    let stale = false
    fetch(`/api/v1/investment-transactions?paid_for=${existingId}&limit=1`)
      .then((r) => r.json())
      .then((d) => { if (!stale) setPaidFor(d.transactions?.[0]?.moved_to_fund_tx_id === existingId ? existingId : null) })
      .catch(() => {})
    return () => { stale = true }
  }, [existingId])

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
      // An estimate is there to be replaced: with the matched NAV typed in, the
      // units follow. Units off a confirmation stay as they are.
      setUnits(existing.units != null && !existing.units_estimated ? String(existing.units) : '')
      setNav(existing.unit_price != null ? String(existing.unit_price) : '')
      setNavConfirmed(existing.units != null && !existing.units_estimated)
      setFee(existing.fee_vnd ? String(existing.fee_vnd) : '')
      setFeeIncluded(true)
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
      setGoldProvider(existing.notes || '')
      setGoldKind((GOLD_KINDS as readonly string[]).includes(existing.gold_kind ?? '') ? existing.gold_kind as GoldKind : '')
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
  // Linked to a term deposit: it is not one of the books, and no reason to pick another.
  const linkedTerm = record?.linkedBookId
    ? bookRows.find((r) => r.transaction_id === record.linkedBookId && !r.deposit_group_id && r.expiry_date) ?? null : null
  // A pick the goal or date has since ruled out (no longer an open book) gives
  // way to the default, like no pick at all.
  const pickValid = bookPick === 'new' || books.some((b) => b.id === bookPick && b.status === 'open')
  const bookChoice = booksLoading || booksError ? ''
    : pickValid ? bookPick
    : linkedTerm ? 'new'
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
  // A term deposit takes no money before it matures, so this saving waits in a
  // deposit of its own, in the same bank, until the two are merged.
  const waitsFor = asksTarget && bookChoice === 'new' ? linkedTerm : null
  const waitsForId = waitsFor?.transaction_id
  useEffect(() => {
    if (!waitsFor) return
    setDepositType('flex')
    setBankCode((v) => v || (waitsFor.bank_code ?? ''))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitsForId])
  const last = record && !waitsFor && asksTarget && bookChoice === 'new' && banks.length > 0 ? lastRecording({ name: record.name, amount: record.planned ?? record.amount }, bookRows, banks) : null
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
    // Read now: the updater may run after the ref below already holds the new date,
    // and the old one would then pass for the user's own.
    const filled = autoMaturity.current
    autoMaturity.current = suggestedMaturity
    setMaturity((v) => (v === '' || v === filled ? suggestedMaturity : v))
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

  // Loaded when a picker shows them: to sell, or to choose the fund bought.
  const needsHoldings = open && !existing && (dir === 'sell' || (assetType === 'fund' && (fundId === '' || changingFund)))
  useEffect(() => {
    if (!needsHoldings || holdingsLoaded) return
    let live = true
    setHoldingsError(false)
    fetch('/api/v1/dashboard/overview')
      .then(r => { if (!r.ok) throw new Error('load failed'); return r.json() })
      .then((d) => { if (live) { setHoldings(collectHoldings(d ?? {}, isVI)); setHoldingsLoaded(true) } })
      // A failed load must show a retry — not the "no holdings" empty state,
      // which would falsely tell a user with holdings they have nothing to sell.
      .catch(() => { if (live) setHoldingsError(true) })
    return () => { live = false }
  }, [needsHoldings, holdingsLoaded, holdingsReload, isVI])

  // Take the user to the field that stopped the save: it can be a screen away.
  useEffect(() => {
    if (!error?.field) return
    const el = document.getElementById(`${idPrefix}-${error.dest ? 'dest-' : ''}${error.field}`)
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
    goalBeforePick.current = null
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
    setNavConfirmed(false)
    setFee('')
    setFeeIncluded(false)
    setGoldProvider('')
    setGoldKind('')
    setGoldUnit('chi')
    setGoldQty('')
    setGoldPrice('')
    // Sold or bought since: the next opening asks again.
    setHoldings([])
    setHoldingsLoaded(false)
    setChangingFund(false)
    pickHolding('')
    setError('')
  }

  function pickHolding(key: string) {
    setHoldingKey(key)
    setConfirmingAll(false)
    sale.start(holdings.find((h) => h.key === key) ?? null)
  }

  function handleAssetTypeChange(v: AssetType) {
    setAssetType(v)
    // That goal was the fund's, not one chosen for a deposit or a piece of gold.
    if (goalBeforePick.current !== null) setGoalId(goalBeforePick.current)
    goalBeforePick.current = null
    pickHolding('')
    setError('')
  }

  function handleDirChange(d: 'buy' | 'sell') {
    setDir(d)
    pickHolding('')
    setError('')
  }

  const addingFund = fundId === NEW_FUND_ID
  const selectedFund: Fund | undefined = addingFund && newFund.listedNav != null
    ? { id: NEW_FUND_ID, name: newFund.code, code: newFund.code, nav: newFund.listedNav }
    : funds.find(f => f.id === fundId)
  const unitRule = fundUnitRule(addingFund ? newFund : { code: selectedFund?.code, type: selectedFund?.fund_type })

  const purchase = readPurchase({ amount, units, nav, selectedFundNav: selectedFund?.nav, fee, feeIncluded, unitRule })
  // What is paid in all, and the part of it a bonus pays or has paid.
  const paid = assetType === 'fund' ? purchase.total ?? 0 : assetType === 'bank' ? Number(bankAmount.replace(/\./g, '')) || 0 : Math.round((Number(goldQty) || 0) * (Number(goldPrice) || 0))
  const funding = useBonusFunding({ fromBonus: open && fromBonus && !existing, sourceId: existingId, amount: paid, date })

  async function submitTransaction({ url, method, payload, summary }: Request) {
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
        if (d.code === 'part_of_sale') setPaidFor(existingId ?? null)
        if (d.code?.startsWith?.('opening_balance_')) { setOpeningAnswer(null); setRecordedAnswer(null); setBalanceReload((n) => n + 1) }
        const refused = refusedCode(d.code)
        const text = refused ? tBonus(`refused_${refused}`) : d.code?.startsWith?.('opening_balance_') ? tb('changed') : d.code === 'transfer_refused' ? t('transferRefused') : d.code === 'part_of_sale' ? ts('linkedNote') : apiErrorText(d.error, isVI) ?? tc('error')
        if (isFutureDateError(d.error)) setError(text, 'date')
        else setError(text)
        return
      }
      const saved = await res.json().catch(() => null)
      closeSheet()
      onSaved?.(summary)
      if (!existing && !ownToast) savedToast(t, saved, () => onSaved?.())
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

  // The request this form would send now, or what it still lacks. Read on every
  // render, so the button and the message beside it always agree with the save.
  const fundingGap = funding.problem === null ? null : { problem: { field: 'bonusPart' as const, key: 'bonusPart' } }
  function prepare(): { problem: TxProblem } | { request: Request; createsFund?: boolean } {
    const lacks = (key: string, live = false) => ({ problem: { field: errorField(key), key, live } })
    if (dir === 'sell') {
      if (!selectedHolding) return { problem: { field: 'holding', key: 'holdingRequired' } }
      if (sale.problem) return { problem: sale.problem }
      const { url, body } = sale.request({ note, goalId: selectedHolding.goalId, affectsProgress: true })
      return { request: { url, method: 'POST', payload: body } }
    }
    const form: TxForm = {
      assetType, date, goalId, note: shownNote,
      fundId, amount, units, nav, selectedFundNav: selectedFund?.nav, navConfirmed, fee, feeIncluded, unitRule,
      bankCode, selectedBankName, depositType, bankAmount, rate: effectiveRate, maturity, topUpLockDays, topUpBookId: asksTarget && chosenBook ? chosenBook.id : '', targetFundId,
      goldProvider, goldKind, goldUnit, goldQty, goldPrice,
    }
    // A plan may be filled ahead of its day; anything else is recorded once it happened.
    const dateKey = !date ? 'dateRequired' : !existing && !planYm && !prefill?.plan_id && date > todayIso() ? 'futureDate' : null
    const wrongDate = dateKey && { problem: { field: 'date' as const, key: dateKey, live: dateKey === 'futureDate' } }

    if (existing) {
      const r = buildEditPayload(form, existing)
      if (!r.ok) return lacks(r.errorKey)
      if (wrongDate) return wrongDate
      if (recorded) {
        const asked = recordedAnswerProblem(recorded, recordedNext, recordedSaid)
        if (asked) return { problem: { field: 'openingBalance', key: asked } }
        r.payload.opening_part_vnd = partAt(recorded, recordedNext.amount, recordedSaid.more === true)
      } else if (countedYm) r.payload.plan_month = countedYm
      if (fundingGap && !inMove) return fundingGap
      if (funding.part !== undefined) r.payload.bonus_vnd = funding.part
      return { request: { url: `/api/v1/investment-transactions/${existing.transaction_id}`, method: 'PUT', payload: inMove ? outsideMove(r.payload, provisional) : r.payload } }
    }

    // Which money it is comes before how it is filed. Last to be asked for: the
    // answer depends on the amount.
    const asked = record && opening ? openingBalanceProblem(answer) : null
    const undecided = asked && { problem: { field: 'openingBalance' as const, key: asked } }
    const replaces = opening && answer.same ? { replaces_opening_balance_id: opening.id } : null

    const summary = assetType === 'bank' ? { amount: Number(bankAmount), bookName: chosenBook ? (chosenBook.name || null) : null } : undefined
    // Recording a recurring into its linked book: the recurring's own top-up.
    if (record && asksTarget) {
      const rt = buildRecordTopUp({ ...record, ym: countedYm || record.ym }, bookChoice, { bankAmount, rate: effectiveRate, date })
      if (rt) return !rt.ok ? lacks(rt.errorKey) : wrongDate ?? undecided ?? { request: { url: rt.url, method: 'POST', payload: { ...rt.payload, ...replaces }, summary } }
    }

    // Recording a recurring into a new deposit that holds more than the month:
    // the month is folded in, and the deposit is not tied to the plan — only the
    // folded part is this month's saving (lib/recurringFold).
    const folds = !!record && asksTarget && !replaces && recordFolds(record, bookChoice, bankAmount, wholeCounts)

    const createsFund = assetType === 'fund' && addingFund
    if (createsFund) {
      if (!newFund.code.trim()) return { problem: { field: 'fundCode', key: 'fundRequired' } }
      if (!newFund.type) return { problem: { field: 'fundType', key: 'newFundTypeRequired' } }
      if (!(Number(nav) > 0) && !newFund.listedNav) return { problem: { field: 'nav', key: 'newFundNavRequired' } }
    }
    const r = buildBuyPayload(form, folds ? null : prefill?.plan_id ?? null)
    if (!r.ok) return lacks(r.errorKey)
    if (wrongDate) return wrongDate
    if (undecided) return undecided
    if (prefill?.plan_id && countedYm) r.payload.plan_month = countedYm
    if (folds && record) r.payload.folds_recurring_saving_id = record.savingId
    // Any other deposit is tied to the saving it is recorded for, so it counts
    // toward the month at whatever amount.
    else if (record?.planId && asksTarget) {
      r.payload.recurring_saving_id = record.savingId
      Object.assign(r.payload, replaces)
    }
    if (fromBonus) {
      if (fundingGap) return fundingGap
      r.payload.bonus_vnd = funding.part
    }
    return { request: { url: '/api/v1/investment-transactions', method: 'POST', payload: r.payload, summary }, createsFund }
  }

  const problemText = (p: TxProblem) => p.field === 'bonusPart' ? funding.problem || tBonus('loading') : p.field === 'openingBalance' ? tb(p.key, { amount: fmt(opening?.amount_vnd ?? 0) }) : (dir === 'sell' && !p.dest ? saleMessage(p, selectedHolding, t, isVI) : t(p.key))

  async function handleSave() {
    setError('')
    const ready = prepare()
    if ('problem' in ready && ready.problem.field === 'bonusPart') { funding.reveal(); return }
    if ('problem' in ready) { setError(problemText(ready.problem), ready.problem.field, ready.problem.dest); return }
    if (dir === 'sell' && sale.view?.isAll && !confirmingAll) { setConfirmingAll(true); return }
    if (ready.createsFund) {
      const id = await createFund()
      if (!id) return
      ready.request.payload.fund_id = id
    }
    setConfirmingAll(false)
    await submitTransaction(ready.request)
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
  const recordAsksWhole = !!record && !answer.same && asksTarget && bankFormReady && recordFolds(record, bookChoice, bankAmount)
  const entered = Number((assetType === 'bank' ? bankAmount : amount).replace(/\./g, '')) || 0
  const countedNow = recordAsksWhole && !wholeCounts && record ? record.amount : entered
  // A planned DCA buy that was never recorded: the row exists, the purchase does not.
  const recordingBuy = existing?.asset_type === 'fund' && existing.units == null
  const toppingUp = !!planLine && planLine.contributed > 0
  const title = toppingUp ? t('recordMoreTitle') : recordingBuy || (planLine?.fundId && !existing) ? t('recordBuyTitle') : existing ? t('editTitle') : record ? t('recordTitle')
    : t(dir === 'buy' ? { fund: 'titleBuyFund', gold: 'titleBuyGold', bank: 'titleDeposit' }[assetType] : { fund: 'titleSellFund', gold: 'titleSellGold', bank: 'titleWithdraw' }[assetType])

  const ready = prepare()
  const problem = 'problem' in ready ? ready.problem : null
  // Nothing to choose from, or the books are still loading: pressing says nothing new.
  const submitOff = targetBlocked || (dir === 'sell' && (!holdingsLoaded || !holdings.some((h) => h.type === assetType)))
  // What is already wrong is said at once, at its field; what is only missing waits for the save.
  const shownError = error ?? (problem?.live ? { field: problem.field, message: problemText(problem), dest: problem.dest } : null)
  const fieldError = shownError && !shownError.dest ? shownError : null

  // Buying: what is held first, each goal's share on its own, then the other funds.
  const heldFunds = holdings.filter((h) => h.type === 'fund' && !h.goalDone && funds.some((f) => f.id === h.fundId))
  const heldKey = heldFunds.find((h) => h.fundId === fundId && (h.goalId ?? '') === goalId)?.key
  const fundOptions: AssetOption[] = [
    ...heldFunds.map((h) => ({ ...holdingOption(h, t, isVI), group: t('pickHeld') })),
    ...funds.filter((f) => !heldFunds.some((h) => h.fundId === f.id) || (f.id === fundId && !heldKey))
      .map((f) => ({ key: f.id, name: fundTitle(f.code, f.name), goal: null, held: t('pickNavLine', { nav: fmtNav(f.nav) }), group: heldFunds.length > 0 ? t('pickOther') : undefined })),
    ...(existing ? [] : [{ key: NEW_FUND_ID, name: t('fundAdd'), goal: null, always: true }]),
  ]
  function pickFund(key: string) {
    const held = heldFunds.find((h) => h.key === key)
    const next = held?.fundId ?? key
    // Another fund has another price. Naming the fund of a transaction that lost
    // its own keeps the units and price it was recorded with (#820).
    if (next !== fundId && (selectedFund || addingFund)) { setUnits(''); setNav(''); setNavConfirmed(false) }
    setFundId(next)
    if (held) { goalBeforePick.current ??= goalId; setGoalId(held.goalId ?? '') }
    setError('')
  }
  const traded = dir === 'sell' ? saleSummary(sale, t, isVI) : buySummary({
    assetType, purchase, fee: Number(fee) || 0, nav: Number(nav) || selectedFund?.nav || 0, navConfirmed, unitsTyped: units !== '',
    unitRule, goldUnit, goldQty, goldPrice, bankAmount: Number(bankAmount) || 0, rate: effectiveRate, maturity: chosenBook ? chosenBook.expiryDate ?? '' : depositType === 'flex' ? '' : maturity,
  }, t, isVI)
  // Beside Save, whatever part of the form is on screen: what the plan line comes to.
  const feedsLine = planLine && dir === 'buy' && countedNow > 0
    && !leavesPlanLine(planLine, { fundId: assetType === 'fund' ? fundId : '', goalId }) && (!planLine.ym || !countedYm || countedYm === planLine.ym)
  const summary = traded && feedsLine
    ? { ...traded, facts: [{ text: t('sumPlan', { before: fmt(planLine.contributed), after: fmt(planLine.contributed + countedNow), planned: fmt(planLine.planned) }) }, ...traded.facts] }
    : traded
  const isAllName = selectedHolding ? [selectedHolding.name, selectedHolding.source].filter(Boolean).join(' · ') : ''

  const goalSelect = dir === 'buy' && !record && (
    <div>
      <label style={labelStyle}>{t('goal')}</label>
      <select aria-label={t('goal')}
        data-testid="addtx-goal-select"
        disabled={!!recorded}
        value={goalId}
        onChange={(e) => { goalBeforePick.current = null; setGoalId(e.target.value) }}
        style={inputStyle}
      >
        <option value="">{t('noGoal')}</option>
        {goalOptions.map(g => (
          <option key={g.goal_id} value={g.goal_id} disabled={!!g.completed_at}>{g.goal_name}</option>
        ))}
      </select>
    </div>
  )

  // With nothing typed here there is nothing left to do. Otherwise the form stays,
  // with what the move now says in its locked fields.
  async function afterMove() {
    setMoveOpen(false)
    if (!typed.current) { closeSheet(); onSaved?.(); return }
    setMoveSaved(true)
    try {
      const res = await fetch(`/api/v1/investment-transactions/${existingId}/sale`)
      const leg = (await res.json()).sale.legs.find((l: { purchaseId: string }) => l.purchaseId === existingId)
      setDate(leg.date)
      setAmount(String(leg.amount))
      setBankAmount(String(leg.amount))
      if (assetType === 'gold') { setGoldUnit('chi'); setGoldQty(String(leg.units)); setGoldPrice(String(leg.unitPrice)) }
      else if (!provisional && leg.units != null) { setUnits(String(leg.units)); setNav(String(leg.unitPrice)) }
    } catch { /* Shown as it was; those fields are not sent. */ }
  }

  const formBody = (
        <>
        {inMove && (
          <div data-testid="linked-purchase" style={{ display: 'grid', gap: 10, marginBottom: 16, background: 'var(--c-navy-tint)', borderRadius: 10, padding: '10px 12px', fontSize: 13, lineHeight: 1.5 }}>
            <span>{ts('linkedNote')}</span>
            {provisional && <span>{ts('linkedNav')}</span>}
            {moveSaved && <span role="status">{ts('linkedPending')}</span>}
            <button type="button" className="cn-btn primary" style={{ justifyContent: 'center', minHeight: 44 }} onClick={() => setMoveOpen(true)}>{ts('linkedOpen')}</button>
          </div>
        )}
        {recorded && <RecordedBalanceNote recorded={recorded} />}
        <FormErrorProvider value={{ idPrefix, field: fieldError?.field ?? null, message: fieldError?.message ?? '' }}>
        {/* Any edit answers the complaint; the next save checks again. */}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }} onChange={() => { if (error) setError('') }} onInputCapture={() => setConfirmingAll(false)} onClickCapture={() => setConfirmingAll(false)}>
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

          {/* On top: further down, a phone would show it only after scrolling. */}
          {funding.view}

          {/* Asset type — not asked when recording a recurring: it is a bank
              deposit toward its own goal, so neither may change. */}
          <Locked when={inMove || !!recorded}>
          {!record && (
            <Segmented
              label={t('assetType')} hideLabel value={assetType} onChange={handleAssetTypeChange}
              options={ASSET_TYPES.map(({ v, Icon, enLabel, viLabel, color, bg }) => ({ v, Icon, color, bg, label: isVI ? viLabel : enLabel }))}
            />
          )}
          </Locked>

          {/* Direction — hidden when editing (investments only) */}
          {!existing && !depositOnly && (
            <Segmented
              label={t('direction')} hideLabel value={dir} onChange={handleDirChange}
              options={[
                { v: 'buy', label: dirLabels[assetType].buy, Icon: ArrowUpRight, color: 'var(--c-navy)', bg: 'var(--c-navy-tint)' },
                { v: 'sell', label: dirLabels[assetType].sell, Icon: ArrowDownRight, color: 'var(--c-navy)', bg: 'var(--c-navy-tint)' },
              ]}
            />
          )}

          {/* For Sell the asset itself says which goal it is in. */}
          {assetType !== 'fund' && goalSelect}

          {/* Fund-specific */}
          {dir === 'buy' && assetType === 'fund' && (
            <>
              {/* With no fund to choose from, the new fund is the only question. */}
              <Locked when={inMove}>
              {!(addingFund && funds.length === 0) && (
                <AssetPicker
                  field="fund" label={t('pickFund')} testId="buy-fund" options={fundOptions}
                  value={heldKey ?? (selectedFund || addingFund ? fundId : '')} onChange={pickFund} onOpen={() => setChangingFund(true)}
                />
              )}
              </Locked>
              {addingFund && (
                <NewFundFields
                  value={newFund}
                  // Another fund has another price.
                  onChange={(f) => { if (f.listedNav !== newFund.listedNav) { setNav(''); setUnits(''); setNavConfirmed(false) } setNewFund(f) }}
                  typing={typingFund} setTyping={setTypingFund}
                  inputStyle={inputStyle} labelStyle={labelStyle}
                />
              )}
              {goalSelect}
              <BuyFundFields
                fund={selectedFund} amount={amount} setAmount={setAmount} units={units} setUnits={setUnits}
                nav={nav} navConfirmed={navConfirmed} setNav={(v, confirmed) => { setNav(v); setNavConfirmed(confirmed) }}
                fee={fee} setFee={setFee} feeIncluded={feeIncluded} setFeeIncluded={setFeeIncluded}
                purchase={purchase} rule={unitRule} amountLocked={inMove || !!recorded?.fixed} priceLocked={inMove && !provisional}
              />
            </>
          )}

          {/* Bank-specific */}
          {asksTarget && (books.length > 0 || booksLoading || booksError) && (
            <DepositTargetPicker
              books={books} choice={bookChoice} setChoice={pickTarget}
              loading={booksLoading} error={booksError} onRetry={() => setBooksReload((n) => n + 1)}
              onSuccessor={openSuccessor} labelStyle={labelStyle}
            />
          )}

          {waitsFor && (
            <p data-testid="record-waits" style={{ margin: 0, background: 'var(--c-navy-tint)', borderRadius: 10, padding: '9px 12px', fontSize: 13, lineHeight: 1.5, color: 'var(--c-ink)' }}>
              {t('recordWaits', { name: waitsFor.notes || (banks.find((b) => b.code === waitsFor.bank_code)?.name ?? t('topUpBookUnnamed')), date: displayIsoDate(waitsFor.expiry_date!) })}
            </p>
          )}

          {dir === 'buy' && assetType === 'bank' && (!asksTarget || bankFormReady) && (
            <BuyBankFields
              banks={banks} bankCode={bankCode} setBankCode={setBankCode}
              depositType={depositType} setDepositType={(v) => { setDepositType(v); setError('') }}
              bankAmount={bankAmount} setBankAmount={(v) => { setBankAmount(v); setRecordedAnswer(null) }}
              rate={effectiveRate} setRate={setRate}
              maturity={maturity} setMaturity={setMaturity} date={date}
              topUpLockDays={topUpLockDays} setTopUpLockDays={setTopUpLockDays}
              funds={funds} targetFundId={targetFundId}
              setTargetFundId={(v) => { setTargetFundId(v); setTargetTouched(true) }}
              joining={asksTarget && !!chosenBook} bookRate={chosenBook?.rate ?? null}
              lockType={Boolean(existing?.deposit_group_id)} amountLocked={inMove || !!recorded?.fixed}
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

          {recurringMatch && (
            <div data-testid="recurring-match" style={{ background: 'var(--c-navy-tint)', color: 'var(--c-navy)', borderRadius: 10, padding: '9px 12px', fontSize: 12, lineHeight: 1.45 }}>
              {t('countsAsRecurring', { name: recurringMatch })}
            </div>
          )}

          {/* Gold-specific */}
          {dir === 'buy' && assetType === 'gold' && (
            <>
              <GoldKindFields provider={goldProvider} setProvider={setGoldProvider} kind={goldKind} setKind={setGoldKind} />
              <Locked when={inMove}><GoldAmountFields
                value={{ goldUnit, goldQty, goldPrice }} testPrefix="buy-gold" priceHint={t('goldTotalSame')}
                onChange={(p) => { if (p.goldUnit) setGoldUnit(p.goldUnit); if (p.goldQty !== undefined) setGoldQty(p.goldQty); if (p.goldPrice !== undefined) setGoldPrice(p.goldPrice) }}
              /></Locked>
            </>
          )}

          {/* Sell / withdraw — say what, then the figures off the slip */}
          {dir === 'sell' && (
            <>
              <AssetPicker
                field="holding" label={t(assetType === 'bank' ? 'pickWithdraw' : 'pickSell')} testId="sell-holding"
                value={holdingKey} onChange={(key) => { pickHolding(key); setError('') }}
                options={holdings.filter((h) => h.type === assetType).map((h) => holdingOption(h, t, isVI))}
                state={holdingsError ? (
                  <LoadError isVI={isVI} onRetry={() => { setHoldingsError(false); setHoldingsReload((n) => n + 1) }} compact />
                ) : !holdingsLoaded ? <p role="status" style={{ margin: 0, fontSize: 13, color: 'var(--c-muted)' }}>{tc('loading')}</p>
                  : !holdings.some((h) => h.type === assetType) ? <p style={{ margin: 0, fontSize: 13, color: 'var(--c-muted)' }}>{t(assetType === 'bank' ? 'noHoldingsBank' : 'noHoldings')}</p>
                    : undefined}
              />
              <SaleFields key={holdingKey} sale={sale} />
            </>
          )}

          {(dir === 'buy' || selectedHolding) && (
            <DateAndNote
              date={date} setDate={setDate} dateLocked={inMove}
              note={dir === 'buy' ? shownNote : note}
              // A gold purchase keeps its brand there, and a book's withdrawal has nowhere to keep one.
              setNote={(dir === 'buy' && assetType === 'gold') || (dir === 'sell' && selectedHolding?.depositGroupId) ? undefined : (v) => { setNoteTouched(true); setNote(v) }}
              between={otherMonth && !recorded && <PlanMonthChoice dateYm={dateYm} planYm={planYm} keepsPlanYm={keepsPlanYm} onChange={setKeepsPlanYm} labelStyle={labelStyle} />}
            />
          )}

          {dir === 'sell' && (
            <MoneyDestination sale={sale} goalId={selectedHolding?.goalId ?? null} idPrefix={idPrefix} error={shownError?.dest && shownError.field ? { field: shownError.field, message: shownError.message } : null} />
          )}

          {recorded && (
            <RecordedBalanceEdit recorded={recorded} next={recordedNext} answer={recordedSaid}
              onChange={(next) => { setRecordedAnswer({ amount: bankAmount, ...next }); setError('') }} />
          )}

          {record && opening && bankFormReady && (
            <OpeningBalanceChoice
              balance={opening} ym={openingYm} countedYm={recordedYm} amount={entered}
              contributed={recordedYm === record.ym ? record.contributed ?? 0 : null}
              answer={answer} onChange={(next) => {
                setOpeningAnswer({ id: opening.id, ...next })
                if (next.same && openingYm === planYm) setKeepsPlanYm(true)
                setError('')
              }}
              onCheck={(e, href) => { if (typed.current) { e.preventDefault(); setLeaveTo(href); setAsking(true) } else closeSheet() }}
            />
          )}

          {planLine && dir === 'buy' && (!record || bankFormReady) && (
            <PlanLinePreview countedYm={countedYm} line={planLine} amount={countedNow} fundId={assetType === 'fund' ? fundId : ''} goalId={goalId} isVI={isVI} />
          )}

          <SuccessorBookSheet
            target={successor} isVi={isVI}
            onClose={() => setSuccessor(null)}
            onDone={() => { setSuccessor(null); onClose(); onSaved?.() }}
          />
        </div>
        </FormErrorProvider>
        {/* What is typed there is not typed here. */}
        <div style={{ display: 'contents' }} onInput={(e) => e.stopPropagation()}>
          <EditSaleSheet saleId={moveOpen ? paidBy : null} desktop={!!desktop} onClose={() => setMoveOpen(false)} onSaved={afterMove} />
        </div>
        </>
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
        {leaveTo
          ? <Link href={leaveTo} onClick={onClose} className="cn-btn" style={{ flex: 1, justifyContent: 'center', minHeight: 44, color: 'var(--c-neg)' }}>{t('discard')}</Link>
          : <button type="button" onClick={onClose} className="cn-btn" style={{ flex: 1, justifyContent: 'center', minHeight: 44, color: 'var(--c-neg)' }}>{t('discard')}</button>}
        <button type="button" autoFocus onClick={() => { setAsking(false); setLeaveTo(null) }} className="cn-btn primary" style={{ flex: 2, justifyContent: 'center', minHeight: 44 }}>{t('keepEditing')}</button>
      </div>
    </div>
  ) : (
    <TradeFooter
      testId="addtx-footer" desktop={desktop} compact={!!keyboard} summary={summary}
      error={error && !error.field ? error.message : undefined}
      missing={problem && !problem.live && !error && !submitOff ? problemText(problem) : null}
      onMissing={problem?.field === 'bonusPart' ? funding.reveal : undefined}
      confirm={confirmingAll && selectedHolding ? {
        title: t(isBankLike(selectedHolding) ? 'confirmAllWithdraw' : 'confirmAllSell', { name: isAllName }), body: t('confirmAllBody'),
        back: t('confirmBack'), yes: t(isBankLike(selectedHolding) ? 'confirmYesWithdraw' : 'confirmYesSell'), onBack: () => setConfirmingAll(false),
      } : null}
      onCancel={onClose} cancelLabel={tc('cancel')}
      onSubmit={handleSave} submitTestId="addtx-submit" pending={saving} pendingLabel={tc('saving')}
      blocked={!!problem} off={submitOff}
      submitLabel={dir === 'sell' ? t(assetType === 'bank' ? 'saveWithdraw' : 'saveSell')
        : recordingBuy ? t('recordBuyConfirm')
        : existing ? t('saveChanges')
        : asksTarget && bookChoice === '' && !booksLoading && !booksError ? t('chooseBook')
        : asksTarget && chosenBook ? t('depositIntoBook', { name: chosenBook.name || t('topUpBookUnnamed') })
        : t(assetType === 'bank' ? 'saveDeposit' : 'saveBuy')}
    />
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
          width: '100%', maxWidth: 560, maxHeight: 'calc(100vh - 48px)',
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
