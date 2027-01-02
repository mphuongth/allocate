'use client'

import { apiErrorText, isFutureDateError } from '@/lib/apiErrors'
import { Fragment, useState, useEffect, useCallback, useMemo, useRef, useId } from 'react'
import { useTranslations } from 'next-intl'
import { Plus, ClipboardPaste, SlidersHorizontal, Edit2, Trash, ChevronLeft, ChevronRight, X, Calendar, ArrowUpRight, ArrowDownRight, PiggyBank, GitMerge, RefreshCw } from 'lucide-react'
import { iconHit } from './iconHit'
import AmountInput from '@/components/ui/AmountInput'
import DecimalInput from '@/components/ui/DecimalInput'
import { fmt, fmtCompact, fmtNav, fmtUnits } from '@/lib/formatters'
import AddTransactionSheet from './AddTransactionSheet'
import EditSaleSheet from './EditSaleSheet'
import UndoMoveDialog from './UndoMoveDialog'
import LoadError from './LoadError'
import ImportForm from './ImportForm'
import { displayYm, otherPlanYm, ymOf } from '@/lib/planPeriod'
import { ASSET_TYPES, type AssetType, type LedgerTransaction, closedCycleLabel, isClosedCycle, isWithdrawal, mayCarryRecurringLink, txActionLabel, txKind, txPrimaryName, fmtTxDate, renewalLines } from '@/features/dashboard/transactionUtils'
import { toast } from 'sonner'
import { deleteTransaction } from './deleteTransaction'
import { BonusRefundNote } from './BonusFunding'
import { RecordedBalanceDelete, loadRecordedBalance } from './RecordedBalance'
import { recordedProblem, type RecordedBalance } from '@/lib/openingBalances'
import { useDialogMount } from '@/components/ui/useDialogMount'
import DialogShell from '@/components/ui/DialogShell'
import PendingButton from '@/components/ui/PendingButton'
import { AffectsProgressControl } from './goalDetailShared'
import { clearOverviewCache } from '@/features/dashboard/overviewData'
import { SHEET_FILL } from '@/components/ui/sheetFill'
import DateInput from '@/components/ui/DateInput'
import { fmtFundUnits, fundUnitRule } from '@/lib/fundUnits'
import UnitsCheck from './UnitsCheck'

interface Goal { goal_id: string; goal_name: string; completed_at?: string | null }
interface Fund { id: string; name: string; code: string; nav: number; fund_type?: string }

// Asset-type pill colors — match RecentActivityCard.
const ASSET_BADGE: Record<AssetType, string> = {
  fund: 'var(--c-accent-fund)',
  bank: 'var(--c-accent-bank)',
  stock: 'var(--c-accent-stock)',
  gold: 'var(--c-fund-gold)',
}

// How long the delete confirmation waits for the "which savings does this fund?"
// lookup (#655) before giving up on it. Short: the answer is one sentence, and
// the user has already said what they want to do.
const LOOKUP_TIMEOUT_MS = 5_000

const labelStyle: React.CSSProperties = {
  display: 'block', fontSize: 11, fontWeight: 600,
  letterSpacing: '0.06em', textTransform: 'uppercase',
  color: 'var(--c-muted)', marginBottom: 6,
}

// Mobile date filters (#362): WebkitAppearance:none stops iOS Safari from sizing
// the native date control to its intrinsic width (which ignores width:100% and
// clips on the right); maxWidth pins it to the grid cell.
const dateFilterStyle: React.CSSProperties = {
  width: '100%', maxWidth: '100%', minWidth: 0,
  boxSizing: 'border-box', WebkitAppearance: 'none', appearance: 'none',
}

/** Neighbouring rows of the same day; the list already arrives newest first. */
function groupByDate(rows: LedgerTransaction[]): [string, LedgerTransaction[]][] {
  const days: [string, LedgerTransaction[]][] = []
  for (const tx of rows) {
    const last = days.at(-1)
    if (last?.[0] === tx.investment_date) last[1].push(tx)
    else days.push([tx.investment_date, [tx]])
  }
  return days
}

const signedVnd = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}`

interface AppliedFilters { asset_type: string; goal_id: string; from_date: string; to_date: string }
const EMPTY_FILTERS: AppliedFilters = { asset_type: '', goal_id: '', from_date: '', to_date: '' }

const emptyTxForm = {
  asset_type: 'bank',
  investment_date: '',
  amount_vnd: '',
  unit_price: '',
  units: '',
  interest_rate: '',
  expiry_date: '',
  notes: '',
  fund_id: '',
  goal_id: '',
}

// ─── Modal (desktop) / bottom sheet (mobile) shell ──────────────────────────
// Mirrors AddTransactionSheet so every transaction surface shares one chrome.
function Shell({ open, onClose, title, desktop, width = 520, testId, children }: {
  open: boolean
  onClose: () => void
  title: string
  desktop?: boolean
  width?: number
  testId?: string
  children: React.ReactNode
}) {
  const tc = useTranslations('common')
  const mounted = useDialogMount(open)
  // Every dialog in this file goes through here, so the accessible name is
  // derived from the title each one already passes — four overlays, one rule.
  const titleId = useId()
  if (desktop ? !open : !mounted) return null

  const header = (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: desktop ? '18px 20px 14px' : '0 16px 16px', borderBottom: desktop ? '1px solid var(--c-line)' : 'none', flexShrink: 0 }}>
      <h3 id={titleId} style={{ margin: 0, fontSize: desktop ? 16 : 17, fontWeight: desktop ? 700 : 600, letterSpacing: '-0.01em', color: 'var(--c-ink)' }}>{title}</h3>
      <button onClick={onClose} style={{ ...iconHit, border: 'none', background: 'transparent', borderRadius: 8, cursor: 'pointer', color: 'var(--c-muted)' }} aria-label={tc('close')}><X size={18} /></button>
    </div>
  )

  if (desktop) {
    return (
      <DialogShell
        onClose={onClose}
        labelledBy={titleId}
        overlayStyle={{ zIndex: 200, padding: 24, animation: 'fade-in 150ms ease', backdropFilter: 'blur(2px)' }}
        panelStyle={{ width: '100%', maxWidth: width, maxHeight: 'calc(100vh - 48px)', background: 'var(--c-card)', borderRadius: 16, boxShadow: '0 24px 48px rgba(15,23,42,0.18), 0 8px 16px rgba(15,23,42,0.08)', display: 'flex', flexDirection: 'column', animation: 'modal-in 200ms cubic-bezier(0.2,0.8,0.2,1)', overflow: 'hidden' }}
        panelProps={{ 'data-testid': testId }}
      >
          {header}
          <div style={{ flex: 1, padding: '18px 20px', overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain' }}>{children}</div>
      </DialogShell>
    )
  }

  return (
    <DialogShell
      onClose={onClose}
      labelledBy={titleId}
      overlayStyle={{ background: 'rgba(15,23,42,0.45)', zIndex: 100, alignItems: 'flex-end', animation: open ? 'fade-in 180ms ease' : 'fade-out 180ms ease forwards', pointerEvents: open ? 'auto' : 'none' }}
      panelStyle={{ width: '100%', maxWidth: 520, maxHeight: '90dvh', background: 'var(--c-card)', borderTopLeftRadius: 20, borderTopRightRadius: 20, display: 'flex', flexDirection: 'column', overflow: 'hidden', animation: open ? 'slide-up 220ms cubic-bezier(0.2,0.8,0.2,1)' : 'slide-down 180ms ease forwards', boxShadow: `${SHEET_FILL}, 0 -8px 24px rgba(0,0,0,0.12)` }}
      panelProps={{ 'data-testid': testId }}
    >
        <div style={{ width: 36, height: 4, background: 'var(--c-line-strong)', borderRadius: 999, margin: '6px auto 14px', flexShrink: 0 }} />
        {header}
        <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain', touchAction: 'pan-y', padding: '0 16px 24px' }}>{children}</div>
    </DialogShell>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div style={{ minWidth: 0 }}><label style={labelStyle}>{label}</label>{children}</div>
}

interface Props {
  open: boolean
  desktop?: boolean
  locale: string
  onClose: () => void
  onChanged?: () => void
  /** The newest rows, if the page behind already has them: shown until the first answer (#857). */
  preview?: LedgerTransaction[]
  /** Only the rows of one plan line or goal: its own title and query, and no filters. */
  scope?: { title: string; params: Record<string, string>; empty: string } | null
  /** One transaction shown on its own, with its edit and delete, without the list (#862). */
  detail?: LedgerTransaction | null
  onDetailClose?: () => void
}

export default function TransactionLedgerSheet({ open, desktop, locale, onClose, onChanged, preview = [], scope = null, detail: shownDetail = null, onDetailClose: closeShownDetail }: Props) {
  // On a phone a row opens its detail, which is where edit and delete live.
  const [picked, setPicked] = useState<LedgerTransaction | null>(null)
  const detail = shownDetail ?? picked
  const onDetailClose = () => { setPicked(null); closeShownDetail?.() }
  const [filtersOpen, setFiltersOpen] = useState(false)
  const t = useTranslations('transactions')
  const tc = useTranslations('common')
  const td = useTranslations('deleteTransaction')

  const [transactions, setTransactions] = useState<LedgerTransaction[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [funds, setFunds] = useState<Fund[]>([])
  const [total, setTotal] = useState(0)
  // Told by an answer without filters only: null until there is one.
  const [nothingRecorded, setNothingRecorded] = useState<boolean | null>(null)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  // Whether this opening has had an answer. Until then the preview stands in;
  // after it, a reload must not bring back a row that was just deleted.
  const [answered, setAnswered] = useState(false)
  const listSeq = useRef(0)

  const [filters, setFilters] = useState<AppliedFilters>(EMPTY_FILTERS)
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [showAdd, setShowAdd] = useState(false)
  const [editExisting, setEditExisting] = useState<LedgerTransaction | null>(null)
  const [txForm, setTxForm] = useState(emptyTxForm)
  const [editTx, setEditTx] = useState<LedgerTransaction | null>(null)
  const [formMode, setFormMode] = useState<'edit' | null>(null)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  // Correcting a recorded withdrawal (#705). Its own dialog rather than the
  // generic form above: a withdrawal owns only the cash it paid out, the date and
  // the notes. The principal it withdrew, its parent holding and the asset type
  // are the claim the DB invariants measure against that holding, so editing them
  // here would offer a change the table refuses.
  const [wdTx, setWdTx] = useState<LedgerTransaction | null>(null)
  const [saleId, setSaleId] = useState<string | null>(null)
  // affects_progress is the one flag beyond the cash the user may correct (#342):
  // OFF then re-depositing into the same goal counted the money twice on the bar.
  const [wdForm, setWdForm] = useState({ amount_vnd: '', investment_date: '', notes: '', affects_progress: true })
  const [wdError, setWdError] = useState('')
  const [wdSaving, setWdSaving] = useState(false)
  // Where a transaction can be MOVED to, which is not the same list as the one
  // you can filter history by: a completed goal is an archive (#650). The one
  // exception is the goal this very transaction is already filed under — a
  // finished goal's rows stay editable for their notes, and dropping its option
  // left the controlled select showing "No goal" while the form still held (and
  // would re-send) the completed id. It is listed so the screen tells the truth,
  // and disabled so it is a label rather than a destination.
  const goalOptions = useMemo(() => {
    const active = goals.filter((g) => !g.completed_at)
    const own = goals.find((g) => g.goal_id === txForm.goal_id && g.completed_at)
    return own ? [own, ...active] : active
  }, [goals, txForm.goal_id])
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [confirmTx, setConfirmTx] = useState<LedgerTransaction | null>(null)
  // Recurring savings this deposit is funding (#655). Deleting it unlinks them
  // — legal, silent, and the reason the plan quietly stops routing money — so
  // the confirm dialog names them while the user can still back out. Looked up
  // when the dialog opens rather than with the ledger: it is one small request
  // on a rare, deliberate action, not a cost every ledger open pays.
  const [unlinkedByDelete, setUnlinkedByDelete] = useState<string[]>([])
  // The dialog opens the instant the button is pressed, so on a slow lookup the
  // Delete button would be live with nothing beside it — and a warning that
  // arrives after the confirmation is not a warning at all. Delete waits for the
  // lookup to settle; a failed or empty one settles just the same and the delete
  // goes ahead.
  const [lookupPending, setLookupPending] = useState(false)
  // Which lookup the dialog is currently showing. Cancel one dialog, open
  // another, and the first answer can land late — without this it would name the
  // first deposit's savings inside the second one's dialog.
  const lookupSeq = useRef(0)
  // A move between two assets has a question of its own: it is deleted whole.
  const [undoId, setUndoId] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  // Money it took over from the opening balance, which comes back with the deletion.
  const [recorded, setRecorded] = useState<RecordedBalance | null>(null)
  const deleteBlocked = !!recorded && recordedProblem(recorded, null) !== null

  const closeConfirm = useCallback(() => {
    lookupSeq.current += 1
    setConfirmTx(null)
    setUnlinkedByDelete([])
    setRecorded(null)
    setChecking(false)
    setLookupPending(false)
  }, [])

  const askDelete = useCallback(async (tx: LedgerTransaction) => {
    if (tx.moved_to_fund_tx_id) { setUndoId(tx.transaction_id); return }
    const seq = ++lookupSeq.current
    setConfirmTx(tx)
    setUnlinkedByDelete([])
    setRecorded(null)
    // Bought with money moved out of another asset, or on its own? That decides what
    // is asked, so nothing can be confirmed before it is known.
    if (!isWithdrawal(tx)) {
      setChecking(true)
      let paid: boolean | null = null
      let over: RecordedBalance | null = null
      try {
        if (tx.asset_type === 'bank') over = await loadRecordedBalance(tx.transaction_id, AbortSignal.timeout(LOOKUP_TIMEOUT_MS))
        const res = await fetch(`/api/v1/investment-transactions?paid_for=${tx.transaction_id}&limit=1`, { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) })
        if (res.ok) paid = (await res.json()).transactions?.some((r: LedgerTransaction) => r.moved_to_fund_tx_id === tx.transaction_id) ?? false
      } catch { /* told below */ }
      if (seq !== lookupSeq.current) return
      if (paid !== false) {
        closeConfirm()
        if (paid) setUndoId(tx.transaction_id)
        else toast.error(td('network'))
        return
      }
      setRecorded(over)
      setChecking(false)
    }
    // Nothing can be linked to a fund, gold, stock or withdrawal row, so there
    // is no question to ask — and since Delete waits on the answer, asking would
    // charge every unrelated deletion for a warning that can never apply.
    if (!mayCarryRecurringLink(tx)) {
      setLookupPending(false)
      return
    }
    setLookupPending(true)
    try {
      // Bounded, because the button waits on this: a request that never answers
      // would otherwise leave the delete permanently unclickable, which is a
      // worse failure than the missing sentence.
      const res = await fetch('/api/v1/recurring-savings', { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) })
      if (seq !== lookupSeq.current) return
      if (!res.ok) return
      const { savings } = await res.json()
      if (seq !== lookupSeq.current) return
      setUnlinkedByDelete(
        (savings ?? [])
          .filter((s: { linked_deposit_tx_id?: string | null }) => s.linked_deposit_tx_id === tx.transaction_id)
          .map((s: { name: string }) => s.name),
      )
    } catch {
      // Advisory only. A failed lookup must not stand between the user and a
      // delete they asked for — it costs a sentence, not the action.
    } finally {
      if (seq === lookupSeq.current) setLookupPending(false)
    }
  }, [])

  const [showImport, setShowImport] = useState(false)

  const assetLabelOf = useCallback((a?: string | null): string => {
    if (!a) return '—'
    return t(`asset${a.charAt(0).toUpperCase() + a.slice(1)}` as 'assetFund' | 'assetBank' | 'assetStock' | 'assetGold')
  }, [t])

  // `all`, not the default: the ledger is history, and filtering by a goal that
  // has since been finished must keep working (#650). The edit form narrows this
  // list to the active goals below — an archive is not somewhere to move money to.
  const fetchGoals = useCallback(async () => {
    const res = await fetch('/api/v1/savings-goals?status=all')
    const { goals: g } = res.ok ? await res.json() : { goals: [] }
    setGoals(g ?? [])
  }, [])

  const fetchFunds = useCallback(async () => {
    const res = await fetch('/api/funds')
    const data = res.ok ? await res.json() : {}
    setFunds(data.funds ?? [])
  }, [])

  const fetchTransactions = useCallback(async () => {
    const seq = ++listSeq.current
    if (!open) { setAnswered(false); return }
    setLoading(true)
    const params = new URLSearchParams({ page: String(page), include_history: 'true' })
    for (const [k, v] of Object.entries(scope?.params ?? {})) params.set(k, v)
    if (filters.asset_type) params.set('asset_type', filters.asset_type)
    if (filters.from_date) params.set('from_date', filters.from_date)
    if (filters.to_date) params.set('to_date', filters.to_date)
    if (filters.goal_id === 'unassigned') params.set('unassigned', 'true')
    else if (filters.goal_id) params.set('goal_id', filters.goal_id)

    const data = await fetch(`/api/v1/investment-transactions?${params}`)
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
    // Closed, or asked again with other filters: this answers an old question.
    if (seq !== listSeq.current) return
    setTransactions(data?.transactions ?? [])
    setTotal(data?.total ?? 0)
    if (data && !Object.values(filters).some(Boolean)) setNothingRecorded(!data.total)
    setLoadFailed(!data)
    setAnswered(true)
    setLoading(false)
  }, [open, page, filters, scope])

  // Load only while open — avoids fetching for every dashboard render.
  // Both fetchers set their loading flag before awaiting. Opening the ledger is
  // the trigger for the request, and the result can't be derived from anything
  // already rendered, so an effect is the right home even though the rule can't
  // tell this from a state sync.
  const active = open || shownDetail != null
  useEffect(() => { if (active) { fetchGoals(); fetchFunds() } }, [active, fetchGoals, fetchFunds])
  useEffect(() => { fetchTransactions() }, [fetchTransactions])

  // Lock background scroll while the ledger is open. Re-assert when a nested
  // sheet (add/import/edit) closes, since those clear body.overflow on unmount.
  useEffect(() => {
    if (!active) return
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [active, showAdd, editExisting, showImport, formMode, wdTx])

  function setSelectFilter(key: 'asset_type' | 'goal_id', value: string) {
    setFilters((prev) => ({ ...prev, [key]: value }))
    setPage(1)
  }

  function setDateFilter(key: 'from_date' | 'to_date', value: string, setter: (v: string) => void) {
    setter(value)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      setFilters((prev) => ({ ...prev, [key]: value }))
      setPage(1)
    }, 400)
  }

  function resetFilters() {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    setDateFrom('')
    setDateTo('')
    setFilters(EMPTY_FILTERS)
    setPage(1)
  }

  function openEdit(tx: LedgerTransaction) {
    setTxForm({
      asset_type: tx.asset_type ?? 'bank',
      investment_date: tx.investment_date,
      amount_vnd: String(tx.amount_vnd),
      unit_price: tx.unit_price != null ? String(tx.unit_price) : '',
      units: tx.units != null ? String(tx.units) : '',
      interest_rate: tx.interest_rate != null ? String(tx.interest_rate) : '',
      expiry_date: tx.expiry_date ?? '',
      notes: tx.notes ?? '',
      fund_id: tx.fund_id ?? '',
      goal_id: tx.goal_id ?? '',
    })
    setEditTx(tx)
    setFormError('')
    setFormMode('edit')
  }

  function openWithdrawEdit(tx: LedgerTransaction) {
    // Sold by quantity, or paid for another asset: more than one figure to keep in step.
    if (tx.moved_to_fund_tx_id || Number(tx.units_withdrawn) > 0) { setSaleId(tx.transaction_id); return }
    setWdForm({
      amount_vnd: String(tx.amount_vnd),
      investment_date: tx.investment_date,
      notes: tx.notes ?? '',
      affects_progress: tx.affects_progress !== false,
    })
    setWdError('')
    setWdTx(tx)
  }

  async function handleWithdrawSave() {
    if (!wdTx) return
    setWdError('')
    if (!wdForm.amount_vnd || Number(wdForm.amount_vnd) <= 0) { setWdError(t('amountRequired')); return }
    if (!wdForm.investment_date) { setWdError(t('dateRequired')); return }

    setWdSaving(true)
    // Only the fields the dialog shows. The PUT applies exactly what the body
    // names, so omitting the rest leaves the claim columns (principal_withdrawn,
    // units_withdrawn, parent_transaction_id) untouched. The progress flag is
    // shown — and so sent — only for a withdrawal filed under a goal.
    const res = await fetch(`/api/v1/investment-transactions/${wdTx.transaction_id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount_vnd: Number(wdForm.amount_vnd),
        investment_date: wdForm.investment_date,
        notes: wdForm.notes || null,
        ...(wdTx.goal_id ? { affects_progress: wdForm.affects_progress } : {}),
      }),
    })
    if (!res.ok) {
      const { error } = await res.json()
      setWdError(apiErrorText(error, locale === 'vi') ?? tc('error'))
    } else {
      setWdTx(null)
      await fetchTransactions()
      notifyChanged()
    }
    setWdSaving(false)
  }

  // One paste can be a hundred rows; taking a wrong one back must not be a hundred
  // deletes. A row something else already builds on is refused by the server and stays.
  async function undoImport(ids: string[]) {
    let kept = 0
    for (const id of ids) if (!(await deleteTransaction(id)).ok) kept += 1
    if (kept > 0) toast.error(t('importUndoKept', { count: kept }))
    else toast.success(t('importUndone', { count: ids.length }))
    await fetchTransactions()
    notifyChanged()
  }

  function notifyChanged() {
    clearOverviewCache()
    // What the detail shows is the row as it was.
    onDetailClose()
    onChanged?.()
  }

  async function handleSave() {
    setFormError('')
    if (!txForm.amount_vnd || Number(txForm.amount_vnd) <= 0) { setFormError(t('amountRequired')); return }
    if (!txForm.investment_date) { setFormError(t('dateRequired')); return }
    if (txForm.asset_type === 'bank' && txForm.expiry_date && txForm.expiry_date <= txForm.investment_date) {
      setFormError(t('maturityNotAfterDeposit'))
      return
    }

    const payload = {
      asset_type: txForm.asset_type,
      investment_date: txForm.investment_date,
      amount_vnd: Number(txForm.amount_vnd),
      unit_price: txForm.unit_price ? Number(txForm.unit_price) : null,
      units: txForm.units ? Number(txForm.units) : null,
      interest_rate: txForm.interest_rate ? Number(txForm.interest_rate) : null,
      expiry_date: txForm.asset_type === 'bank' ? (txForm.expiry_date || null) : null,
      notes: txForm.notes || null,
      fund_id: txForm.asset_type === 'fund' ? (txForm.fund_id || null) : null,
      goal_id: txForm.goal_id || null,
    }

    setSaving(true)
    const url = editTx
      ? `/api/v1/investment-transactions/${editTx.transaction_id}`
      : '/api/v1/investment-transactions'
    const res = await fetch(url, {
      method: editTx ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!res.ok) {
      const { error } = await res.json()
      setFormError(apiErrorText(error, locale === 'vi') ?? tc('error'))
    } else {
      setFormMode(null)
      await fetchTransactions()
      notifyChanged()
    }
    setSaving(false)
  }

  async function handleDelete(tx: LedgerTransaction) {
    setDeletingId(tx.transaction_id)
    const result = await deleteTransaction(tx.transaction_id)
    if (result.ok) {
      closeConfirm()
      await fetchTransactions()
      notifyChanged()
    } else {
      // Close the dialog and let the toast carry the explanation. Leaving it
      // open would sit there unchanged with no indication of what happened —
      // which is what it did before, for every refusal (#550).
      closeConfirm()
      toast.error(td(result.code))
      // not_found isn't a refusal: the row really is gone (a stale tab, or
      // another surface removed it). Keeping it on screen would leave the user
      // retrying a delete against something that only exists in this render, so
      // adopt the server's view instead.
      if (result.code === 'not_found') {
        await fetchTransactions()
        notifyChanged()
      }
    }
    setDeletingId(null)
  }

  const totalPages = Math.max(1, Math.ceil(total / 20))
  const hasFilters = !!(filters.asset_type || filters.goal_id || filters.from_date || filters.to_date)
  const standIn = loading && !answered && page === 1 && !hasFilters ? preview : []
  const shown = standIn.length > 0 ? standIn : transactions
  // An empty ledger offers its two actions in the empty state, and nowhere else.
  const hasToolbar = !scope && (nothingRecorded === false || hasFilters || loadFailed || standIn.length > 0)

  // Direction is told by the arrow, the word and the sign. Red and green are kept
  // for loss and gain, and a sale is neither. Parked and merged cash is muted.
  const dirMeta = (tx: LedgerTransaction) => {
    const label = txActionLabel(tx, locale === 'vi')
    if (tx.renewal) return { Icon: RefreshCw, color: 'var(--c-muted)', label }
    switch (txKind(tx)) {
      case 'held': return { Icon: PiggyBank, color: 'var(--c-muted)', label }
      case 'consumed': return { Icon: GitMerge, color: 'var(--c-muted)', label }
      case 'withdrawal': return { Icon: ArrowDownRight, color: 'var(--c-flow)', label }
      default: return { Icon: ArrowUpRight, color: 'var(--c-flow)', label }
    }
  }

  // ── Type badge (icon chip + direction label + asset pill) ──
  const TxBadge = ({ tx }: { tx: LedgerTransaction }) => {
    const m = dirMeta(tx)
    const aColor = ASSET_BADGE[tx.asset_type as AssetType] ?? 'var(--c-muted)'
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <span style={{ width: 22, height: 22, borderRadius: 6, background: `color-mix(in srgb, ${m.color} 12%, transparent)`, color: m.color, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <m.Icon size={12} strokeWidth={2.2} />
        </span>
        <span style={{ fontSize: 12, fontWeight: 600, color: m.color }}>{m.label}</span>
        {/* The label names the asset, except for parked and merged cash. */}
        {tx.asset_type && (txKind(tx) === 'held' || txKind(tx) === 'consumed') && (
          <span style={{ fontSize: 11, fontWeight: 600, padding: '1px 6px', borderRadius: 999, color: aColor, background: `color-mix(in srgb, ${aColor} 14%, transparent)` }}>{assetLabelOf(tx.asset_type)}</span>
        )}
        {isClosedCycle(tx) && (
          <span style={{ fontSize: 11, fontWeight: 600, padding: '1px 6px', borderRadius: 999, color: 'var(--c-muted)', background: 'var(--c-card-2)' }}>{closedCycleLabel(locale === 'vi')}</span>
        )}
      </span>
    )
  }

  const goalPill = (tx: LedgerTransaction) => (
    tx.savings_goals?.goal_name
      ? <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, background: 'var(--c-navy-tint)', color: 'var(--c-navy)' }}>{tx.savings_goals.goal_name}</span>
      : <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, background: 'var(--c-card-2)', color: 'var(--c-muted)' }}>{t('noGoal')}</span>
  )

  const amountCell = (tx: LedgerTransaction) => {
    const k = txKind(tx)
    const neg = k === 'withdrawal'
    const held = k === 'held' || k === 'consumed'
    return (
      <span className="tabular" style={{ fontSize: 13, fontWeight: 600, color: held ? 'var(--c-muted)' : 'var(--c-ink)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
        {neg ? '−' : ''}{fmtCompact(tx.amount_vnd, locale)}
      </span>
    )
  }

  // A plain withdrawal gets the narrow received-amount form (#705). A held
  // settlement and a consumed one do not: their cash is a claim on a merge
  // pool that other rows are already measured against.
  const editorOf = (tx: LedgerTransaction) => (
    isClosedCycle(tx) ? null
      : txKind(tx) === 'withdrawal' ? () => openWithdrawEdit(tx)
      : isWithdrawal(tx) ? null
      : tx.asset_type === 'stock' ? () => openEdit(tx)
      : () => setEditExisting(tx)
  )

  // A closed cycle is the record of a renewal: the deposit itself is the live row.
  const rowActions = (tx: LedgerTransaction) => isClosedCycle(tx) ? null : (
    <span style={{ display: 'inline-flex', gap: 2, whiteSpace: 'nowrap' }}>
      {!isWithdrawal(tx) && (
        <button onClick={() => editorOf(tx)?.()} className="cn-btn ghost" style={{ ...iconHit }} aria-label={tc('edit')}><Edit2 size={14} color="var(--c-muted)" /></button>
      )}
      {txKind(tx) === 'withdrawal' && (
        <button data-testid="tx-ledger-withdraw-edit" onClick={() => openWithdrawEdit(tx)} className="cn-btn ghost" style={{ ...iconHit }} aria-label={tc('edit')}><Edit2 size={14} color="var(--c-muted)" /></button>
      )}
      <button data-testid="tx-ledger-delete" onClick={() => askDelete(tx)} className="cn-btn ghost" style={{ ...iconHit }} aria-label={tc('delete')}><Trash size={14} color="var(--c-neg)" /></button>
    </span>
  )

  // A fund's full legal name does not fit a phone row; its code does. The detail
  // still shows the name.
  const shortName = (tx: LedgerTransaction) => (
    funds.find((f) => f.id === tx.fund_id)?.code || txPrimaryName(tx, assetLabelOf(tx.asset_type))
  )
  const filterCount = Object.values(filters).filter(Boolean).length

  // Only what this row has: a deposit has no units, a fund has no maturity.
  const fundKindOf = (tx: LedgerTransaction) => {
    const fund = funds.find((f) => f.id === tx.fund_id)
    return { code: fund?.code, type: fund?.fund_type }
  }
  const unitsOf = (tx: LedgerTransaction) => (isWithdrawal(tx) ? tx.units_withdrawn : tx.units)
  const detailRows = (tx: LedgerTransaction): [string, string][] => {
    const units = unitsOf(tx)
    const rows: [string, string | false][] = [
      [t('colDate'), fmtTxDate(tx.investment_date, locale)],
      [t('countsToward'), !!tx.plan_month && t('planMonth', { month: displayYm(ymOf(tx.plan_month)) })],
      [t('colGoal'), tx.savings_goals?.goal_name ?? t('noGoal')],
      [t(tx.asset_type !== 'fund' ? 'unitPrice' : isWithdrawal(tx) ? 'navAtSale' : 'navAtBuy'), tx.unit_price != null && fmtNav(tx.unit_price)],
      [t(tx.asset_type === 'fund' ? 'unitsFund' : tx.asset_type === 'gold' ? 'unitsGold' : 'unitsStock'), units != null && (tx.asset_type === 'fund' ? fmtFundUnits(units, fundUnitRule(fundKindOf(tx))) : fmtUnits(units))],
      [t('lblStatus'), tx.units_estimated ? t('estimated') : tx.asset_type === 'fund' && units != null && t(isWithdrawal(tx) ? 'saleRecorded' : 'unitsRecorded')],
      [t('fee'), !!tx.fee_vnd && fmt(tx.fee_vnd)],
      [t('tax'), !!tx.tax_vnd && fmt(tx.tax_vnd)],
      [t('principalOut'), isWithdrawal(tx) && tx.principal_withdrawn != null && fmt(tx.principal_withdrawn)],
      [t('gainOut'), isWithdrawal(tx) && tx.principal_withdrawn != null && signedVnd(tx.amount_vnd - tx.principal_withdrawn)],
      [t('goldKind'), tx.gold_kind === 'bar' ? t('goldBar') : tx.gold_kind === 'ring' ? t('goldRing') : tx.gold_kind === 'other' && t('goldOther')],
      [t('moneyWent'), !!tx.moved_to_fund_tx_id && t('movedInside')],
      [t('colInterest'), tx.interest_rate != null && `${tx.interest_rate.toLocaleString('vi-VN')}%`],
      [t('colExpiry'), !!tx.expiry_date && fmtTxDate(tx.expiry_date, locale)],
      [t('interestEarned'), isClosedCycle(tx) && tx.interest_earned_vnd != null && fmt(tx.interest_earned_vnd)],
      [t('previousMaturity'), !!tx.renewal?.fromExpiryDate && fmtTxDate(tx.renewal.fromExpiryDate, locale)],
      ...(tx.renewal ? renewalLines(tx.renewal, tx.amount_vnd, locale === 'vi') : []),
      // For most rows the note is the name already shown on top.
      [t('colNotes'), tx.notes?.trim() !== txPrimaryName(tx, '') && (tx.notes?.trim() || false)],
    ]
    return rows.filter((r): r is [string, string] => !!r[1])
  }

  return (
    <>
      <Shell open={open} onClose={onClose} title={scope?.title ?? t('ledgerTitle')} desktop={desktop} width={880} testId="tx-ledger">
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
          {/* Toolbar */}
          {!hasToolbar ? null : desktop ? (
            /* Desktop: filters left, actions right */
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
              <Field label={t('lblAsset')}>
                <select aria-label={t('lblAsset')} value={filters.asset_type} onChange={(e) => setSelectFilter('asset_type', e.target.value)} className="cn-input" style={{ cursor: 'pointer', padding: '8px 10px' }}>
                  <option value="">{t('filterAll')}</option>
                  {ASSET_TYPES.map((v) => <option key={v} value={v}>{assetLabelOf(v)}</option>)}
                </select>
              </Field>
              <Field label={t('filterGoal')}>
                <select aria-label={t('filterGoal')} value={filters.goal_id} onChange={(e) => setSelectFilter('goal_id', e.target.value)} className="cn-input" style={{ cursor: 'pointer', padding: '8px 10px' }}>
                  <option value="">{t('allGoals')}</option>
                  <option value="unassigned">{t('noGoal')}</option>
                  {goals.map((g) => <option key={g.goal_id} value={g.goal_id}>{g.goal_name}</option>)}
                </select>
              </Field>
              <Field label={t('lblFrom')}>
                <DateInput aria-label={t('lblFrom')} type="date" value={dateFrom} onChange={(e) => setDateFilter('from_date', e.target.value, setDateFrom)} className="cn-input tabular" style={{ padding: '8px 10px' }} />
              </Field>
              <Field label={t('lblTo')}>
                <DateInput aria-label={t('lblTo')} type="date" value={dateTo} onChange={(e) => setDateFilter('to_date', e.target.value, setDateTo)} className="cn-input tabular" style={{ padding: '8px 10px' }} />
              </Field>
              {hasFilters && (
                <button onClick={resetFilters} className="cn-btn" style={{ padding: '8px 12px', fontSize: 12 }}>{tc('reset')}</button>
              )}
              <div style={{ flex: 1 }} />
              <button data-testid="tx-ledger-import" onClick={() => setShowImport(true)} className="cn-btn" style={{ padding: '8px 12px', fontSize: 12 }}>
                <ClipboardPaste size={14} />{t('import')}
              </button>
              <button data-testid="tx-ledger-add" onClick={() => setShowAdd(true)} className="cn-btn primary" style={{ padding: '8px 14px', fontSize: 12 }}>
                <Plus size={14} strokeWidth={2.4} />{t('add')}
              </button>
            </div>
          ) : (
            /* Mobile: actions on top, filters below */
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <button data-testid="tx-ledger-import" onClick={() => setShowImport(true)} className="cn-btn" style={{ flex: 1, minWidth: 0, justifyContent: 'center', fontSize: 12, gap: 5 }}>
                  <ClipboardPaste size={14} />{t('import')}
                </button>
                <button data-testid="tx-ledger-add" onClick={() => setShowAdd(true)} className="cn-btn primary" style={{ flex: 1, minWidth: 0, justifyContent: 'center', fontSize: 12, gap: 5 }}>
                  <Plus size={14} strokeWidth={2.4} />{t('add')}
                </button>
              </div>
              {(total > 0 || hasFilters) && (
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
                  <button
                    type="button" data-testid="tx-ledger-filters" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((o) => !o)}
                    className="cn-btn" style={{ minHeight: 44, justifyContent: 'center', fontSize: 13, color: filterCount > 0 ? 'var(--c-navy)' : undefined }}
                  >
                    <SlidersHorizontal size={15} />{filterCount > 0 ? t('filtersOn', { count: filterCount }) : t('filters')}
                  </button>
                  {filtersOpen && <>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <select value={filters.asset_type} onChange={(e) => setSelectFilter('asset_type', e.target.value)} className="cn-input" style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>
                      <option value="">{t('filterAllAssets')}</option>
                      {ASSET_TYPES.map((v) => <option key={v} value={v}>{assetLabelOf(v)}</option>)}
                    </select>
                    <select value={filters.goal_id} onChange={(e) => setSelectFilter('goal_id', e.target.value)} className="cn-input" style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>
                      <option value="">{t('filterAllGoals')}</option>
                      <option value="unassigned">{t('noGoal')}</option>
                      {goals.map((g) => <option key={g.goal_id} value={g.goal_id}>{g.goal_name}</option>)}
                    </select>
                  </div>
                  {/* iOS quirks (#362): an empty <input type=date> renders fully
                      blank (no placeholder) AND ignores width:100%, sizing to its
                      intrinsic content so it overflows / gets clipped on the right.
                      Fix: visible From/To labels + an overlaid placeholder for the
                      blank empty state + shrinkable minmax(0,1fr) columns and
                      appearance:none/max-width so the control is clamped to its cell. */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 8 }}>
                    <Field label={t('lblFrom')}>
                      <DateInput type="date" value={dateFrom} onChange={(e) => setDateFilter('from_date', e.target.value, setDateFrom)} aria-label={t('lblFrom')} className="cn-input tabular" style={dateFilterStyle} />
                    </Field>
                    <Field label={t('lblTo')}>
                      <DateInput type="date" value={dateTo} onChange={(e) => setDateFilter('to_date', e.target.value, setDateTo)} aria-label={t('lblTo')} className="cn-input tabular" style={dateFilterStyle} />
                    </Field>
                  </div>
                  </>}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('totalCount', { count: total })}</span>
                    {hasFilters && (
                      <button onClick={resetFilters} className="cn-btn ghost" style={{ padding: '4px 8px', fontSize: 11, color: 'var(--c-navy)' }}>{tc('reset')}</button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {loadFailed && !loading ? (
            <LoadError isVI={locale === 'vi'} onRetry={fetchTransactions} />
          ) : loading && standIn.length === 0 ? (
            <div style={{ padding: '40px 16px', textAlign: 'center', fontSize: 13, color: 'var(--c-muted)' }}>{tc('loading')}</div>
          ) : shown.length === 0 && total === 0 && !hasFilters ? (
            /* Empty state */
            <div data-testid="tx-ledger-empty" style={{ padding: '44px 20px', textAlign: 'center', border: '1px dashed var(--c-line-strong)', borderRadius: 14 }}>
              <div style={{ width: 52, height: 52, borderRadius: 26, background: 'var(--c-card-2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14, color: 'var(--c-muted)' }}>
                <Calendar size={24} />
              </div>
              <h3 style={{ margin: 0, fontSize: scope ? 14 : 16, fontWeight: scope ? 500 : 700 }}>{scope?.empty ?? t('empty')}</h3>
              {!scope && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginTop: 18 }}>
                <button data-testid="tx-ledger-add" onClick={() => setShowAdd(true)} className="cn-btn primary" style={{ flex: '1 1 170px', maxWidth: 260, minHeight: 44, justifyContent: 'center' }}><Plus size={15} strokeWidth={2.4} />{t('addTitle')}</button>
                <button data-testid="tx-ledger-import" onClick={() => setShowImport(true)} className="cn-btn" style={{ flex: '1 1 170px', maxWidth: 260, minHeight: 44, justifyContent: 'center' }}><ClipboardPaste size={15} />{t('import')}</button>
              </div>}
            </div>
          ) : (
            <>
              {standIn.length > 0
                ? <div role="status" style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('loadingMore')}</div>
                : desktop && <div style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('totalCount', { count: total })}</div>}

              {desktop ? (
                /* Desktop table */
                <div className="cn-card" style={{ overflow: 'hidden' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ background: 'var(--c-card-2)', borderBottom: '1px solid var(--c-line)' }}>
                        {[t('colDate'), t('colTransaction'), t('lblAsset'), t('colGoal'), t('colAmount'), ''].map((h, i) => (
                          <th key={i} style={{ padding: '9px 14px', textAlign: i >= 4 ? 'right' : 'left', fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-muted)' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((tx, i) => (
                        <tr key={tx.transaction_id} data-testid="tx-ledger-row" style={{ borderBottom: i < shown.length - 1 ? '1px solid var(--c-line)' : 'none' }}>
                          <td className="tabular" style={{ padding: '11px 14px', fontSize: 12, color: 'var(--c-muted)', whiteSpace: 'nowrap' }}>{fmtTxDate(tx.investment_date, locale)}{otherPlanYm(tx) && <div data-testid="plan-month-label" style={{ fontSize: 11 }}>{t('planMonthShort', { month: displayYm(otherPlanYm(tx)) })}</div>}</td>
                          <td style={{ padding: '11px 14px' }}><TxBadge tx={tx} /></td>
                          <td style={{ padding: '11px 14px', fontSize: 13, fontWeight: 500, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            <button type="button" data-testid="tx-ledger-open" onClick={() => setPicked(tx)} title={t('detailTitle')} className="hit-44" style={{ maxWidth: '100%', padding: 0, border: 'none', background: 'none', color: 'inherit', font: 'inherit', textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', cursor: 'pointer', textDecoration: 'underline', textDecorationColor: 'var(--c-line-strong)', textUnderlineOffset: 3 }}>{txPrimaryName(tx, assetLabelOf(tx.asset_type))}</button>
                          </td>
                          <td style={{ padding: '11px 14px' }}>{goalPill(tx)}</td>
                          <td style={{ padding: '11px 14px', textAlign: 'right' }}>{amountCell(tx)}</td>
                          <td style={{ padding: '11px 10px 11px 4px', textAlign: 'right' }}>{rowActions(tx)}</td>
                        </tr>
                      ))}
                      {shown.length === 0 && (
                        <tr><td colSpan={6} style={{ padding: '28px 14px', textAlign: 'center', fontSize: 13, color: 'var(--c-muted)' }}>{t('noMatch')}</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              ) : (
                /* Mobile list: one card per day, each row opening its detail */
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
                  {groupByDate(shown).map(([date, rows]) => (
                    <section key={date} data-testid="tx-ledger-day">
                      <h3 className="tabular" style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 600, color: 'var(--c-muted)' }}>{fmtTxDate(date, locale)}</h3>
                      <div className="cn-card" style={{ overflow: 'hidden' }}>
                        {rows.map((tx, i) => {
                          const m = dirMeta(tx)
                          return (
                            <button
                              key={tx.transaction_id} type="button" data-testid="tx-ledger-row" onClick={() => setPicked(tx)}
                              style={{ width: '100%', minHeight: 56, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', border: 'none', borderTop: i ? '1px solid var(--c-line)' : 'none', background: 'transparent', color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer' }}
                            >
                              <span style={{ width: 32, height: 32, borderRadius: 8, background: `color-mix(in srgb, ${m.color} 12%, transparent)`, color: m.color, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                <m.Icon size={14} strokeWidth={2.2} />
                              </span>
                              <span style={{ flex: 1, minWidth: 0 }}>
                                <span style={{ display: 'block', fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{shortName(tx)}</span>
                                <span style={{ display: 'block', fontSize: 12, color: 'var(--c-muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.label}{isClosedCycle(tx) && ` (${closedCycleLabel(locale === 'vi').toLowerCase()})`} · {tx.savings_goals?.goal_name ?? t('noGoal')}</span>
                                {otherPlanYm(tx) && <span data-testid="plan-month-label" style={{ display: 'block', fontSize: 11, color: 'var(--c-muted)', marginTop: 2 }}>{t('planMonthShort', { month: displayYm(otherPlanYm(tx)) })}</span>}
                              </span>
                              {amountCell(tx)}
                              <ChevronRight size={16} color="var(--c-muted-2)" style={{ flexShrink: 0 }} />
                            </button>
                          )
                        })}
                      </div>
                    </section>
                  ))}
                  {shown.length === 0 && (
                    <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: 13, color: 'var(--c-muted)' }}>{t('noMatch')}</div>
                  )}
                </div>
              )}

              {/* Pagination */}
              {standIn.length === 0 && totalPages > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('page')} {page} / {totalPages}</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} aria-label={t('prevPage')} className="cn-btn" style={{ padding: '6px 10px' }}><ChevronLeft size={14} /></button>
                    <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page === totalPages} aria-label={t('nextPage')} className="cn-btn" style={{ padding: '6px 10px' }}><ChevronRight size={14} /></button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </Shell>

      {/* One transaction on its own, opened from Recent activity. */}
      <Shell open={!!detail} onClose={() => onDetailClose()} title={t('detailTitle')} desktop={desktop} width={420} testId="tx-detail">
        {detail && (
          <div style={{ display: 'grid', gap: 16 }}>
            <div style={{ display: 'grid', gap: 6, justifyItems: 'start' }}>
              <TxBadge tx={detail} />
              <div style={{ fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere' }}>{txPrimaryName(detail, assetLabelOf(detail.asset_type))}</div>
              <div className="tabular" style={{ fontSize: 22, fontWeight: 700 }}>{fmt(detail.amount_vnd)}</div>
            </div>
            <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', gap: '8px 16px', fontSize: 13 }}>
              {detailRows(detail).map(([label, value]) => (
                <Fragment key={label}>
                  <dt style={{ color: 'var(--c-muted)' }}>{label}</dt>
                  <dd className="tabular" style={{ margin: 0, textAlign: 'right', fontWeight: 500, overflowWrap: 'anywhere' }}>{value}</dd>
                </Fragment>
              ))}
            </dl>
            {detail.asset_type === 'fund' && <UnitsCheck units={unitsOf(detail)} fund={fundKindOf(detail)} />}
            {!isClosedCycle(detail) && <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" onClick={() => askDelete(detail)} className="cn-btn" style={{ flex: 1, justifyContent: 'center', color: 'var(--c-neg)' }}><Trash size={14} />{tc('delete')}</button>
              {editorOf(detail) && (
                <button type="button" onClick={() => editorOf(detail)?.()} className="cn-btn primary" style={{ flex: 1, justifyContent: 'center' }}><Edit2 size={14} />{tc('edit')}</button>
              )}
            </div>}
          </div>
        )}
      </Shell>

      {/* Add / edit */}
      <Shell open={!!formMode} onClose={() => setFormMode(null)} title={t('editTitle')} desktop={desktop} width={520}>
        <form onSubmit={(e) => { e.preventDefault(); handleSave() }} style={{ display: 'grid', gap: 14 }}>
          <Field label={t('filterAssetType')}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {ASSET_TYPES.map((v) => {
                const active = txForm.asset_type === v
                return (
                  <button key={v} type="button" onClick={() => setTxForm((f) => ({ ...f, asset_type: v, fund_id: '', unit_price: '', units: '', interest_rate: '', expiry_date: '' }))}
                    style={{ padding: '7px 12px', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', background: active ? 'var(--c-btn-primary)' : 'var(--c-card-2)', color: active ? 'var(--c-btn-ink)' : 'var(--c-muted)', border: `1px solid ${active ? 'var(--c-btn-primary)' : 'var(--c-line)'}`, transition: 'all 120ms' }}>
                    {assetLabelOf(v)}
                  </button>
                )
              })}
            </div>
          </Field>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {txForm.asset_type === 'fund' ? (
              <Field label={t('assetFund')}>
                <select aria-label={t('assetFund')} value={txForm.fund_id} onChange={(e) => setTxForm((f) => ({ ...f, fund_id: e.target.value }))} className="cn-input" style={{ cursor: 'pointer' }}>
                  <option value="">{t('selectFund')}</option>
                  {funds.map((f) => <option key={f.id} value={f.id}>{f.code} - {f.name}</option>)}
                </select>
              </Field>
            ) : <div />}
            <Field label={t('colGoal')}>
              <select aria-label={t('colGoal')} data-testid="ledger-goal-select" value={txForm.goal_id} onChange={(e) => setTxForm((f) => ({ ...f, goal_id: e.target.value }))} className="cn-input" style={{ cursor: 'pointer' }}>
                <option value="">{t('noGoal')}</option>
                {goalOptions.map((g) => <option key={g.goal_id} value={g.goal_id} disabled={!!g.completed_at}>{g.goal_name}</option>)}
              </select>
            </Field>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10 }}>
            <Field label={t('colDate')}>
              <DateInput aria-label={t('colDate')} type="date" value={txForm.investment_date} onChange={(e) => setTxForm((f) => ({ ...f, investment_date: e.target.value }))} className="cn-input tabular" />
              {isFutureDateError(formError) && <p role="alert" style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--c-neg)' }}>{formError}</p>}
            </Field>
            <Field label={t('colAmount')}>
              <AmountInput aria-label={t('colAmount')} value={txForm.amount_vnd} onChange={(raw) => setTxForm((f) => ({ ...f, amount_vnd: raw }))} placeholder="10.000.000" className="cn-input tabular" />
            </Field>
          </div>

          {txForm.asset_type === 'fund' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label={t('navAtBuy')}>
                <DecimalInput aria-label={t('navAtBuy')} value={txForm.unit_price} onChange={(v) => setTxForm((f) => ({ ...f, unit_price: v }))} placeholder="22.215,12" className="cn-input tabular" />
              </Field>
              <Field label={t('unitsFund')}>
                <DecimalInput aria-label={t('unitsFund')} value={txForm.units} onChange={(v) => setTxForm((f) => ({ ...f, units: v }))} placeholder="450,25" className="cn-input tabular" />
              </Field>
            </div>
          )}

          {txForm.asset_type !== 'bank' && txForm.asset_type !== 'fund' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label={t('unitPrice')}>
                <DecimalInput aria-label={t('unitPrice')} value={txForm.unit_price} onChange={(v) => setTxForm((f) => ({ ...f, unit_price: v }))} className="cn-input tabular" />
              </Field>
              <Field label={txForm.asset_type === 'stock' ? t('unitsStock') : t('unitsGold')}>
                <DecimalInput aria-label={txForm.asset_type === 'stock' ? t('unitsStock') : t('unitsGold')} value={txForm.units} onChange={(v) => setTxForm((f) => ({ ...f, units: v }))} className="cn-input tabular" />
              </Field>
            </div>
          )}

          {txForm.asset_type === 'bank' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10 }}>
              <Field label={t('colInterest')}>
                <DecimalInput aria-label={t('colInterest')} rate value={txForm.interest_rate} onChange={(v) => setTxForm((f) => ({ ...f, interest_rate: v }))} placeholder="6,5" className="cn-input tabular" />
              </Field>
              <Field label={t('colExpiry')}>
                <DateInput aria-label={t('colExpiry')} type="date" value={txForm.expiry_date} onChange={(e) => setTxForm((f) => ({ ...f, expiry_date: e.target.value }))} className="cn-input tabular" />
              </Field>
            </div>
          )}

          <Field label={tc('notes')}>
            <textarea aria-label={tc('notes')} value={txForm.notes} onChange={(e) => setTxForm((f) => ({ ...f, notes: e.target.value }))} rows={2} className="cn-input" style={{ resize: 'none' }} />
          </Field>

          {formError && !isFutureDateError(formError) && <p role="alert" style={{ margin: 0, fontSize: 13, color: 'var(--c-neg)' }}>{formError}</p>}

          <div style={{ display: 'flex', gap: 8, marginTop: 2 }}>
            <button type="button" onClick={() => setFormMode(null)} className="cn-btn" style={{ flex: 1, justifyContent: 'center' }}>{tc('cancel')}</button>
            <PendingButton type="submit" pending={saving} pendingLabel={tc('saving')} className="cn-btn primary" style={{ flex: 2, justifyContent: 'center' }}>{tc('save')}</PendingButton>
          </div>
        </form>
      </Shell>

      {/* Correct a recorded withdrawal (#705) */}
      <Shell open={!!wdTx} onClose={() => setWdTx(null)} title={t('editWithdrawTitle')} desktop={desktop} width={420} testId="tx-ledger-withdraw-edit-form">
        <form onSubmit={(e) => { e.preventDefault(); handleWithdrawSave() }} style={{ display: 'grid', gap: 14 }}>
          <Field label={t('receivedAmount')}>
            <AmountInput aria-label={t('receivedAmount')} data-testid="withdraw-received-input" value={wdForm.amount_vnd} onChange={(raw) => setWdForm((f) => ({ ...f, amount_vnd: raw }))} placeholder="10.000.000" className="cn-input tabular" />
          </Field>
          <p style={{ margin: 0, fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.5 }}>{t('editWithdrawHint')}</p>
          <Field label={t('colDate')}>
            <DateInput aria-label={t('colDate')} type="date" value={wdForm.investment_date} onChange={(e) => setWdForm((f) => ({ ...f, investment_date: e.target.value }))} className="cn-input tabular" />
          </Field>
          <Field label={tc('notes')}>
            <textarea aria-label={tc('notes')} value={wdForm.notes} onChange={(e) => setWdForm((f) => ({ ...f, notes: e.target.value }))} rows={2} className="cn-input" style={{ resize: 'none' }} />
          </Field>
          {wdTx?.goal_id && (
            <AffectsProgressControl
              checked={wdForm.affects_progress}
              onChange={(v) => setWdForm((f) => ({ ...f, affects_progress: v }))}
              isVi={locale === 'vi'}
              progressValue={0}
              targetAmount={null}
            />
          )}

          {wdError && <p style={{ margin: 0, fontSize: 13, color: 'var(--c-neg)' }}>{wdError}</p>}

          <div style={{ display: 'flex', gap: 8, marginTop: 2 }}>
            <button type="button" onClick={() => setWdTx(null)} className="cn-btn" style={{ flex: 1, justifyContent: 'center' }}>{tc('cancel')}</button>
            <PendingButton data-testid="withdraw-edit-save" type="submit" pending={wdSaving} pendingLabel={tc('saving')} className="cn-btn primary" style={{ flex: 2, justifyContent: 'center' }}>{tc('save')}</PendingButton>
          </div>
        </form>
      </Shell>

      <EditSaleSheet
        saleId={saleId} desktop={!!desktop} onClose={() => setSaleId(null)}
        onSaved={() => { setSaleId(null); onDetailClose(); fetchTransactions(); notifyChanged() }}
      />

      {/* Import from Excel */}
      <Shell open={showImport} onClose={() => setShowImport(false)} title={t('importModalTitle')} desktop={desktop} width={640}>
        <ImportForm
          funds={funds}
          goals={goals.filter((g) => !g.completed_at)}
          locale={locale}
          desktop={desktop}
          onCancel={() => setShowImport(false)}
          onImported={(ids) => {
            setShowImport(false); fetchTransactions(); notifyChanged()
            if (ids.length > 0) toast.success(t('importedToast', { count: ids.length }), { duration: 15_000, action: { label: t('importUndo'), onClick: () => undoImport(ids) } })
          }}
        />
      </Shell>

      {/* Add / edit — reuses the app's standard transaction modal. Stock rows
          (not supported by that modal) fall back to the inline form above. */}
      <AddTransactionSheet
        open={showAdd || !!editExisting}
        existing={editExisting}
        desktop={desktop}
        onClose={() => { setShowAdd(false); setEditExisting(null) }}
        // Gone rather than saved: reload the ledger instead of reporting a save
        // that never happened (#721).
        onStale={() => { setShowAdd(false); setEditExisting(null); fetchTransactions(); notifyChanged() }}
        onSaved={() => { fetchTransactions(); notifyChanged() }}
      />

      <UndoMoveDialog
        txId={undoId} desktop={!!desktop} onClose={() => setUndoId(null)}
        onDeleted={() => { setUndoId(null); onDetailClose(); fetchTransactions(); notifyChanged() }}
      />

      {/* Delete confirm — token-styled Shell so it stacks above the ledger. */}
      <Shell open={!!confirmTx} onClose={closeConfirm} title={checking ? tc('loading') : t('deleteTitle')} desktop={desktop} width={380}>
        {confirmTx && !checking && (
          <div style={{ display: 'grid', gap: 16 }}>
            <div style={{ fontSize: 13, color: 'var(--c-muted)', lineHeight: 1.5 }}>
              {dirMeta(confirmTx).label} · {txPrimaryName(confirmTx, assetLabelOf(confirmTx.asset_type))} — <span className="tabular">{fmtCompact(confirmTx.amount_vnd, locale)}</span>
            </div>
            {unlinkedByDelete.length > 0 && (
              <div
                data-testid="tx-delete-unlinks-savings"
                style={{ fontSize: 12, lineHeight: 1.5, padding: '8px 10px', borderRadius: 8, background: 'var(--c-warn-tint)', color: 'var(--c-warn)' }}
              >
                {t('deleteUnlinksSavings', { names: unlinkedByDelete.join(', ') })}
              </div>
            )}
            {recorded && <RecordedBalanceDelete recorded={recorded} />}
            {!isWithdrawal(confirmTx) && <BonusRefundNote sourceIds={[confirmTx.transaction_id]} />}
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={closeConfirm} className="cn-btn" style={{ flex: 1, justifyContent: 'center' }}>{tc(deleteBlocked ? 'close' : 'cancel')}</button>
              {!deleteBlocked && <PendingButton
                data-testid="tx-ledger-delete-confirm"
                pending={deletingId === confirmTx.transaction_id || lookupPending}
                pendingLabel={tc('loading')}
                icon={<Trash size={14} />}
                onClick={() => handleDelete(confirmTx)}
                style={{ flex: 2, padding: '10px 14px', background: 'var(--c-neg-fill)', color: '#fff', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
              >
                {tc('delete')}
              </PendingButton>}
            </div>
          </div>
        )}
      </Shell>
    </>
  )
}
