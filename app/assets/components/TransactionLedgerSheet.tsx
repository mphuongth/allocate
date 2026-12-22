'use client'

import { Fragment, useState, useEffect, useCallback, useMemo, useRef, useId } from 'react'
import { useTranslations } from 'next-intl'
import { Plus, Download, Edit2, Trash, ChevronLeft, ChevronRight, X, Calendar, ArrowUpRight, ArrowDownRight, PiggyBank, GitMerge } from 'lucide-react'
import { iconHit } from './iconHit'
import AmountInput from '@/components/ui/AmountInput'
import DecimalInput from '@/components/ui/DecimalInput'
import { fmt, fmtCompact, fmtNav, fmtUnits } from '@/lib/formatters'
import { parseExcelPaste, type ParsedRow } from '@/lib/parseExcelPaste'
import AddTransactionSheet from './AddTransactionSheet'
import LoadError from './LoadError'
import { ASSET_TYPES, type AssetType, type LedgerTransaction, isWithdrawal, mayCarryRecurringLink, txKind, txPrimaryName, fmtTxDate } from './transactionUtils'
import { toast } from 'sonner'
import { deleteTransaction } from './deleteTransaction'
import { useDialogMount } from '@/components/ui/useDialogMount'
import DialogShell from '@/components/ui/DialogShell'
import PendingButton from '@/components/ui/PendingButton'
import { AffectsProgressControl } from './goalDetailShared'
import { clearOverviewCache } from '@/features/dashboard/overviewData'

interface Goal { goal_id: string; goal_name: string; completed_at?: string | null }
interface Fund { id: string; name: string; code: string; nav: number }

// Asset-type pill colors — match RecentActivityCard.
const ASSET_BADGE: Record<AssetType, string> = {
  fund: '#2563eb',
  bank: '#047857',
  stock: '#7c3aed',
  gold: '#b45309',
}

// How long the delete confirmation waits for the "which savings does this fund?"
// lookup (#655) before giving up on it. Short: the answer is one sentence, and
// the user has already said what they want to do.
const LOOKUP_TIMEOUT_MS = 5_000

const labelStyle: React.CSSProperties = {
  display: 'block', fontSize: 10, fontWeight: 600,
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

// iOS Safari shows NOTHING in an empty <input type=date> (no native placeholder),
// so we overlay our own. pointerEvents:none lets taps fall through to the input;
// the .cn-date-empty class blanks Chrome's native "mm/dd/yyyy" so they don't stack.
const datePlaceholderStyle: React.CSSProperties = {
  position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)',
  fontSize: 16, color: 'var(--c-muted)', pointerEvents: 'none',
}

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
  const mounted = useDialogMount(open)
  // Every dialog in this file goes through here, so the accessible name is
  // derived from the title each one already passes — four overlays, one rule.
  const titleId = useId()
  if (desktop ? !open : !mounted) return null

  const header = (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: desktop ? '18px 20px 14px' : '0 16px 16px', borderBottom: desktop ? '1px solid var(--c-line)' : 'none', flexShrink: 0 }}>
      <h3 id={titleId} style={{ margin: 0, fontSize: desktop ? 16 : 17, fontWeight: desktop ? 700 : 600, letterSpacing: '-0.01em', color: 'var(--c-ink)' }}>{title}</h3>
      <button onClick={onClose} style={{ ...iconHit, border: 'none', background: 'transparent', borderRadius: 8, cursor: 'pointer', color: 'var(--c-muted)' }} aria-label="Close"><X size={18} /></button>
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
      panelStyle={{ width: '100%', maxWidth: 520, maxHeight: '90dvh', background: 'var(--c-card)', borderTopLeftRadius: 20, borderTopRightRadius: 20, display: 'flex', flexDirection: 'column', overflow: 'hidden', animation: open ? 'slide-up 220ms cubic-bezier(0.2,0.8,0.2,1)' : 'slide-down 180ms ease forwards', boxShadow: '0 -8px 24px rgba(0,0,0,0.12)' }}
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
  /** One transaction shown on its own, with its edit and delete, without the list (#862). */
  detail?: LedgerTransaction | null
  onDetailClose?: () => void
}

export default function TransactionLedgerSheet({ open, desktop, locale, onClose, onChanged, preview = [], detail = null, onDetailClose }: Props) {
  const t = useTranslations('transactions')
  const tc = useTranslations('common')
  const td = useTranslations('deleteTransaction')

  const [transactions, setTransactions] = useState<LedgerTransaction[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [funds, setFunds] = useState<Fund[]>([])
  const [total, setTotal] = useState(0)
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

  const closeConfirm = useCallback(() => {
    lookupSeq.current += 1
    setConfirmTx(null)
    setUnlinkedByDelete([])
    setLookupPending(false)
  }, [])

  const askDelete = useCallback(async (tx: LedgerTransaction) => {
    const seq = ++lookupSeq.current
    setConfirmTx(tx)
    setUnlinkedByDelete([])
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
  const [importFundId, setImportFundId] = useState('')
  const [importRaw, setImportRaw] = useState('')
  const [importRows, setImportRows] = useState<ParsedRow[]>([])
  const [importing, setImporting] = useState(false)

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
    const params = new URLSearchParams({ page: String(page) })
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
    setLoadFailed(!data)
    setAnswered(true)
    setLoading(false)
  }, [open, page, filters])

  // Load only while open — avoids fetching for every dashboard render.
  // Both fetchers set their loading flag before awaiting. Opening the ledger is
  // the trigger for the request, and the result can't be derived from anything
  // already rendered, so an effect is the right home even though the rule can't
  // tell this from a state sync.
  const active = open || detail != null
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
      setWdError(error ?? tc('error'))
    } else {
      setWdTx(null)
      await fetchTransactions()
      notifyChanged()
    }
    setWdSaving(false)
  }

  function notifyChanged() {
    clearOverviewCache()
    // What the detail shows is the row as it was.
    onDetailClose?.()
    onChanged?.()
  }

  async function handleSave() {
    setFormError('')
    if (!txForm.amount_vnd || Number(txForm.amount_vnd) <= 0) { setFormError(t('amountRequired')); return }
    if (!txForm.investment_date) { setFormError(t('dateRequired')); return }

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
      setFormError(error ?? tc('error'))
    } else {
      setFormMode(null)
      await fetchTransactions()
      notifyChanged()
    }
    setSaving(false)
  }

  function handleImportPaste(raw: string) {
    setImportRaw(raw)
    setImportRows(raw.trim() ? parseExcelPaste(raw) : [])
  }

  async function handleImport() {
    const validRows = importRows.filter((r) => !r.error)
    if (!importFundId || validRows.length === 0) return
    setImporting(true)
    const res = await fetch('/api/v1/investment-transactions/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transactions: validRows.map((r) => ({
          fund_id: importFundId,
          investment_date: r.investment_date,
          amount_vnd: r.amount_vnd,
          unit_price: r.unit_price,
          units: r.units,
        })),
      }),
    })
    setImporting(false)
    if (res.ok) {
      setShowImport(false)
      setImportRaw('')
      setImportRows([])
      setImportFundId('')
      await fetchTransactions()
      notifyChanged()
    }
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

  // Held/merged settlements read neutrally — parked cash, not a red "−" spend.
  const dirMeta = (tx: LedgerTransaction) => {
    switch (txKind(tx)) {
      case 'held': return { Icon: PiggyBank, color: 'var(--c-muted)', label: t('held') }
      case 'consumed': return { Icon: GitMerge, color: 'var(--c-muted)', label: t('merged') }
      case 'withdrawal': return { Icon: ArrowDownRight, color: 'var(--c-neg)', label: t('withdrawal') }
      default: return { Icon: ArrowUpRight, color: 'var(--c-pos)', label: t('investment') }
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
        {tx.asset_type && (
          <span style={{ fontSize: 10, fontWeight: 600, padding: '1px 6px', borderRadius: 999, color: aColor, background: `color-mix(in srgb, ${aColor} 14%, transparent)` }}>{assetLabelOf(tx.asset_type)}</span>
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
      <span className="tabular" style={{ fontSize: 13, fontWeight: 600, color: neg ? 'var(--c-neg)' : held ? 'var(--c-muted)' : 'var(--c-ink)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
        {neg ? '−' : ''}{fmtCompact(tx.amount_vnd)}
      </span>
    )
  }

  // A plain withdrawal gets the narrow received-amount form (#705). A held
  // settlement and a consumed one do not: their cash is a claim on a merge
  // pool that other rows are already measured against.
  const editorOf = (tx: LedgerTransaction) => (
    txKind(tx) === 'withdrawal' ? () => openWithdrawEdit(tx)
      : isWithdrawal(tx) ? null
      : tx.asset_type === 'stock' ? () => openEdit(tx)
      : () => setEditExisting(tx)
  )

  const rowActions = (tx: LedgerTransaction) => (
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

  // Only what this row has: a deposit has no units, a fund has no maturity.
  const detailRows = (tx: LedgerTransaction): [string, string][] => {
    const units = isWithdrawal(tx) ? tx.units_withdrawn : tx.units
    const rows: [string, string | false][] = [
      [t('colDate'), fmtTxDate(tx.investment_date, locale)],
      [t('colGoal'), tx.savings_goals?.goal_name ?? t('noGoal')],
      [tx.asset_type === 'fund' ? t('navAtBuy') : t('unitPrice'), tx.unit_price != null && fmtNav(tx.unit_price)],
      [t(tx.asset_type === 'fund' ? 'unitsFund' : tx.asset_type === 'gold' ? 'unitsGold' : 'unitsStock'), units != null && fmtUnits(units)],
      [t('colInterest'), tx.interest_rate != null && `${tx.interest_rate.toLocaleString('vi-VN')}%`],
      [t('colExpiry'), !!tx.expiry_date && fmtTxDate(tx.expiry_date, locale)],
      // For most rows the note is the name already shown on top.
      [t('colNotes'), tx.notes?.trim() !== txPrimaryName(tx, '') && (tx.notes?.trim() || false)],
    ]
    return rows.filter((r): r is [string, string] => !!r[1])
  }

  return (
    <>
      <Shell open={open} onClose={onClose} title={t('ledgerTitle')} desktop={desktop} width={880} testId="tx-ledger">
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
          {/* Toolbar */}
          {desktop ? (
            /* Desktop: filters left, actions right */
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
              <Field label={t('lblAsset')}>
                <select value={filters.asset_type} onChange={(e) => setSelectFilter('asset_type', e.target.value)} className="cn-input" style={{ cursor: 'pointer', padding: '8px 10px' }}>
                  <option value="">{t('filterAll')}</option>
                  {ASSET_TYPES.map((v) => <option key={v} value={v}>{assetLabelOf(v)}</option>)}
                </select>
              </Field>
              <Field label={t('filterGoal')}>
                <select value={filters.goal_id} onChange={(e) => setSelectFilter('goal_id', e.target.value)} className="cn-input" style={{ cursor: 'pointer', padding: '8px 10px' }}>
                  <option value="">{t('allGoals')}</option>
                  <option value="unassigned">{t('noGoal')}</option>
                  {goals.map((g) => <option key={g.goal_id} value={g.goal_id}>{g.goal_name}</option>)}
                </select>
              </Field>
              <Field label={t('lblFrom')}>
                <input type="date" value={dateFrom} onChange={(e) => setDateFilter('from_date', e.target.value, setDateFrom)} className="cn-input tabular" style={{ padding: '8px 10px' }} />
              </Field>
              <Field label={t('lblTo')}>
                <input type="date" value={dateTo} onChange={(e) => setDateFilter('to_date', e.target.value, setDateTo)} className="cn-input tabular" style={{ padding: '8px 10px' }} />
              </Field>
              {hasFilters && (
                <button onClick={resetFilters} className="cn-btn" style={{ padding: '8px 12px', fontSize: 12 }}>{tc('reset')}</button>
              )}
              <div style={{ flex: 1 }} />
              <button data-testid="tx-ledger-import" onClick={() => { setShowImport(true); setImportRaw(''); setImportRows([]); setImportFundId('') }} className="cn-btn" style={{ padding: '8px 12px', fontSize: 12 }}>
                <Download size={14} />{t('import')}
              </button>
              <button data-testid="tx-ledger-add" onClick={() => setShowAdd(true)} className="cn-btn primary" style={{ padding: '8px 14px', fontSize: 12 }}>
                <Plus size={14} strokeWidth={2.4} />{t('add')}
              </button>
            </div>
          ) : (
            /* Mobile: actions on top, filters below */
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <button data-testid="tx-ledger-import" onClick={() => { setShowImport(true); setImportRaw(''); setImportRows([]); setImportFundId('') }} className="cn-btn" style={{ flex: 1, minWidth: 0, justifyContent: 'center', fontSize: 12, gap: 5 }}>
                  <Download size={14} />{t('import')}
                </button>
                <button data-testid="tx-ledger-add" onClick={() => setShowAdd(true)} className="cn-btn primary" style={{ flex: 1, minWidth: 0, justifyContent: 'center', fontSize: 12, gap: 5 }}>
                  <Plus size={14} strokeWidth={2.4} />{t('add')}
                </button>
              </div>
              {(total > 0 || hasFilters) && (
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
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
                      <div style={{ position: 'relative' }}>
                        <input type="date" value={dateFrom} onChange={(e) => setDateFilter('from_date', e.target.value, setDateFrom)} aria-label={t('lblFrom')} className={`cn-input tabular${dateFrom ? '' : ' cn-date-empty'}`} style={dateFilterStyle} />
                        {!dateFrom && <span aria-hidden style={datePlaceholderStyle}>{t('datePlaceholder')}</span>}
                      </div>
                    </Field>
                    <Field label={t('lblTo')}>
                      <div style={{ position: 'relative' }}>
                        <input type="date" value={dateTo} onChange={(e) => setDateFilter('to_date', e.target.value, setDateTo)} aria-label={t('lblTo')} className={`cn-input tabular${dateTo ? '' : ' cn-date-empty'}`} style={dateFilterStyle} />
                        {!dateTo && <span aria-hidden style={datePlaceholderStyle}>{t('datePlaceholder')}</span>}
                      </div>
                    </Field>
                  </div>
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
            <div style={{ padding: '44px 20px', textAlign: 'center', border: '1px dashed var(--c-line-strong)', borderRadius: 14 }}>
              <div style={{ width: 52, height: 52, borderRadius: 26, background: 'var(--c-card-2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14, color: 'var(--c-muted)' }}>
                <Calendar size={24} />
              </div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>{t('empty')}</h3>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 18 }}>
                <button onClick={() => { setShowImport(true); setImportRaw(''); setImportRows([]); setImportFundId('') }} className="cn-btn"><Download size={15} />{t('importModalTitle')}</button>
                <button onClick={() => setShowAdd(true)} className="cn-btn primary"><Plus size={15} strokeWidth={2.4} />{t('addTitle')}</button>
              </div>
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
                          <th key={i} style={{ padding: '9px 14px', textAlign: i >= 4 ? 'right' : 'left', fontSize: 10, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--c-muted)' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((tx, i) => (
                        <tr key={tx.transaction_id} data-testid="tx-ledger-row" style={{ borderBottom: i < shown.length - 1 ? '1px solid var(--c-line)' : 'none' }}>
                          <td className="tabular" style={{ padding: '11px 14px', fontSize: 12, color: 'var(--c-muted)', whiteSpace: 'nowrap' }}>{fmtTxDate(tx.investment_date, locale)}</td>
                          <td style={{ padding: '11px 14px' }}><TxBadge tx={tx} /></td>
                          <td style={{ padding: '11px 14px', fontSize: 13, fontWeight: 500, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{txPrimaryName(tx, assetLabelOf(tx.asset_type))}</td>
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
                /* Mobile list */
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
                  {shown.map((tx) => {
                    const m = dirMeta(tx)
                    return (
                      <div key={tx.transaction_id} data-testid="tx-ledger-row" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 12, border: '1px solid var(--c-line)', background: 'var(--c-card)' }}>
                        <div style={{ width: 32, height: 32, borderRadius: 8, background: `color-mix(in srgb, ${m.color} 12%, transparent)`, color: m.color, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <m.Icon size={14} strokeWidth={2.2} />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{txPrimaryName(tx, assetLabelOf(tx.asset_type))}</div>
                          <div style={{ fontSize: 10, color: 'var(--c-muted)', marginTop: 2 }}>{m.label} · {tx.savings_goals?.goal_name ?? t('noGoal')} · {fmtTxDate(tx.investment_date, locale)}</div>
                        </div>
                        {amountCell(tx)}
                        {rowActions(tx)}
                      </div>
                    )
                  })}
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
                    <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} className="cn-btn" style={{ padding: '6px 10px' }}><ChevronLeft size={14} /></button>
                    <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page === totalPages} className="cn-btn" style={{ padding: '6px 10px' }}><ChevronRight size={14} /></button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </Shell>

      {/* One transaction on its own, opened from Recent activity. */}
      <Shell open={!!detail} onClose={() => onDetailClose?.()} title={t('detailTitle')} desktop={desktop} width={420} testId="tx-detail">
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
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" onClick={() => askDelete(detail)} className="cn-btn" style={{ flex: 1, justifyContent: 'center', color: 'var(--c-neg)' }}><Trash size={14} />{tc('delete')}</button>
              {editorOf(detail) && (
                <button type="button" onClick={() => editorOf(detail)?.()} className="cn-btn primary" style={{ flex: 1, justifyContent: 'center' }}><Edit2 size={14} />{tc('edit')}</button>
              )}
            </div>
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
                    style={{ padding: '7px 12px', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', background: active ? 'var(--c-btn-primary)' : 'var(--c-card-2)', color: active ? '#fff' : 'var(--c-muted)', border: `1px solid ${active ? 'var(--c-btn-primary)' : 'var(--c-line)'}`, transition: 'all 120ms' }}>
                    {assetLabelOf(v)}
                  </button>
                )
              })}
            </div>
          </Field>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {txForm.asset_type === 'fund' ? (
              <Field label={t('assetFund')}>
                <select value={txForm.fund_id} onChange={(e) => setTxForm((f) => ({ ...f, fund_id: e.target.value }))} className="cn-input" style={{ cursor: 'pointer' }}>
                  <option value="">{t('selectFund')}</option>
                  {funds.map((f) => <option key={f.id} value={f.id}>{f.code} - {f.name}</option>)}
                </select>
              </Field>
            ) : <div />}
            <Field label={t('colGoal')}>
              <select data-testid="ledger-goal-select" value={txForm.goal_id} onChange={(e) => setTxForm((f) => ({ ...f, goal_id: e.target.value }))} className="cn-input" style={{ cursor: 'pointer' }}>
                <option value="">{t('noGoal')}</option>
                {goalOptions.map((g) => <option key={g.goal_id} value={g.goal_id} disabled={!!g.completed_at}>{g.goal_name}</option>)}
              </select>
            </Field>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10 }}>
            <Field label={t('colDate')}>
              <input type="date" value={txForm.investment_date} onChange={(e) => setTxForm((f) => ({ ...f, investment_date: e.target.value }))} className="cn-input tabular" />
            </Field>
            <Field label={t('colAmount')}>
              <AmountInput value={txForm.amount_vnd} onChange={(raw) => setTxForm((f) => ({ ...f, amount_vnd: raw }))} placeholder="10.000.000" className="cn-input tabular" />
            </Field>
          </div>

          {txForm.asset_type === 'fund' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label={t('navAtBuy')}>
                <DecimalInput value={txForm.unit_price} onChange={(v) => setTxForm((f) => ({ ...f, unit_price: v }))} placeholder="22.215,12" className="cn-input tabular" />
              </Field>
              <Field label={t('unitsFund')}>
                <DecimalInput value={txForm.units} onChange={(v) => setTxForm((f) => ({ ...f, units: v }))} placeholder="450,25" className="cn-input tabular" />
              </Field>
            </div>
          )}

          {txForm.asset_type !== 'bank' && txForm.asset_type !== 'fund' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label={t('unitPrice')}>
                <DecimalInput value={txForm.unit_price} onChange={(v) => setTxForm((f) => ({ ...f, unit_price: v }))} className="cn-input tabular" />
              </Field>
              <Field label={txForm.asset_type === 'stock' ? t('unitsStock') : t('unitsGold')}>
                <DecimalInput value={txForm.units} onChange={(v) => setTxForm((f) => ({ ...f, units: v }))} className="cn-input tabular" />
              </Field>
            </div>
          )}

          {txForm.asset_type === 'bank' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10 }}>
              <Field label={t('colInterest')}>
                <DecimalInput rate value={txForm.interest_rate} onChange={(v) => setTxForm((f) => ({ ...f, interest_rate: v }))} placeholder="6,5" className="cn-input tabular" />
              </Field>
              <Field label={t('colExpiry')}>
                <input type="date" value={txForm.expiry_date} onChange={(e) => setTxForm((f) => ({ ...f, expiry_date: e.target.value }))} className="cn-input tabular" />
              </Field>
            </div>
          )}

          <Field label={tc('notes')}>
            <textarea value={txForm.notes} onChange={(e) => setTxForm((f) => ({ ...f, notes: e.target.value }))} rows={2} className="cn-input" style={{ resize: 'none' }} />
          </Field>

          {formError && <p style={{ margin: 0, fontSize: 13, color: 'var(--c-neg)' }}>{formError}</p>}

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
            <AmountInput data-testid="withdraw-received-input" value={wdForm.amount_vnd} onChange={(raw) => setWdForm((f) => ({ ...f, amount_vnd: raw }))} placeholder="10.000.000" className="cn-input tabular" />
          </Field>
          <p style={{ margin: 0, fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.5 }}>{t('editWithdrawHint')}</p>
          <Field label={t('colDate')}>
            <input type="date" value={wdForm.investment_date} onChange={(e) => setWdForm((f) => ({ ...f, investment_date: e.target.value }))} className="cn-input tabular" />
          </Field>
          <Field label={tc('notes')}>
            <textarea value={wdForm.notes} onChange={(e) => setWdForm((f) => ({ ...f, notes: e.target.value }))} rows={2} className="cn-input" style={{ resize: 'none' }} />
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

      {/* Import from Excel */}
      <Shell open={showImport} onClose={() => setShowImport(false)} title={t('importModalTitle')} desktop={desktop} width={640}>
        <div style={{ display: 'grid', gap: 14 }}>
          <Field label={t('assetFund')}>
            <select value={importFundId} onChange={(e) => setImportFundId(e.target.value)} className="cn-input" style={{ cursor: 'pointer' }}>
              <option value="">{t('selectFund')}</option>
              {funds.map((f) => <option key={f.id} value={f.id}>{f.code} - {f.name}</option>)}
            </select>
          </Field>
          <Field label={t('pasteFromExcel')}>
            <div style={{ fontSize: 11, color: 'var(--c-muted)', marginBottom: 6 }}>Tháng | Tiền chuyển | (skip) | NAV | CCQ</div>
            <textarea value={importRaw} onChange={(e) => handleImportPaste(e.target.value)} rows={5} className="cn-input tabular" style={{ resize: 'vertical', fontFamily: 'monospace' }}
              placeholder={'7/2023\t10,000,000\t9,876,543\t23,375.28\t422.52\n8/2023\t10,000,000\t9,876,543\t24,100.00\t409.81'} />
          </Field>

          {importRows.length > 0 && (
            <div>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-muted)', marginBottom: 6 }}>
                {t('importPreview', { valid: importRows.filter((r) => !r.error).length, total: importRows.length })}
              </div>
              <div className="cn-card" style={{ overflow: 'hidden', maxHeight: 220, overflowY: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ background: 'var(--c-card-2)' }}>
                      {[t('colImportDate'), t('colImportAmount'), t('colImportNav'), t('colImportUnits'), ''].map((h, i) => (
                        <th key={i} style={{ padding: '7px 10px', textAlign: i === 0 ? 'left' : 'right', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', color: 'var(--c-muted)', letterSpacing: '0.05em' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {importRows.map((r, i) => (
                      <tr key={i} data-testid="import-preview-row" style={{ borderTop: '1px solid var(--c-line)', background: r.error === 'header' ? 'var(--c-card-2)' : r.error ? 'var(--c-neg-tint)' : 'var(--c-card)' }}>
                        {/* A value that could not be read shows what was pasted instead. A row whose
                            columns can't be told apart shows as one line. */}
                        {r.error === 'header' || r.error === 'tooFewColumns' ? (
                          <td colSpan={4} style={{ padding: '7px 10px', color: 'var(--c-muted)', overflowWrap: 'anywhere' }}>{r.cells.filter(Boolean).join(' | ')}</td>
                        ) : (
                          <>
                            <td style={{ padding: '7px 10px', color: 'var(--c-ink)' }}>{r.investment_date || r.cells[0] || '—'}</td>
                            <td className="tabular" style={{ padding: '7px 10px', textAlign: 'right' }}>{isNaN(r.amount_vnd) ? r.cells[1] || '—' : Math.round(r.amount_vnd).toLocaleString('vi-VN')}</td>
                            <td className="tabular" style={{ padding: '7px 10px', textAlign: 'right' }}>{isNaN(r.unit_price) ? r.cells[3] || '—' : fmtNav(r.unit_price)}</td>
                            <td className="tabular" style={{ padding: '7px 10px', textAlign: 'right' }}>{isNaN(r.units) ? r.cells[4] || '—' : fmtUnits(r.units)}</td>
                          </>
                        )}
                        <td style={{ padding: '7px 10px', textAlign: 'right' }}>{r.error ? <span style={{ color: r.error === 'header' ? 'var(--c-muted)' : 'var(--c-neg)', fontSize: 11 }}>{t(`importError_${r.error}`)}</span> : <span style={{ color: 'var(--c-pos)' }}>✓</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => setShowImport(false)} className="cn-btn" style={{ flex: 1, justifyContent: 'center' }}>{tc('cancel')}</button>
            <PendingButton onClick={handleImport} pending={importing} pendingLabel={t('importing')} className="cn-btn primary" style={{ flex: 2, justifyContent: 'center' }} disabled={!importFundId || importRows.filter((r) => !r.error).length === 0}>
              {t('importCount', { count: importRows.filter((r) => !r.error).length })}
            </PendingButton>
          </div>
        </div>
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

      {/* Delete confirm — token-styled Shell so it stacks above the ledger. */}
      <Shell open={!!confirmTx} onClose={closeConfirm} title={t('deleteTitle')} desktop={desktop} width={380}>
        {confirmTx && (
          <div style={{ display: 'grid', gap: 16 }}>
            <div style={{ fontSize: 13, color: 'var(--c-muted)', lineHeight: 1.5 }}>
              {dirMeta(confirmTx).label} · {txPrimaryName(confirmTx, assetLabelOf(confirmTx.asset_type))} — <span className="tabular">{fmtCompact(confirmTx.amount_vnd)}</span>
            </div>
            {unlinkedByDelete.length > 0 && (
              <div
                data-testid="tx-delete-unlinks-savings"
                style={{ fontSize: 12, lineHeight: 1.5, padding: '8px 10px', borderRadius: 8, background: 'var(--c-warn-tint)', color: 'var(--c-warn)' }}
              >
                {t('deleteUnlinksSavings', { names: unlinkedByDelete.join(', ') })}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={closeConfirm} className="cn-btn" style={{ flex: 1, justifyContent: 'center' }}>{tc('cancel')}</button>
              <PendingButton
                data-testid="tx-ledger-delete-confirm"
                pending={deletingId === confirmTx.transaction_id || lookupPending}
                pendingLabel={tc('loading')}
                icon={<Trash size={14} />}
                onClick={() => handleDelete(confirmTx)}
                style={{ flex: 2, padding: '10px 14px', background: 'var(--c-neg)', color: '#fff', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
              >
                {tc('delete')}
              </PendingButton>
            </div>
          </div>
        )}
      </Shell>
    </>
  )
}
