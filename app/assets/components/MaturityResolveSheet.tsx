'use client'

// Term-deposit maturity decision flow. When a bank term deposit reaches (or
// nears) its maturity date the user must decide: renew (roll principal +
// interest, principal only, or change amount/term) or withdraw. This is the
// shared form plus a mobile bottom-sheet and a desktop modal wrapper.
//
// Renewal is a single POST to the renew route: it rolls the deposit forward in
// place (new principal / rate / maturity) and sets `investment_date` to the OLD
// maturity date, so the new cycle's compound-interest valuation in buildInvRows
// picks up exactly where the closed cycle ended — an overdue book does not lose
// the days it sat past maturity, nor does its next maturity skip forward by them.
// (Renewal is offered only once the deposit has matured — or is within the
// route's +1 day tolerance — so the anchored investment_date is never rejected as
// a future date; a still-maturing deposit surfaced by the wider reminder window
// shows a "record at maturity" hint instead.) The new maturity defaults to old-maturity
// + term and follows the term until the user edits it by hand. Withdrawal hands
// off to the existing Sell/Withdraw flow rather than re-implementing the payout
// (the parent wires `onWithdraw`).

import { apiErrorText } from '@/lib/apiErrors'
import { Fragment, useState, useEffect, useRef } from 'react'
import { RefreshCw, Pencil, ArrowDownToLine, AlertTriangle, Check, Building2, X, Plus, PiggyBank, TrendingUp } from 'lucide-react'
import { fmt, fmtCompact, fmtRate } from '@/lib/formatters'
import PendingButton from '@/components/ui/PendingButton'
import { fieldLabel, moneyInput, dateInput, MoneyField, WithdrawSection, HeldPoolSection, DestinationBankField } from './maturityResolveFields'
import { MergeSourcesSection } from './maturityResolveMergeSources'
import { RecurringRedepositSection } from './maturityResolveRecurring'
import { CombineNewCycleSection } from './maturityResolveNewCycle'
import { RenewOrMoveAdvisor, MoveToFundSection, MultiMoveToFundSection, fundLabel, moveUnitRule, type MoveFund, type MoveLeg } from './maturityResolveMoveToFund'
import { interestAtMaturity, fundUnitsFor, splitByShares, splitRemainder } from '@/lib/depositMove'
import { resolveRenewThreshold, suggestMaturityAction } from '@/lib/renewThreshold'
import DecimalInput from '@/components/ui/DecimalInput'
import { formatIntVN, parseIntVN } from '@/lib/numberFormat'
import { iconHit } from './iconHit'
import { SUCCESS_FLASH_MS } from '../successFlash'
import { type InvRow } from './goalDetailShared'
import { fmtMaturity } from './goalDetailMaturity'
import {
  depositMaturityState,
  addMonths,
  monthsBetween,
  type RenewMode,
} from '@/lib/maturity'
import { maturityResolveStrings } from '@/features/dashboard/maturity/strings'
import { holdAnchorsFor, mergeProvenance } from '@/features/dashboard/maturity/mergeSelection'
import { useMergeSelection } from '@/features/dashboard/maturity/useMergeSelection'
import { computeNewPrincipal, renewEndpoint, buildRenewBody } from '@/features/dashboard/maturity/resolveModel'
import { linkedSavingFor, type RecurringLinkCandidate, type RecurringLinkResult } from '@/lib/recurringLink'
import { classifyMergeSources, type MergeBlockReason } from '@/lib/mergeEligibility'
import { todayIso } from '@/lib/dates'
import { useDialogA11y } from '@/components/ui/useDialogA11y'
import { clickAway } from '@/components/ui/clickAway'
import { SHEET_FILL } from '@/components/ui/sheetFill'
import { useKeyboardViewport } from '@/components/ui/useKeyboardViewport'
import DateInput from '@/components/ui/DateInput'

type Mode = RenewMode | 'withdraw' | 'combine' | 'move'

// A native <input type=date> on iOS Safari sizes to its intrinsic content width
// and ignores width:100%, so an un-clamped date field pushes the whole sheet
// wider than the viewport — letting it be dragged sideways (#439). Clamp it like
// the ledger's date filters (#362): appearance:none trims the intrinsic width,
// maxWidth:100% + minWidth:0 pin it to its cell.
// Money entry core: a digit-grouped amount field (₫ suffix). Reused by every
// money input in the maturity flow so large VND amounts stay readable
// (e.g. "37,030,000" rather than "37030000"). `AmountInput` keeps the value raw
// (digits only) while displaying thousands separators and a numeric keypad.
// `compact` is the tight in-row variant (per-source merge cash); `style` merges
// onto the field (e.g. the navy-bordered re-deposit amount).
/**
 * The shared decision form. Rendered inside the mobile sheet or desktop modal.
 * `onRenewed` fires after a successful PUT; `onWithdraw` hands control to the
 * parent's existing Sell/Withdraw flow.
 */
export function MaturityResolveBody({
  inv, goalId, goalName, siblingDeposits, heldSiblings, isVi, onClose, onRenewed, onWithdraw, onSavingChange,
}: {
  inv: InvRow
  // The goal this deposit is assigned to (null = unallocated). Used to find the
  // recurring saving that can be folded into the re-deposit (combine flow).
  goalId?: string | null
  goalName?: string
  // The goal's other holdings. The combine flow can fold sibling bank deposits
  // (settle each early, add the cash to this re-deposit) — an internal transfer
  // that prevents the "inflate the principal but leave the sibling active"
  // double-count. Omitted by callers that don't wire it (feature inert).
  siblingDeposits?: InvRow[]
  // "Ví chờ gộp" holdings in this goal — earlier-maturing deposits already settled
  // with "Để dành gộp", their cash parked. When `inv` is the anchor they merge
  // into, they appear preselected in the merge section and submit as held_sources
  // (consumed in place — no second withdrawal). `id` is the held WITHDRAWAL row.
  heldSiblings?: { id: string; name: string | null; amount: number }[]
  isVi: boolean
  onClose: () => void
  onRenewed: () => void
  // Receives the payout the user stated here, so the withdraw sheet opens on it.
  onWithdraw: (received?: number) => void
  /** The wrapper owns Escape, and must not close a save in flight. */
  onSavingChange?: (saving: boolean) => void
}) {
  const locale = isVi ? 'vi' : 'en'
  // An accumulating ("Loại 2") book: `inv` is the rolled-up book row (principal =
  // Σ tranche principals, value = Σ tranche valuations). It renews by COLLAPSING
  // — settle every tranche into one fresh plain term deposit — so it posts to the
  // collapse route, not /renew, and withdrawing the whole book isn't offered yet.
  const isBook = !!inv.depositGroupId
  const principal = inv.principal ?? inv.value ?? 0
  // Best real-data estimate of interest earned this cycle: current (compounded)
  // value minus the principal still held. For a book this is Σ tranche interest.
  const estInterest = Math.max(0, Math.round((inv.value ?? 0) - principal))
  const m = fmtMaturity(inv.expiryDate, isVi)
  const state = depositMaturityState(m?.diffDays ?? 0)
  const matured = state === 'matured'

  // Suggest the original term length (open date → maturity), falling back to 12
  // months when we can't derive it (no stored open date).
  const derivedTerm = inv.investmentDate && inv.expiryDate ? monthsBetween(inv.investmentDate, inv.expiryDate) : 0
  // What the user picked. Until they do, `mode` below is only the suggestion: it is
  // marked in the list, but nothing is filled in and nothing can be confirmed.
  const [chosen, setChosen] = useState<Mode | null>(null)
  const [interest, setInterest] = useState(String(estInterest))
  const [term, setTerm] = useState(String(derivedTerm > 0 ? derivedTerm : 12))
  // For a book the rate is the blended average (often a long decimal) — round the
  // suggested new rate to 1dp so the field starts clean; a term deposit keeps its
  // exact stored rate.
  const storedRate = inv.interestRate != null ? String(isBook ? Math.round(inv.interestRate * 10) / 10 : inv.interestRate) : ''
  // null until the user edits the new-cycle rate by hand; `rate` below derives
  // the suggestion until then, and their figure stands afterwards.
  const [rateOverride, setRate] = useState<string | null>(null)
  // The editable lump (change mode). For a book, seed it with the plan TOTAL
  // (Σ principal + Σ interest) — the full payout the collapse would otherwise
  // re-deposit — so a hand-edit starts from the book's real figure, not bare
  // principal. A single term deposit keeps its principal-only default.
  const [newAmount, setNewAmount] = useState(String(isBook ? principal + estInterest : principal))
  // The new maturity follows old-maturity + term until the user edits it by hand,
  // at which point we freeze their value (null = "follow the term").
  const [maturityOverride, setMaturityOverride] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => { onSavingChange?.(saving) }, [saving, onSavingChange])
  const [error, setError] = useState('')
  // A book promised to a successor cannot be collapsed (#638) — the merge into
  // that successor is what its maturity is for. Until that merge exists, the way
  // out has to be reachable from here, or the refusal is a dead end.
  const [handoverBlocked, setHandoverBlocked] = useState(false)
  // Phase 3: a book that was handed over has one thing left to do at maturity —
  // go where it was promised. That is offered here instead of a renewal, since
  // renewing it is the one thing the handover said would not happen.
  // Cancelling the promise here hands the book back to the ordinary maturity
  // decisions, without waiting for the page prop to be refetched.
  const [handoverCancelled, setHandoverCancelled] = useState(false)
  const hasSuccessor = !!inv.successorDepositTxId && !handoverCancelled
  const [mergeRecvStr, setMergeRecvStr] = useState('')
  const [mergeRate, setMergeRate] = useState(inv.interestRate != null ? String(inv.interestRate) : '')
  const [mergeDate, setMergeDate] = useState(() => todayIso())
  // The book as the server sees it. The goal page caps at 200 rows, so a large
  // goal hands this sheet a partial book — and a partial book can never satisfy
  // the merge's tranche check, however often it is reloaded.
  const [mergeTranches, setMergeTranches] = useState<{ transaction_id: string; effective_principal: number }[] | null>(null)
  // The payout the server values from the WHOLE book. inv.value is computed from
  // the goal page's capped list, so on a large goal it understates it — and the
  // merge only bounds a payout from above, so the understated default would have
  // gone through.
  const [mergeValue, setMergeValue] = useState<number | null>(null)
  // Which book the server says this one is promised to, as of the last read. The
  // confirmation submits it back so a handover cancelled and re-made underneath
  // is refused instead of quietly paying out to a book nobody confirmed.
  const [mergeSuccessorId, setMergeSuccessorId] = useState<string | null>(null)
  const [mergeLoadFailed, setMergeLoadFailed] = useState(false)
  const [mergeReload, setMergeReload] = useState(0)
  const [done, setDone] = useState<null | { newPrincipal: number; newMaturity: string; sources: string[] }>(null)
  // Settle-with-hold success: the deposit was parked in the pool (no re-deposit).
  const [heldDone, setHeldDone] = useState<null | { anchorName: string }>(null)

  // ── Renew or move to the target fund (20261001000001) ───────────────────────
  // A single term deposit only: a book renews by collapsing, through its own
  // flows. The user enters today's 12-month rate; their threshold decides the
  // suggestion, which preselects an option — the user still confirms.
  const canMoveToFund = !isBook
  const [currentRate, setCurrentRate] = useState('')
  const [storedThreshold, setStoredThreshold] = useState<number | null>(null)
  const [funds, setFunds] = useState<MoveFund[]>([])
  const [moveFundId, setMoveFundId] = useState(inv.targetFundId ?? '')
  const maturityInterest = interestAtMaturity({
    principal, rate: inv.interestRate, investmentDate: inv.investmentDate ?? inv.expiryDate ?? todayIso(), expiryDate: inv.expiryDate,
  })
  // What the bank pays out: principal + the full term's interest, which the
  // user confirms or corrects against the slip.
  const [moveReceived, setMoveReceived] = useState(String(principal + maturityInterest))
  // The NAV follows the chosen fund until the user types their own.
  const [moveNavOverride, setMoveNavOverride] = useState<string | null>(null)
  const [movedDone, setMovedDone] = useState<null | { fund: string }>(null)
  // A deposit parked for several DCA lines (20261003000002) goes back into all
  // their funds: each fund's part of the payout is suggested from its share and
  // stands once the user types their own, as does each NAV.
  const [parkedLines, setParkedLines] = useState<{ fund_id: string; share: number }[]>([])
  const [legReceivedOverride, setLegReceivedOverride] = useState<Record<string, string>>({})
  const [legNavOverride, setLegNavOverride] = useState<Record<string, string>>({})

  // ── Combine ("settle & re-deposit", merge recurring) ────────────────────────
  // A recurring bank saving due for this goal this month can be folded into the
  // re-deposit. We fetch the goal's active recurring savings on open and match
  // one (linkedSavingFor); if found, the combine option appears (pre-selected).
  const fulfillYm = todayIso().slice(0, 7)
  const [combineLink, setCombineLink] = useState<RecurringLinkResult | null>(null)
  const [pickedSavingId, setPickedSavingId] = useState<string | null>(null)
  const [redeposit, setRedeposit] = useState(String(principal))
  const [redepositTouched, setRedepositTouched] = useState(false)
  const [markFulfilled, setMarkFulfilled] = useState(true)

  // ── Merge siblings ──────────────────────────────────────────────────────────
  // Sibling bank deposits in this goal that can be settled early and folded into
  // the re-deposit. A book is renewed as a whole (never a tranche), so exclude
  // grouped rows and the merge UI altogether when `inv` is itself a book.
  const mergeable = (siblingDeposits ?? []).filter(
    (s) => s.id !== inv.id && s.type === 'bank' && !s.depositGroupId && (s.principal ?? s.value ?? 0) > 0,
  )
  // Ordered the way the RPC's per-source allocation windows: (investmentDate, id).
  const mergeableOrdered = [...mergeable].sort(
    (a, b) => (a.investmentDate ?? '').localeCompare(b.investmentDate ?? '') || a.id.localeCompare(b.id),
  )
  // Selection is DERIVED from eligibility: an in-window sibling defaults to
  // selected, the rest default to not. `mergeSel` records only the user's EXPLICIT
  // overrides of that default (so widening the window can re-default an untouched
  // source without clobbering a manual pick). `overridden` flags an out-of-window
  // source the user chose to fold in early ("Gộp sớm?").
  // Maturity window (days): siblings maturing within this many days of the anchor
  // are eligible. The slider widens it (folding in farther deposits = early
  // settlement = a possible interest penalty).
  const [windowDays, setWindowDays] = useState(7)
  // Destination bank for the combined re-deposit (multi-source merge). Defaults to
  // the settling deposit's bank; the user can move the money to another bank.
  const [banks, setBanks] = useState<{ code: string; name: string }[]>([])
  const [destBank, setDestBank] = useState<string>(inv.bankCode ?? '')
  // A renewed book stays a book unless the user says otherwise: collapsing it
  // into a term deposit left its recurring saving opening a new deposit every
  // month instead of topping the book up.
  const [keepBook, setKeepBook] = useState(true)

  // ── Settle-with-hold ("Để dành gộp") ─────────────────────────────────────────
  // When THIS maturing deposit has a later-maturing eligible anchor in the same
  // goal, "Không tái tục — rút" forks into two cards: park the cash for that merge
  // (default) vs withdraw to the wallet. holdReceived is the cash that lands (the
  // user edits it down if early settlement is penalised).
  const [holdChoice, setHoldChoice] = useState<'hold' | 'cash'>('hold')
  const [holdReceived, setHoldReceived] = useState(String(Math.round(inv.value ?? principal)))
  // The payout the user states for a straight withdrawal (#705). null until they
  // touch it, so the field keeps tracking the computed estimate while the rate or
  // the interest below it still moves; once typed, their figure stands.
  const [payoutOverride, setPayoutOverride] = useState<string | null>(null)
  // ── Held-pool consume (when THIS deposit is the anchor) ───────────────────────
  // The goal's pooled holdings, all preselected to fold in. heldSel records only
  // explicit deselects (a deselected holding is unheld → restored to a deposit).
  const pooledHeld = heldSiblings ?? []
  const [heldSel, setHeldSel] = useState<Record<string, boolean>>({})
  const isHeldSelected = (id: string) => heldSel[id] ?? true
  const selectedHeld = pooledHeld.filter((h) => isHeldSelected(h.id))
  const heldReceivedTotal = selectedHeld.reduce((sum, h) => sum + h.amount, 0)

  // Classify each mergeable sibling against the anchor (D). Same-goal is already
  // guaranteed (siblings are this goal's holdings), so we don't pass goal ids.
  const classifications = classifyMergeSources(
    { id: inv.id, type: inv.type, expiryDate: inv.expiryDate, principal: inv.principal, value: inv.value, depositGroupId: inv.depositGroupId, currency: inv.currency, isPledged: inv.isPledged },
    mergeableOrdered.map((s) => ({ id: s.id, type: s.type, expiryDate: s.expiryDate, principal: s.principal, value: s.value, depositGroupId: s.depositGroupId, currency: s.currency, isPledged: s.isPledged })),
    windowDays,
  )
  const classOf = new Map(classifications.map((c) => [c.source.id, c]))

  // Eligible HOLD anchors: this deposit can be settled-with-hold only when a
  // LATER-maturing sibling in the same goal is an eligible merge target for it
  // (same window/currency/not-pledged, via the shared PR2 predicate — D as anchor,
  // THIS deposit as the source). No anchor ⇒ plain withdraw, no hold fork (per the
  // owner's gate). The nearest later maturity is the default anchor.
  const holdAnchors = holdAnchorsFor(inv, siblingDeposits, goalId, isBook, windowDays)
  const holdAnchor = holdAnchors[0] ?? null
  const canHold = !!holdAnchor
  const holdReceivedNum = holdReceived.trim() === '' ? 0 : Number(holdReceived)

  const {
    selectedSources, mergeReceivedTotal, mergeRecv, mergeTotal,
    isSelected, isOverridden, toggleSource, overrideSource, setReceived, onMergeTotalChange,
  } = useMergeSelection(mergeableOrdered, (id) => !!classOf.get(id)?.eligible, windowDays)

  const { sourceCount: mergeSourceCount, bankCount: mergeBankCount, isMultiSource } =
    mergeProvenance(inv, selectedSources)

  // Load the bank reference list once for the destination picker. Every renewal
  // offers it now — moving the money to another bank is the ordinary reason to
  // re-deposit (#640) — so this waits neither for a sibling to merge nor, since
  // the collapse RPC takes a destination bank, for the holding to be a single
  // deposit. Failure is non-fatal: the picker simply doesn't render.
  useEffect(() => {
    let cancelled = false
    fetch('/api/v1/banks')
      .then((r) => (r.ok ? r.json() : []))
      // The route returns a bare array of { code, name, logo_url } (same as the
      // deposit form's selector); tolerate a non-array just in case.
      .then((d: unknown) => { if (!cancelled) setBanks(Array.isArray(d) ? d as { code: string; name: string }[] : []) })
      .catch(() => {})
    return () => { cancelled = true }
    // Genuinely once, on mount: the reference list is the same whatever the
    // holding is. Dropping the isBook early-return took the last dependency out
    // of this effect with it, so the disable it used to need is gone too.
  }, [])

  // The renew-or-move threshold and the funds a move can buy. Both are
  // optional to the sheet: a failed read leaves the 8% default and no move.
  useEffect(() => {
    if (!canMoveToFund) return
    let cancelled = false
    fetch('/api/v1/user-settings', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled && typeof d?.renew_min_rate_pct === 'number') setStoredThreshold(d.renew_min_rate_pct) })
      .catch(() => {})
    fetch('/api/funds')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled) setFunds(Array.isArray(d?.funds) ? d.funds : []) })
      .catch(() => {})
    // Optional too: without it, the move is the single-fund one.
    fetch(`/api/v1/investment-transactions/${inv.id}/parked-lines`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled && Array.isArray(d)) setParkedLines(d) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [canMoveToFund, inv.id])

  const threshold = resolveRenewThreshold(storedThreshold)
  const currentRateNum = currentRate.trim() === '' ? NaN : Number(currentRate)
  // The new cycle starts from the rate the user just entered, not the one the
  // closed cycle earned (#823).
  const rate = rateOverride ?? (currentRateNum > 0 ? currentRate : storedRate)
  const suggestion = canMoveToFund && currentRateNum > 0 ? suggestMaturityAction(currentRateNum, threshold) : null
  // Today's rate speaks first, then money waiting to be folded in.
  const suggested: Mode = suggestion ? (suggestion === 'renew' ? 'principal_interest' : 'move')
    : combineLink || (heldSiblings ?? []).length > 0 ? 'combine' : 'principal_interest'
  const mode = chosen ?? suggested
  const undecided = chosen === null
  const moveFund = funds.find((f) => f.id === moveFundId) ?? null
  const targetFund = funds.find((f) => f.id === inv.targetFundId) ?? null
  const moveNav = moveNavOverride ?? (moveFund ? String(moveFund.nav) : '')
  const moveReceivedNum = moveReceived.trim() === '' ? 0 : Number(moveReceived)
  const moveUnits = fundUnitsFor(moveReceivedNum, Number(moveNav) || null, moveUnitRule(moveFund))

  const parkedFunds = parkedLines.flatMap((l) => {
    const fund = funds.find((f) => f.id === l.fund_id)
    return fund ? [{ fund, share: l.share }] : []
  })
  const isMultiMove = parkedFunds.length > 1
  const suggestedParts = splitByShares(Math.round(moveReceivedNum), parkedFunds.map((p) => p.share))
  const moveLegs: MoveLeg[] = parkedFunds.map((p, i) => {
    const received = legReceivedOverride[p.fund.id] ?? String(suggestedParts[i] ?? 0)
    const nav = legNavOverride[p.fund.id] ?? String(p.fund.nav)
    return { fund: p.fund, received, nav, units: fundUnitsFor(Number(received) || 0, Number(nav) || null, moveUnitRule(p.fund)) }
  })
  const moveRemainder = splitRemainder(moveReceivedNum, moveLegs.map((l) => Number(l.received) || 0))
  const legsReady = moveRemainder === 0 && moveLegs.every((l) => Number(l.received) > 0 && l.units != null)

  useEffect(() => {
    // Combine needs the deposit's goal scope. When the caller doesn't wire it
    // (goalId omitted), stay in plain renew-only mode and skip the lookup.
    if (goalId === undefined) return
    let cancelled = false
    const [y, mo] = fulfillYm.split('-')
    fetch(`/api/v1/recurring-savings?month=${Number(mo)}&year=${y}`)
      .then((r) => (r.ok ? r.json() : { savings: [] }))
      .then((data: { savings?: Array<{ saving_id: string; name: string; goal_id: string | null; amount_vnd: number; remaining_vnd?: number; fulfilled?: boolean; linked_deposit_tx_id?: string | null }> }) => {
        if (cancelled) return
        const candidates: RecurringLinkCandidate[] = (data.savings ?? [])
          .filter((s) => (s.goal_id ?? null) === (goalId ?? null))
          .map((s) => ({ saving_id: s.saving_id, name: s.name, amount_vnd: s.remaining_vnd ?? s.amount_vnd, fulfilled: !!s.fulfilled, linkedDepositKey: s.linked_deposit_tx_id ?? null }))
        // inv.id is the deposit's transaction_id — the stable key a recurring's
        // linked_deposit_tx_id points at, so the EXPLICIT tier resolves the right one.
        const link = linkedSavingFor(inv.name, candidates, inv.id)
        if (!link) return
        setCombineLink(link)
        setPickedSavingId(link.match?.saving_id ?? null)
      })
      .catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The candidate currently chosen to fold in (explicit pick, else the match).
  const pickedCand: RecurringLinkCandidate | null = combineLink
    ? (pickedSavingId ? combineLink.candidates.find((c) => c.saving_id === pickedSavingId) ?? null : combineLink.match)
    : null
  const linkedAmt = pickedCand ? pickedCand.amount_vnd : 0
  // Combine is offered when there's a recurring to fold in, sibling deposits to
  // merge, OR pooled holdings waiting to be consumed — all settle-and-re-deposit.
  const canCombine = !!combineLink || mergeable.length > 0 || pooledHeld.length > 0

  const iNum = Number(interest) || 0
  const tNum = Number(term) || 0
  // Pass null (not 0) for an empty "new amount" so renewalPrincipal can fall
  // back to the current principal rather than writing 0₫ to the deposit.
  const newAmountNum = newAmount.trim() === '' ? null : Number(newAmount)
  const redepositNum = redeposit.trim() === '' ? 0 : Number(redeposit)
  // In combine mode the re-deposit field holds the BASE (principal + interest +
  // recurring); the merged-in sibling cash is added ON TOP for the new principal.
  // Submit sends the BASE and the per-source received list — the RPC re-sums
  // Σ(received) server-side, so the net-worth invariant can't drift.
  // A move re-deposits nothing: the money buys the fund instead.
  const newPrincipal = mode === 'move' ? 0 : computeNewPrincipal(mode, { principal, iNum, newAmountNum, redepositNum, mergeReceivedTotal, heldReceivedTotal })

  // Suggested re-deposit = principal + interest + this month's recurring, until
  // the user edits it (their bank's actual figure may differ).
  useEffect(() => {
    if (!redepositTouched) setRedeposit(String(principal + iNum + linkedAmt))
  }, [principal, iNum, linkedAmt, redepositTouched])
  // The new cycle is anchored to the OLD maturity date (the closed cycle's end),
  // not today — so an overdue book's next maturity is old-maturity + term, and
  // its accrual restarts from old maturity without skipping the overdue days.
  const baseDate = inv.expiryDate || todayIso()
  // New maturity defaults to old-maturity + term and tracks the term, until the
  // user edits the date field by hand (then we honour their pick).
  const derivedMaturity = addMonths(baseDate, tNum > 0 ? tNum : 0)
  const dateTouched = maturityOverride !== null
  const newMaturity = dateTouched ? maturityOverride : derivedMaturity
  const newMaturityFmt = fmtMaturity(newMaturity, isVi)?.formatted ?? newMaturity
  const payout = principal + iNum
  const payoutValue = payoutOverride ?? String(Math.round(payout))
  const payoutNum = payoutValue.trim() === '' ? 0 : Number(payoutValue)

  const t = maturityResolveStrings(isVi, matured)

  // Guard against writing a zero/empty principal, a non-positive term, clearing
  // the rate (which would drop the deposit out of maturity tracking), or a new
  // maturity that isn't strictly after the old one (a zero/negative-length cycle).
  const rateValid = rate.trim() !== '' && Number(rate) > 0
  const amountValid = mode !== 'change' || (newAmount.trim() !== '' && Number(newAmount) > 0)
  const maturityValid = newMaturity > baseDate
  // A not-yet-matured deposit's new cycle would start on its (future) old maturity
  // date, which the renew route + RPC reject as a future investment_date (they
  // tolerate only +1 day of skew). The bank money isn't freed before maturity
  // anyway, so recording a roll-over early isn't meaningful — the wider reminder
  // window just surfaces it early; the user records the renewal once it matures.
  // Early WITHDRAW (breaking the term) stays allowed — it posts via onWithdraw,
  // not the date-anchored renew path.
  const daysLeft = m?.diffDays ?? 0
  const tooEarlyToRenew = !matured && daysLeft > 1
  const canRenew = tNum > 0 && rateValid && amountValid && newPrincipal > 0 && maturityValid && !tooEarlyToRenew


  // Human-readable reason for a blocked source.
  function blockReasonText(reason: MergeBlockReason | null, gapDays: number | null): string {
    switch (reason) {
      case 'out-of-window': return t.reasonOutOfWindow(gapDays ?? 0)
      case 'different-currency': return t.reasonCurrency
      case 'pledged': return t.reasonPledged
      case 'pledged-anchor': return t.reasonPledgedAnchor
      case 'different-goal': return t.reasonGoal
      default: return t.reasonBlocked
    }
  }

  const showForm = !hasSuccessor && !undecided

  function goalEffectText(): string {
    const stays = goalName
      ? (isVi ? 'không thay đổi.' : 'unchanged.')
      : (isVi ? 'không đổi, tiền vẫn thuộc mục tiêu này.' : 'unchanged, the money stays in it.')
    if (mode === 'move' || mode === 'combine' || (mode === 'withdraw' && canHold && holdChoice === 'hold')) return stays
    const change = Math.round(mode === 'withdraw' ? -payoutNum : newPrincipal - principal - iNum)
    if (change === 0) return stays
    const amount = fmt(Math.abs(change))
    // The withdrawal form that follows asks whether it counts against the goal.
    if (mode === 'withdraw') {
      return isVi ? `giảm ${amount}, trừ khi ở bước sau bạn chọn không tính vào tiến độ.` : `goes down by ${amount}, unless you choose in the next step not to count it.`
    }
    return change < 0
      ? (isVi ? `giảm ${amount} vì số tiền này ra khỏi sổ.` : `goes down by ${amount}, which leaves the deposit.`)
      : (isVi ? `tăng ${amount} từ tiền bạn thêm vào.` : `goes up by ${amount}, the money you add.`)
  }

  const POLICIES: { id: Mode; icon: React.ReactNode; label: string; sub: string }[] = [
    ...(canCombine ? [{
      id: 'combine' as Mode, icon: <Plus size={16} />, label: t.combineLabel,
      sub: combineLink
        ? (combineLink.ambiguous && !pickedCand ? t.combineSubPick : t.combineSub(fmtCompact(linkedAmt, locale)))
        : t.mergeSub,
    }] : []),
    { id: 'principal_interest', icon: <RefreshCw size={16} />, label: isVi ? 'Tái tục gốc + lãi' : 'Renew principal + interest', sub: isVi ? 'Cộng lãi vào gốc cho kỳ mới' : 'Roll interest into the new principal' },
    { id: 'principal_only', icon: <RefreshCw size={16} />, label: isVi ? 'Tái tục chỉ gốc' : 'Renew principal only', sub: isVi ? 'Lãi chuyển ra ngoài (về ví)' : 'Interest paid out to your wallet' },
    { id: 'change', icon: <Pencil size={16} />, label: isVi ? 'Đổi số tiền / kỳ hạn' : 'Change amount / term', sub: isVi ? 'Điều chỉnh gốc hoặc kỳ hạn kỳ mới' : 'Adjust principal or term for the new cycle' },
    ...(canMoveToFund ? [{
      id: 'move' as Mode, icon: <TrendingUp size={16} />,
      label: isVi ? 'Chuyển sang quỹ đầu tư' : 'Move to fund',
      sub: targetFund
        ? (isVi ? `Gốc + lãi mua ${fundLabel(targetFund)}, vẫn thuộc mục tiêu này` : `Principal + interest buys ${fundLabel(targetFund)}, staying in this goal`)
        : (isVi ? 'Gốc + lãi mua quỹ đầu tư, vẫn thuộc mục tiêu này' : 'Principal + interest buys a fund, staying in this goal'),
    }] : []),
    // Withdraw = don't renew. For a book this is a FULL close (every tranche),
    // handed off to the sell sheet via onWithdraw — same as a single deposit.
    { id: 'withdraw' as Mode, icon: <ArrowDownToLine size={16} />, label: isVi ? 'Không tái tục — rút' : 'Don’t renew — withdraw', sub: isVi ? 'Rút toàn bộ số dư' : 'Withdraw the full balance' },
  ]

  // Six options read as a wall; they are three decisions.
  const POLICY_GROUPS: [string, Mode[]][] = [
    [isVi ? 'Tiếp tục gửi' : 'Keep it deposited', ['combine', 'principal_interest', 'principal_only', 'change']],
    [isVi ? 'Chuyển sang đầu tư' : 'Move it to investments', ['move']],
    [isVi ? 'Rút tiền' : 'Take it out', ['withdraw']],
  ]

  // Settle this deposit with "Để dành gộp": post a held withdrawal that closes it
  // (removing its principal from net worth + the bar) but flags the cash for a
  // future merge into the chosen anchor — the overview synthesizes it straight
  // back, so the goal value never dips. No re-deposit happens here.
  async function handleHold() {
    if (!holdAnchor || !(holdReceivedNum > 0)) return
    setSaving(true); setError('')
    try {
      const res = await fetch('/api/v1/investment-transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transaction_type: 'withdrawal',
          asset_type: 'bank',
          goal_id: goalId,
          parent_transaction_id: inv.id,
          investment_date: todayIso(),
          amount_vnd: Math.round(holdReceivedNum),
          // principal_withdrawn is NOT sent: the server derives what the deposit
          // still has and closes exactly that (#588). Sending our own number
          // would offer back the control the RPC exists to take, and ours is the
          // screen's view of the principal — stale if anything moved since load.
          affects_progress: true,
          held_for_merge: true,
          merge_target_goal_id: goalId,
          merge_anchor_inv_id: holdAnchor.id,
        }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        setError(apiErrorText(body.error, isVi) ?? (isVi ? 'Không thể để dành' : 'Could not hold'))
        setSaving(false)
        return
      }
      setHeldDone({ anchorName: holdAnchor.name })
      setTimeout(() => { onRenewed(); onClose() }, SUCCESS_FLASH_MS)
    } catch {
      setError(isVi ? 'Lỗi kết nối' : 'Connection error')
      setSaving(false)
    }
  }

  // The cash the bank actually paid out, defaulting to what the book is worth —
  // principal plus the interest it accrued — which the user confirms or corrects
  // against the slip.
  const successorRecv = mergeRecvStr === '' ? Math.round(mergeValue ?? inv.value) : Number(mergeRecvStr)
  // The sheet also opens in the week BEFORE maturity, as a reminder. The cash is
  // not paid out until the day itself, and the merge refuses a source that has
  // not matured — so offering the button then is offering a certain error.
  const bookMatured = !!inv.expiryDate && inv.expiryDate <= todayIso()
  const mergeReady = successorRecv > 0 && Number(mergeRate) > 0 && bookMatured && !!mergeTranches?.length

  useEffect(() => {
    if (!hasSuccessor) return
    let live = true
    setMergeLoadFailed(false)
    fetch(`/api/v1/investment-transactions/${inv.id}/merge-successor`, { cache: 'no-store' })
      .then((r) => { if (!r.ok) throw new Error('preview failed'); return r.json() })
      .then((res) => {
        if (!live) return
        setMergeTranches(res?.tranches ?? [])
        setMergeValue(typeof res?.projected_value === 'number' ? res.projected_value : null)
        setMergeSuccessorId(typeof res?.successor_id === 'string' ? res.successor_id : null)
      })
      // Failing quietly here leaves the button disabled with nothing said, and a
      // matured book looks impossible to resolve until the sheet is reopened.
      .catch(() => { if (live) setMergeLoadFailed(true) })
    return () => { live = false }
  }, [hasSuccessor, inv.id, mergeReload])

  async function handleMergeIntoSuccessor() {
    if (!(successorRecv > 0) || !(Number(mergeRate) > 0)) {
      setError(isVi ? 'Cần nhập số tiền và lãi suất' : 'Amount and rate are required')
      return
    }
    setSaving(true); setError('')
    try {
      const res = await fetch(`/api/v1/investment-transactions/${inv.id}/merge-successor`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          received_vnd: Math.round(successorRecv),
          interest_rate: Number(mergeRate),
          merge_date: mergeDate,
          // Naming what we saw, and what each held: a top-up or a withdrawal
          // landing while this was open means the cash being confirmed is not
          // the cash the book holds.
          tranche_ids: (mergeTranches ?? []).map((t) => t.transaction_id),
          tranche_principals: (mergeTranches ?? []).map((t) => Math.round(t.effective_principal)),
          // And which book we were told it goes to. Preferring the server's own
          // read over the page prop matters after a book_changed reload, when
          // the prop is the stale one and the preview is not.
          expected_successor_id: mergeSuccessorId ?? inv.successorDepositTxId,
        }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        setError(apiErrorText(body.error, isVi) ?? (isVi ? 'Không gộp được' : 'Could not merge'))
        // The book moved under the confirmation. Showing the error alone leaves
        // the stale figures in place, so every further press resubmits them and
        // gets the same 409 — read the book again instead.
        if (body.code === 'book_changed') setMergeReload((n) => n + 1)
        setSaving(false)
        return
      }
      onRenewed()
      onClose()
    } catch { setError(isVi ? 'Lỗi kết nối' : 'Connection error') } finally { setSaving(false) }
  }

  // Close the deposit and buy the fund with the payout, in one call
  // (move_deposit_to_fund): the goal keeps the money, now in the fund.
  async function handleMove() {
    if (isMultiMove) { await handleMoveMany(); return }
    if (!moveFund || !(moveReceivedNum > 0) || moveUnits == null) return
    setSaving(true); setError('')
    try {
      const res = await fetch(`/api/v1/investment-transactions/${inv.id}/move-to-fund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          received_vnd: Math.round(moveReceivedNum),
          fund_id: moveFund.id,
          units: moveUnits,
          unit_price: Number(moveNav),
          date: todayIso(),
        }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        setError(apiErrorText(body.error, isVi) ?? (isVi ? 'Không chuyển được sang quỹ đầu tư' : 'Could not move to the fund'))
        setSaving(false)
        return
      }
      setMovedDone({ fund: fundLabel(moveFund) })
      setTimeout(() => { onRenewed(); onClose() }, SUCCESS_FLASH_MS)
    } catch {
      setError(isVi ? 'Lỗi kết nối' : 'Connection error')
      setSaving(false)
    }
  }

  // Into every fund the deposit was parked for, in one call
  // (move_deposit_to_funds): one purchase + withdrawal pair per fund.
  async function handleMoveMany() {
    if (!legsReady) return
    setSaving(true); setError('')
    try {
      const res = await fetch(`/api/v1/investment-transactions/${inv.id}/move-to-fund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          legs: moveLegs.map((l) => ({
            fund_id: l.fund.id,
            received_vnd: Math.round(Number(l.received)),
            units: l.units,
            unit_price: Number(l.nav),
          })),
          received_vnd: Math.round(moveReceivedNum),
          date: todayIso(),
        }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        setError(apiErrorText(body.error, isVi) ?? (isVi ? 'Không chuyển được sang quỹ đầu tư' : 'Could not move to the funds'))
        setSaving(false)
        return
      }
      setMovedDone({ fund: moveLegs.map((l) => fundLabel(l.fund)).join(', ') })
      setTimeout(() => { onRenewed(); onClose() }, SUCCESS_FLASH_MS)
    } catch {
      setError(isVi ? 'Lỗi kết nối' : 'Connection error')
      setSaving(false)
    }
  }

  async function handleConfirm() {
    if (mode === 'move') { await handleMove(); return }
    if (mode === 'withdraw') {
      // The hold fork only exists when there's an eligible anchor; default is hold.
      if (canHold && holdChoice === 'hold') { await handleHold(); return }
      // The payout goes with it: the withdraw sheet would otherwise re-estimate
      // the cash and quietly discard what the user just typed here (#705).
      onClose(); setTimeout(() => onWithdraw(payoutNum), 60); return
    }
    if (!canRenew) return
    setSaving(true); setError('')
    try {
      // A book collapses (settle all tranches → one fresh deposit) via the collapse
      // route; a single term deposit rolls forward via /renew. The collapse route
      // values each tranche's interest itself (one TS formula → the per-tranche
      // history snapshots), so — unlike /renew — it takes no interest_earned_vnd.
      // Body construction (per-mode amount, book vs single, merge/held/fulfillment
      // folding) lives in maturityResolveModel — see buildRenewBody's doc for the
      // combine-sends-BASE and book-omits-interest rules.
      const endpoint = renewEndpoint(isBook)
      const res = await fetch(`/api/v1/investment-transactions/${inv.id}/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildRenewBody({
          mode, isBook, newPrincipal, redepositNum, rate, newMaturity, baseDate, iNum,
          pickedCand, markFulfilled, fulfillYm, linkedAmt, selectedSources, mergeRecv,
          destBank, currentBank: inv.bankCode ?? '', selectedHeld, keepBook,
        })),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        setError(apiErrorText(body.error, isVi) ?? (isVi ? 'Không thể tái tục' : 'Could not renew'))
        if (body.code === 'successor_planned') setHandoverBlocked(true)
        setSaving(false)
        return
      }
      setDone({
        newPrincipal: Math.round(newPrincipal), newMaturity,
        sources: mode === 'combine'
          ? [...selectedSources.map((s) => s.name), ...selectedHeld.map((h) => h.name ?? (isVi ? 'Sổ chờ gộp' : 'Held deposit'))]
          : [],
      })
      setTimeout(() => { onRenewed(); onClose() }, SUCCESS_FLASH_MS)
    } catch {
      setError(isVi ? 'Lỗi kết nối' : 'Connection error')
      setSaving(false)
    }
  }

  // ─── Success state ───
  if (done) {
    return (
      <div data-testid="maturity-renewed" style={{ padding: '24px 4px 8px', textAlign: 'center' }}>
        <div style={{ width: 56, height: 56, borderRadius: 28, background: 'var(--c-pos-tint)', color: 'var(--c-pos)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 14px' }}>
          <Check size={26} strokeWidth={2.4} />
        </div>
        <div style={{ fontSize: 15, fontWeight: 700 }}>{t.renewed}</div>
        <div style={{ fontSize: 13, color: 'var(--c-muted)', marginTop: 6, lineHeight: 1.5 }}>
          {t.renewedSub(fmtCompact(done.newPrincipal, locale), newMaturityFmt)}
        </div>
        {done.sources.length > 0 && (
          <div data-testid="maturity-renewed-sources" style={{ marginTop: 10, fontSize: 12, color: 'var(--c-muted)', lineHeight: 1.5 }}>
            {t.mergedSourcesLabel}: {done.sources.join(', ')}
          </div>
        )}
      </div>
    )
  }

  // ─── Moved-to-fund success ───
  if (movedDone) {
    return (
      <div data-testid="maturity-moved" style={{ padding: '24px 4px 8px', textAlign: 'center' }}>
        <div style={{ width: 56, height: 56, borderRadius: 28, background: 'var(--c-pos-tint)', color: 'var(--c-pos)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 14px' }}>
          <Check size={26} strokeWidth={2.4} />
        </div>
        <div style={{ fontSize: 15, fontWeight: 700 }}>{isVi ? `Đã chuyển sang ${movedDone.fund}` : `Moved to ${movedDone.fund}`}</div>
        <div style={{ fontSize: 13, color: 'var(--c-muted)', marginTop: 6, lineHeight: 1.5 }}>
          {isVi ? 'Nhớ sửa số CCQ khi lệnh mua khớp.' : 'Remember to correct the units once the order fills.'}
        </div>
      </div>
    )
  }

  // ─── Settle-with-hold success ───
  if (heldDone) {
    return (
      <div data-testid="maturity-held" style={{ padding: '24px 4px 8px', textAlign: 'center' }}>
        <div style={{ width: 56, height: 56, borderRadius: 28, background: 'var(--c-card-2)', color: 'var(--c-navy)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 14px' }}>
          <PiggyBank size={26} strokeWidth={2.2} />
        </div>
        <div style={{ fontSize: 15, fontWeight: 700 }}>{t.holdDone}</div>
        <div style={{ fontSize: 13, color: 'var(--c-muted)', marginTop: 6, lineHeight: 1.5 }}>
          {t.holdDoneSub(heldDone.anchorName)}
        </div>
      </div>
    )
  }

  const pill = (() => {
    if (state === 'matured') {
      const n = Math.abs(m?.diffDays ?? 0)
      return { text: isVi ? (n === 0 ? 'Đã đáo hạn' : `Quá hạn ${n} ngày`) : (n === 0 ? 'Matured' : `${n}d overdue`), color: 'var(--c-neg)', bg: 'var(--c-neg-tint)' }
    }
    const n = m?.diffDays ?? 0
    return {
      text: isVi
        ? (n === 0 ? 'Đáo hạn hôm nay' : n === 1 ? 'Đáo hạn ngày mai' : `Đáo hạn sau ${n} ngày`)
        : (n === 0 ? 'Matures today' : n === 1 ? 'Matures tomorrow' : `Matures in ${n}d`),
      color: 'var(--c-warn)', bg: 'var(--c-warn-tint)',
    }
  })()

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* Deposit summary */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', background: 'var(--c-card-2)', borderRadius: 12 }}>
        <div style={{ width: 40, height: 40, borderRadius: 10, background: 'var(--c-card)', color: 'var(--c-accent-bank)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--c-line)', flexShrink: 0 }}>
          <Building2 size={18} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{inv.name}</div>
          <div style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
            {fmtCompact(principal, locale)}{inv.interestRate != null ? ` · ${fmtRate(inv.interestRate, isVi)}` : ''}
          </div>
        </div>
        <span style={{ flexShrink: 0, fontSize: 11, fontWeight: 600, padding: '3px 9px', borderRadius: 999, background: pill.bg, color: pill.color }}>{pill.text}</span>
      </div>

      {/* Why this needs a decision */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '11px 13px', background: 'var(--c-warn-tint)', borderRadius: 10 }}>
        <AlertTriangle size={15} color="var(--c-warn)" strokeWidth={2.2} style={{ flexShrink: 0, marginTop: 1 }} />
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--c-warn)', lineHeight: 1.5 }}>{t.why}</p>
      </div>

      {/* The promise, come due. A handed-over book is not renewed — it goes where
          it was promised, carrying the cash the bank actually paid out (#638). */}
      {hasSuccessor && (
        <div data-testid="merge-successor-panel" style={{ display: 'grid', gap: 10, padding: '13px 14px', border: '1px solid var(--c-line)', borderRadius: 12, background: 'var(--c-card)' }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700 }}>{isVi ? 'Gộp vào sổ kế nhiệm' : 'Merge into the successor book'}</div>
            <p style={{ margin: '4px 0 0', fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>
              {isVi
                ? 'Sổ này đã được hẹn gộp vào sổ kế nhiệm khi đáo hạn. Xác nhận số tiền ngân hàng thực trả để ghi vào sổ mới.'
                : 'This book was promised to its successor at maturity. Confirm what the bank actually paid out, and it lands there.'}
            </p>
          </div>
          <div>
            <label style={fieldLabel}>{isVi ? 'Tiền thực nhận (₫)' : 'Cash received (₫)'}</label>
            <input aria-label={isVi ? 'Tiền thực nhận (₫)' : 'Cash received (₫)'} data-testid="merge-received" type="text" inputMode="numeric"
              value={formatIntVN(mergeRecvStr === '' ? String(Math.round(mergeValue ?? inv.value)) : mergeRecvStr)}
              onChange={(e) => setMergeRecvStr(parseIntVN(e.target.value))} style={moneyInput} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={fieldLabel}>{isVi ? 'Lãi suất phần gộp' : 'Rate for this tranche'}</label>
              <input aria-label={isVi ? 'Lãi suất phần gộp' : 'Rate for this tranche'} data-testid="merge-rate" type="text" inputMode="decimal" value={mergeRate}
                onChange={(e) => setMergeRate(e.target.value.replace(/[^0-9.,]/g, '').replace(',', '.'))} style={moneyInput} />
            </div>
            <div>
              <label style={fieldLabel}>{isVi ? 'Ngày gộp' : 'Merge date'}</label>
              <DateInput aria-label={isVi ? 'Ngày gộp' : 'Merge date'} data-testid="merge-date" type="date" value={mergeDate}
                onChange={(e) => setMergeDate(e.target.value)} style={dateInput} />
            </div>
          </div>
          {mergeLoadFailed && (
            <div data-testid="merge-preview-failed" style={{ margin: 0, fontSize: 12, lineHeight: 1.45, color: 'var(--c-neg)' }}>
              {isVi ? 'Không đọc được sổ này.' : "Could not read this book."}
              <button type="button" data-testid="merge-preview-retry" onClick={() => setMergeReload((n) => n + 1)}
                style={{ marginLeft: 6, padding: 0, border: 'none', background: 'none', color: 'var(--c-navy)', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'underline' }}>
                {isVi ? 'Thử lại' : 'Try again'}
              </button>
            </div>
          )}
          {!bookMatured && (
            <p data-testid="merge-not-due" style={{ margin: 0, fontSize: 12, lineHeight: 1.45, color: 'var(--c-muted)' }}>
              {isVi
                ? 'Sổ chưa đến ngày đáo hạn — ngân hàng chưa trả tiền, nên chưa gộp được.'
                : 'This book has not matured yet — the bank has not paid out, so there is nothing to move.'}
            </p>
          )}
          {/* Not dimmed while saving: the button keeps its filled navy so the
              loader stays legible and it reads as "processing", not disabled. */}
          <PendingButton
            pending={saving}
            pendingLabel={isVi ? 'Đang xử lý...' : 'Processing...'}
            data-testid="merge-successor-submit"
            disabled={!mergeReady}
            onClick={handleMergeIntoSuccessor}
            style={{ padding: '11px 0', borderRadius: 10, border: 'none', background: 'var(--c-btn-primary)', color: 'var(--c-btn-ink)', fontSize: 14, fontWeight: 600, cursor: saving ? 'default' : 'pointer', fontFamily: 'inherit', opacity: !mergeReady ? 0.6 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7 }}
          >
            {isVi ? 'Gộp vào sổ kế nhiệm' : 'Merge into the successor'}
          </PendingButton>
        </div>
      )}

      {/* Discoverability nudge: a later-maturing sibling in this goal makes this
          deposit a hold-for-merge candidate. Surfaced up top so the option isn't
          buried; the actual commit lives in the withdraw fork below. */}
      {canHold && holdAnchor && !hasSuccessor && (
        <div data-testid="maturity-hold-nudge" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '11px 13px', background: 'var(--c-card-2)', borderRadius: 10 }}>
          <PiggyBank size={15} color="var(--c-navy)" strokeWidth={2.2} style={{ flexShrink: 0, marginTop: 1 }} />
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--c-ink)', lineHeight: 1.5 }}>
            {t.holdNudge(holdAnchor.name, fmtMaturity(holdAnchor.expiryDate, isVi)?.formatted ?? '')}
          </p>
        </div>
      )}

      {/* Today's rate → the renew-or-move suggestion (single term deposits). */}
      {!hasSuccessor && canMoveToFund && (
        <RenewOrMoveAdvisor
          isVi={isVi} interestAtMaturity={maturityInterest} threshold={threshold}
          currentRate={currentRate} setCurrentRate={setCurrentRate}
          suggestion={suggestion} targetFund={targetFund}
          targetName={isMultiMove ? moveLegs.map((l) => fundLabel(l.fund)).join(', ') : undefined}
        />
      )}

      {/* Decision picker. A promised book has exactly one thing it may do at
          maturity — go where it was promised — and renewing, combining or
          settling it are all refused by the database while the promise stands.
          Offering them would be offering certain errors, so the merge panel
          above replaces this whole flow until the handover is cancelled. */}
      {!hasSuccessor && (
      <div>
        <div style={fieldLabel}>{t.prompt}</div>
        <div style={{ display: 'grid', gap: 8 }}>
          {POLICY_GROUPS.map(([heading, ids]) => {
            const policies = POLICIES.filter((p) => ids.includes(p.id))
            return policies.length > 0 && (
            <div key={heading} role="group" aria-label={heading} style={{ display: 'grid', gap: 8 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-muted)', marginTop: 4 }}>{heading}</div>
            {policies.map((p) => {
            const active = chosen === p.id
            const accent = 'var(--c-navy)'
            const tint = 'var(--c-navy-tint)'
            return (
              <button key={p.id} type="button" aria-pressed={active} data-testid={`maturity-option-${p.id}`} onClick={() => setChosen(p.id)} style={{
                width: '100%', textAlign: 'left', padding: '11px 12px',
                background: active ? tint : 'var(--c-card)',
                border: `1.5px solid ${active ? accent : 'var(--c-line)'}`,
                borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit',
                display: 'flex', alignItems: 'center', gap: 11, transition: 'all 120ms',
              }}>
                <div style={{ width: 34, height: 34, borderRadius: 9, background: active ? 'var(--c-card)' : 'var(--c-card-2)', color: accent, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  {p.icon}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: active ? accent : 'var(--c-ink)' }}>
                    {p.label}
                    {suggested === p.id && <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 600, padding: '1px 7px', borderRadius: 999, background: 'var(--c-card-2)', color: 'var(--c-muted)', whiteSpace: 'nowrap' }}>{isVi ? 'Gợi ý' : 'Suggested'}</span>}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--c-muted)', marginTop: 1, lineHeight: 1.4 }}>{p.sub}</div>
                </div>
                <div style={{ width: 18, height: 18, borderRadius: 9, border: `1.5px solid ${active ? accent : 'var(--c-line-strong)'}`, background: active ? accent : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  {active && <Check size={11} strokeWidth={3} color="var(--c-card)" />}
                </div>
              </button>
            )
          })}
            </div>
            )
          })}
        </div>
      </div>
      )}

      {/* Combine — settle & re-deposit, folding in this month's recurring saving */}
      {showForm && mode === 'combine' && (
        <div data-testid="maturity-combine" style={{ display: 'grid', gap: 12 }}>
          <RecurringRedepositSection
            isVi={isVi}
            combineLink={combineLink} pickedCand={pickedCand} setPickedSavingId={setPickedSavingId}
            interest={interest} setInterest={setInterest}
            principal={principal} iNum={iNum} linkedAmt={linkedAmt}
            redeposit={redeposit} setRedeposit={setRedeposit} setRedepositTouched={setRedepositTouched}
            t={{
              whichRecurring: t.whichRecurring, pickHint: t.pickHint, interestReceived: t.interestReceived,
              toAccount: t.toAccount, principalOut: t.principalOut, recurringThisMonth: t.recurringThisMonth,
              redepositAmount: t.redepositAmount, redepositHint: t.redepositHint,
            }}
          />

          {/* Merge sibling deposits — settle each early, fold the cash into the
              new principal. Hidden for a book (renewed whole) and when none qualify. */}
          {!isBook && mergeable.length > 0 && (
            <MergeSourcesSection
              isVi={isVi}
              mergeableOrdered={mergeableOrdered} classOf={classOf} isSelected={isSelected}
              toggleSource={toggleSource} overrideSource={overrideSource} blockReasonText={blockReasonText}
              isOverridden={isOverridden} mergeRecv={mergeRecv} setReceived={setReceived}
              mergeTotal={mergeTotal} onMergeTotalChange={onMergeTotalChange} isMultiSource={isMultiSource}
              windowDays={windowDays} setWindowDays={setWindowDays}
              selectedSources={selectedSources} mergeReceivedTotal={mergeReceivedTotal}
              mergeSourceCount={mergeSourceCount} mergeBankCount={mergeBankCount}
              t={{
                mergeTitle: t.mergeTitle, mergeTitleMulti: t.mergeTitleMulti, mergeHint: t.mergeHint,
                windowLabel: t.windowLabel, windowHint: t.windowHint,
                mergeReceivedLabel: t.mergeReceivedLabel, mergeTotalLabel: t.mergeTotalLabel, mergeEarly: t.mergeEarly, mergePenalty: t.mergePenalty,
                provenance: t.provenance,
              }}
            />
          )}

          {/* "Ví chờ gộp" — pooled holdings to consume (preselected). Deselecting
              one just leaves it in the pool; restoring the deposit is the holdings
              chip's "Bỏ chờ gộp" action. Shown even with no live siblings. */}
          {!isBook && pooledHeld.length > 0 && (
            <HeldPoolSection pooledHeld={pooledHeld} isHeldSelected={isHeldSelected} setHeldSel={setHeldSel} isVi={isVi}
              t={{ heldSectionTitle: t.heldSectionTitle, heldSectionHint: t.heldSectionHint, heldUnholdHint: t.heldUnholdHint }} />
          )}

          <CombineNewCycleSection
            isVi={isVi}
            term={term} setTerm={setTerm} rate={rate} setRate={setRate}
            newMaturity={newMaturity} newMaturityFmt={newMaturityFmt} baseDate={baseDate}
            setMaturityOverride={setMaturityOverride} dateTouched={dateTouched} maturityValid={maturityValid}
            linkedAmt={linkedAmt} pickedCand={pickedCand} markFulfilled={markFulfilled} setMarkFulfilled={setMarkFulfilled}
            newPrincipal={newPrincipal}
            t={{
              newTerm: t.newTerm, newRate: t.newRate, mo: t.mo, perYr: t.perYr,
              newMaturityLabel: t.newMaturityLabel, resetDate: t.resetDate, maturityTooEarly: t.maturityTooEarly,
              markDeposited: t.markDeposited, newCycle: t.newCycle,
            }}
          />
        </div>
      )}

      {/* Inputs per mode */}
      {showForm && mode === 'move' && isMultiMove && (
        <MultiMoveToFundSection
          isVi={isVi} received={moveReceived} setReceived={setMoveReceived} legs={moveLegs} remainder={moveRemainder}
          setLegReceived={(id, v) => setLegReceivedOverride((o) => ({ ...o, [id]: v }))}
          setLegNav={(id, v) => setLegNavOverride((o) => ({ ...o, [id]: v }))}
        />
      )}
      {showForm && mode === 'move' && !isMultiMove && (
        <MoveToFundSection
          isVi={isVi} funds={funds} fundId={moveFundId} setFundId={(v) => { setMoveFundId(v); setMoveNavOverride(null) }}
          received={moveReceived} setReceived={setMoveReceived}
          nav={moveNav} setNav={setMoveNavOverride} units={moveUnits}
        />
      )}

      {showForm && mode !== 'withdraw' && mode !== 'combine' && mode !== 'move' && (
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {mode === 'change'
              ? <MoneyField label={t.newAmount} value={newAmount} onChange={setNewAmount} testId="maturity-new-amount" />
              : <MoneyField label={t.interestReceived} value={interest} onChange={setInterest} />}
            <div>
              <div style={fieldLabel}>{t.newTerm}</div>
              <div style={{ position: 'relative' }}>
                <input aria-label={t.newTerm} data-testid="maturity-term-input" type="text" inputMode="numeric" value={formatIntVN(term)} onChange={(e) => setTerm(parseIntVN(e.target.value))} style={moneyInput} />
                <span style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', fontSize: 13, color: 'var(--c-muted)', pointerEvents: 'none' }}>{t.mo}</span>
              </div>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: mode === 'change' ? '1fr 1fr' : '1fr', gap: 10 }}>
            <div>
              <div style={fieldLabel}>{t.newRate}</div>
              <div style={{ position: 'relative' }}>
                <DecimalInput aria-label={t.newRate} data-testid="maturity-rate-input" rate value={rate} onChange={setRate} style={moneyInput} />
                <span style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', fontSize: 13, color: 'var(--c-muted)', pointerEvents: 'none' }}>%/{t.perYr}</span>
              </div>
            </div>
            {mode === 'change' && <MoneyField label={t.interestPaidOut} value={interest} onChange={setInterest} />}
          </div>

          {/* New maturity date — defaults to old-maturity + term, follows the term
              until the user edits it, with a reset back to the auto value. */}
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ ...fieldLabel, marginBottom: 0 }}>{t.newMaturityLabel}</span>
              {dateTouched && (
                <button
                  type="button"
                  data-testid="maturity-date-reset"
                  onClick={() => setMaturityOverride(null)}
                  style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-navy)', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 0 }}
                >
                  {t.resetDate}
                </button>
              )}
            </div>
            <DateInput aria-label={t.newMaturityLabel}
              data-testid="maturity-date-input"
              type="date"
              value={newMaturity}
              min={baseDate}
              onChange={(e) => setMaturityOverride(e.target.value)}
              style={dateInput}
            />
            {maturityValid
              ? <p style={{ margin: '6px 0 0', fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.4 }}>{t.maturityHint}</p>
              : <p style={{ margin: '6px 0 0', fontSize: 11, color: 'var(--c-neg)', lineHeight: 1.4 }}>{t.maturityTooEarly}</p>}
          </div>

          {/* Preview */}
          <div style={{ border: '1px solid var(--c-line)', borderRadius: 12, overflow: 'hidden' }}>
            <div style={{ padding: '10px 14px', background: 'var(--c-navy-tint)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--c-navy)' }}>{t.newCycle}</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span data-testid="maturity-new-principal" style={{ fontSize: 16, fontWeight: 700, color: 'var(--c-navy)', fontVariantNumeric: 'tabular-nums' }}>{fmt(newPrincipal)}</span>
                {rate !== '' && <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, background: 'var(--c-card)', color: 'var(--c-navy)' }}>{fmtRate(rate, isVi)}</span>}
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1, background: 'var(--c-line)' }}>
              <div style={{ background: 'var(--c-card)', padding: '9px 12px' }}>
                <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>{t.newMaturityLabel}</div>
                <div data-testid="maturity-new-date" style={{ fontSize: 13, fontWeight: 600, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>{newMaturityFmt}</div>
              </div>
              <div style={{ background: 'var(--c-card)', padding: '9px 12px' }}>
                <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>{mode === 'principal_interest' ? t.interestIn : t.interestOut}</div>
                <div style={{ fontSize: 13, fontWeight: 600, marginTop: 2, color: 'var(--c-pos)', fontVariantNumeric: 'tabular-nums' }}>+{fmtCompact(iNum, locale)}</div>
              </div>
            </div>
          </div>

          <p style={{ margin: 0, fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.4 }}>{t.interestSavedHint}</p>
        </div>
      )}

      {showForm && mode !== 'withdraw' && mode !== 'move' && (
        <PrincipalChange isVi={isVi} from={principal} interest={mode === 'change' ? 0 : iNum} rolled={mode === 'principal_interest' || mode === 'combine'} to={newPrincipal} />
      )}

      {showForm && mode === 'withdraw' && (
        <WithdrawSection
          t={{
            holdForkPrompt: t.holdForkPrompt, holdCardTitle: t.holdCardTitle, holdCardSub: t.holdCardSub,
            cashCardTitle: t.cashCardTitle, cashCardSub: t.cashCardSub,
            holdReceivedLabel: t.holdReceivedLabel, totalPayout: t.totalPayout,
          }}
          canHold={canHold} holdAnchor={holdAnchor}
          holdChoice={holdChoice} setHoldChoice={setHoldChoice}
          holdReceived={holdReceived} setHoldReceived={setHoldReceived}
          payout={payoutValue} setPayout={setPayoutOverride}
        />
      )}

      {showForm && goalId && <GoalEffect isVi={isVi} name={goalName} text={goalEffectText()} />}

      {error && <p style={{ margin: 0, fontSize: 13, color: 'var(--c-neg)' }}>{error}</p>}
      {(handoverBlocked || hasSuccessor) && (
        <PendingButton
          data-testid="cancel-handover-btn"
          pending={saving}
          pendingLabel={isVi ? 'Đang huỷ…' : 'Cancelling…'}
          loaderVariant="muted"
          loaderSize={12}
          onClick={async () => {
            setSaving(true)
            try {
              const res = await fetch(`/api/v1/investment-transactions/${inv.id}/successor`, { method: 'DELETE' })
              if (res.ok) { setHandoverBlocked(false); setHandoverCancelled(true); setError('') }
              else setError(isVi ? 'Không huỷ được bàn giao' : 'Could not cancel the handover')
            } catch { setError(isVi ? 'Lỗi kết nối' : 'Connection error') } finally { setSaving(false) }
          }}
          style={{ alignSelf: 'flex-start', display: 'flex', alignItems: 'center', gap: 5, padding: 0, border: 'none', background: 'none', color: 'var(--c-navy)', fontSize: 13, fontWeight: 600, cursor: saving ? 'default' : 'pointer', fontFamily: 'inherit', textDecoration: 'underline' }}>
          {handoverBlocked
            ? (isVi ? 'Huỷ bàn giao rồi thử lại' : 'Cancel the handover and try again')
            : (isVi ? 'Huỷ bàn giao để xử lý theo cách khác' : 'Cancel the handover to resolve this another way')}
        </PendingButton>
      )}

      {/* Where the new cycle is deposited. Shown for every renewal — a matured
          deposit moving to another bank is the ordinary case, and it used to be
          reachable only after picking a sibling to merge (#640). A book gets the
          same choice: it was hidden here purely because the collapse RPC took no
          bank, which made a missing argument look like a decision. */}
      {showForm && mode !== 'withdraw' && mode !== 'move' && banks.length > 0 && (
        <DestinationBankField
          banks={banks} value={destBank} onChange={setDestBank}
          label={t.destBankLabel} noneLabel={t.destBankNone}
          hint={destBank && destBank !== (inv.bankCode ?? '') ? t.destBankHint : undefined}
        />
      )}

      {/* A renewed book: stay a book (the default), or become a term deposit. */}
      {isBook && showForm && mode !== 'withdraw' && mode !== 'move' && (
        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 9, padding: '10px 12px', background: 'var(--c-navy-tint)', borderRadius: 10, fontSize: 12.5, color: 'var(--c-ink)', lineHeight: 1.4, cursor: 'pointer' }}>
          <input data-testid="maturity-keep-book" type="checkbox" checked={keepBook} onChange={(e) => setKeepBook(e.target.checked)} style={{ accentColor: 'var(--c-navy)', width: 16, height: 16, flexShrink: 0, marginTop: 1 }} />
          <span>
            <span style={{ fontWeight: 600 }}>{t.keepBookLabel}</span>
            <span style={{ display: 'block', color: 'var(--c-muted)', fontSize: 11.5 }}>{t.keepBookHint}</span>
          </span>
        </label>
      )}

      {/* Actions */}
      {!hasSuccessor && tooEarlyToRenew && mode !== 'withdraw' && (
        <p data-testid="maturity-too-early-hint" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.45, color: 'var(--c-muted)' }}>
          {mode === 'move'
            ? (isVi
              ? `Sổ chưa tới hạn (còn ${daysLeft} ngày) — chuyển sang quỹ đầu tư khi đáo hạn, để không mất lãi.`
              : `Not matured yet (${daysLeft} days left) — move it to the fund at maturity, so the interest is not lost.`)
            : isVi
              ? `Sổ chưa tới hạn (còn ${daysLeft} ngày) — ghi nhận tái tục khi đáo hạn. Bạn vẫn có thể rút trước hạn.`
              : `Not matured yet (${daysLeft} days left) — record the renewal at maturity. You can still withdraw early.`}
        </p>
      )}
      {/* Stays in reach: the form is several screens long on a phone. */}
      <div data-testid="maturity-actions" style={{ display: 'flex', gap: 8, position: 'sticky', bottom: 0, zIndex: 1, background: 'var(--c-card)', padding: '12px 0', borderTop: '1px solid var(--c-line)' }}>
        <button type="button" onClick={onClose} className="cn-btn ghost" style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }}>{t.cancel}</button>
        {/* A promised book confirms from the merge panel; this button drives the
            flow that was hidden above, so leaving it would be a button whose
            every outcome is a refusal. */}
        {!hasSuccessor && (() => {
          // Holding posts instead of withdrawing — navy CTA + piggy icon, never the
          // red withdraw button (the money is staying in the goal).
          const holding = mode === 'withdraw' && canHold && holdChoice === 'hold'
          // Saving is deliberately not part of `disabled` here: PendingButton
          // blocks the second click itself, and leaving it out keeps the button
          // at full opacity so the loader stays legible against the fill.
          // Moving is closing the deposit at maturity, so the same "not before
          // maturity" rule renewal follows applies (the RPC enforces it too).
          const canMove = !tooEarlyToRenew && (isMultiMove
            ? legsReady
            : !!moveFund && moveReceivedNum > 0 && moveUnits != null)
          const disabled = undecided || (mode === 'move'
            ? !canMove
            : (mode !== 'withdraw' && !canRenew) || (holding && !(holdReceivedNum > 0)) || (mode === 'withdraw' && !holding && !(payoutNum > 0)))
          return (
            <PendingButton
              pending={saving}
              pendingLabel={isVi ? 'Đang xử lý...' : 'Processing...'}
              // A stable handle for the E2E "the renewal landed" wait. Its label
              // is no longer one: while the request is in flight the button says
              // "Processing…", so matching on the resting name would read as
              // "committed" the instant the click was registered.
              data-testid="maturity-confirm"
              onClick={handleConfirm}
              disabled={disabled}
              icon={mode === 'move' ? <TrendingUp size={14} strokeWidth={2.2} /> : holding ? <PiggyBank size={14} strokeWidth={2.2} /> : mode === 'withdraw' ? <ArrowDownToLine size={14} strokeWidth={2.2} /> : mode === 'combine' ? <Plus size={14} strokeWidth={2.2} /> : <RefreshCw size={14} strokeWidth={2.2} />}
              style={{
                flex: 2, justifyContent: 'center', gap: 7, padding: '10px 14px', borderRadius: 10, border: 'none',
                fontSize: 14, fontWeight: 600, fontFamily: 'inherit',
                cursor: disabled || saving ? 'default' : 'pointer', opacity: disabled ? 0.6 : 1, color: 'var(--c-btn-ink)',
                background: 'var(--c-btn-primary)',
                display: 'flex', alignItems: 'center',
              }}
            >
              {undecided ? (isVi ? 'Chọn một cách ở trên' : 'Choose an option above') : mode === 'move' ? (isVi ? 'Chuyển sang quỹ đầu tư' : 'Move to fund') : holding ? t.holdConfirm : mode === 'withdraw' ? t.confirmWithdraw : mode === 'combine' ? t.confirmCombine : t.confirmRenew}
            </PendingButton>
          )
        })()}
      </div>
    </div>
  )
}

/** What the choice does to the goal this deposit belongs to. */
function GoalEffect({ isVi, name, text }: { isVi: boolean; name?: string; text: string }) {
  return (
    <p data-testid="maturity-goal-effect" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: 'var(--c-ink)' }}>
      <span style={{ fontWeight: 600 }}>{isVi ? 'Mục tiêu: ' : 'Goal: '}{name && `${name} — `}</span>{text}
    </p>
  )
}

/** What happens to the principal, spelled out before it is confirmed. */
function PrincipalChange({ isVi, from, interest, rolled, to }: {
  isVi: boolean; from: number; interest: number; rolled: boolean; to: number
}) {
  const added = Math.round(to - from - (rolled ? interest : 0))
  const rows: [string, string][] = [
    [isVi ? 'Gốc kỳ cũ' : 'Old principal', fmt(from)],
    ...(rolled && interest > 0 ? [[isVi ? 'Lãi nhập gốc' : 'Interest rolled in', `+${fmt(interest)}`] as [string, string]] : []),
    ...(added !== 0 ? [[added > 0 ? (isVi ? 'Thêm vào' : 'Added') : (isVi ? 'Rút bớt' : 'Taken out'), `${added > 0 ? '+' : '−'}${fmt(Math.abs(added))}`] as [string, string]] : []),
    [isVi ? 'Gốc kỳ mới' : 'New principal', fmt(to)],
  ]
  return (
    <dl data-testid="maturity-principal-change" style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', gap: '6px 16px', fontSize: 13, padding: '10px 14px', background: 'var(--c-card-2)', borderRadius: 10 }}>
      {rows.map(([label, value], i) => (
        <Fragment key={label}>
          <dt style={{ color: 'var(--c-muted)' }}>{label}</dt>
          <dd style={{ margin: 0, textAlign: 'right', fontWeight: i === rows.length - 1 ? 700 : 500, fontVariantNumeric: 'tabular-nums' }}>{value}</dd>
        </Fragment>
      ))}
    </dl>
  )
}

// ─── Mobile bottom-sheet wrapper ───────────────────────────────────────────
export function MaturityResolveSheet({
  open, inv, goalId, goalName, siblingDeposits, heldSiblings, isVi, onClose, onRenewed, onWithdraw,
}: {
  open: boolean
  inv: InvRow | null
  goalId?: string | null
  goalName?: string
  siblingDeposits?: InvRow[]
  heldSiblings?: { id: string; name: string | null; amount: number }[]
  isVi: boolean
  onClose: () => void
  onRenewed: () => void
  onWithdraw: (received?: number) => void
}) {
  const [saving, setSaving] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogA11y(dialogRef, open && !!inv, () => { if (!saving) onClose() })
  const keyboard = useKeyboardViewport(open && !!inv)

  if (!open || !inv) return null
  return (
    <div
      style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.2)', zIndex: 170 }}
      // A selection dragged out of the panel releases here; that is not a
      // click-away, and it used to close the sheet mid-edit.
      {...clickAway(onClose)}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={isVi ? 'Xử lý đáo hạn' : 'Handle maturity'}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'absolute', bottom: 0, left: 0, right: 0,
          background: 'var(--c-card)', borderRadius: '16px 16px 0 0',
          padding: '0 0 env(safe-area-inset-bottom,0)', maxHeight: '92dvh', overflowY: 'auto',
          // Above the on-screen keyboard, and a focused field clear of the fixed title and buttons.
          ...(keyboard ? { bottom: 'auto', top: keyboard.top, maxHeight: keyboard.height } : null),
          scrollPadding: '64px 0 84px',
          boxShadow: SHEET_FILL,
          animation: 'slide-up 220ms cubic-bezier(0.2, 0.8, 0.2, 1)',
        }}
      >
        {/* Stays on top: the form is several screens long, and the way out must not
            be a scroll away. */}
        <div data-testid="maturity-sheet-header" style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--c-card)', borderBottom: '1px solid var(--c-line)', padding: '6px 8px 4px 16px' }}>
          <div style={{ width: 36, height: 4, background: 'var(--c-line-strong)', borderRadius: 999, margin: '0 auto' }} />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, letterSpacing: '-0.01em' }}>
              {isVi ? 'Xử lý đáo hạn' : 'Handle maturity'}
            </h2>
            <button type="button" onClick={() => { if (!saving) onClose() }} className="cn-btn ghost" style={{ width: 44, height: 44, padding: 0, justifyContent: 'center' }} aria-label={isVi ? 'Đóng' : 'Close'}><X size={20} /></button>
          </div>
        </div>
        <div style={{ padding: '14px 16px 20px' }}>
          <MaturityResolveBody inv={inv} goalId={goalId} goalName={goalName} siblingDeposits={siblingDeposits} heldSiblings={heldSiblings} isVi={isVi} onClose={onClose} onRenewed={onRenewed} onWithdraw={onWithdraw} onSavingChange={setSaving} />
        </div>
      </div>
    </div>
  )
}

// ─── Desktop modal wrapper ─────────────────────────────────────────────────
export function MaturityResolveModal({
  inv, goalId, goalName, siblingDeposits, heldSiblings, isVi, onClose, onRenewed, onWithdraw,
}: {
  inv: InvRow
  goalId?: string | null
  goalName?: string
  siblingDeposits?: InvRow[]
  heldSiblings?: { id: string; name: string | null; amount: number }[]
  isVi: boolean
  onClose: () => void
  onRenewed: () => void
  onWithdraw: (received?: number) => void
}) {
  const [saving, setSaving] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogA11y(dialogRef, true, () => { if (!saving) onClose() })
  return (
    <div
      // A selection dragged out of the panel releases here; that is not a
      // click-away, and it used to close the sheet mid-edit.
      {...clickAway(onClose)}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.4)', zIndex: 200,
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24,
        animation: 'fade-in 150ms ease', backdropFilter: 'blur(2px)',
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 460, maxHeight: 'calc(100vh - 48px)',
          background: 'var(--c-card)', borderRadius: 16,
          boxShadow: '0 24px 48px rgba(15,23,42,0.18), 0 8px 16px rgba(15,23,42,0.08)',
          display: 'flex', flexDirection: 'column',
          animation: 'modal-in 200ms cubic-bezier(0.2,0.8,0.2,1)', overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 20px 14px', borderBottom: '1px solid var(--c-line)', flexShrink: 0 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>{isVi ? 'Xử lý đáo hạn' : 'Handle maturity'}</h3>
          <button onClick={onClose} className="cn-btn ghost" style={{ ...iconHit }} aria-label={isVi ? 'Đóng' : 'Close'}><X size={18} /></button>
        </div>
        <div style={{ flex: 1, padding: '18px 20px', overflowY: 'auto' }}>
          <MaturityResolveBody inv={inv} goalId={goalId} goalName={goalName} siblingDeposits={siblingDeposits} heldSiblings={heldSiblings} isVi={isVi} onClose={onClose} onRenewed={onRenewed} onWithdraw={onWithdraw} onSavingChange={setSaving} />
        </div>
      </div>
    </div>
  )
}
