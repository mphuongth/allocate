'use client'

import { useRef, useState, useEffect, useId } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Building, Coins, TrendingUp, X } from 'lucide-react'
import { iconHit } from './iconHit'
import { fmt, fmtHoldingUnits, fmtRate } from '@/lib/formatters'
import { todayIso } from '@/lib/dates'
import { apiErrorText } from '@/lib/apiErrors'
import { AffectsProgressControl } from './goalDetailShared'
import { useDialogMount, useResetOnOpen } from '@/components/ui/useDialogMount'
import { useKeyboardViewport } from '@/components/ui/useKeyboardViewport'
import type { SellItem } from '@/features/dashboard/contracts'
export type { SellItem } from '@/features/dashboard/contracts'
import { clickAway } from '@/components/ui/clickAway'
import { useDialogA11y } from '@/components/ui/useDialogA11y'
import { SHEET_FILL } from '@/components/ui/sheetFill'
import { FormErrorProvider, type TxField } from './formFieldError'
import { fundTitle } from './holdings'
import { MoneyDestination, SaleFields, saleMessage, saleSummary, useSale } from './SaleForm'
import { isBankLike, principalOf } from './saleModel'
import { savedToast } from './savedToast'
import { DateAndNote, TradeFooter } from './tradeUi'

interface Props {
  item: SellItem | null
  open: boolean
  context: 'unallocated' | 'goal'
  // When withdrawing from a goal, link the withdrawal to that goal so the
  // goal-detail fetch (filtered by goal_id) returns it and the holding is
  // valued net of the withdrawal (issue #261).
  goalId?: string
  // Goal value & target drive the "count toward goal progress" preview. Only
  // used in the 'goal' context.
  // The goal bar's numerator (progressValue), NOT net worth — see AffectsProgressControl.
  goalProgressValue?: number
  goalTargetAmount?: number | null
  onClose: () => void
  onSuccess: () => void
  // Cash the user already stated at the maturity sheet ("Tổng nhận về", #705).
  // Present only when this sheet was opened by closing a matured deposit, and it
  // means the whole book goes: the principal opens in full and the interest is
  // what is above it. They can still change both here.
  receivedPrefill?: number | null
  // Desktop renders a centered modal dialog; mobile keeps the bottom sheet.
  desktop?: boolean
}

const TYPE_ICON = { fund: TrendingUp, bank: Building, gold: Coins, stock: TrendingUp } as const
const TYPE_COLOR = { fund: 'var(--c-accent-fund)', bank: 'var(--c-accent-bank)', gold: 'var(--c-fund-gold)', stock: 'var(--c-accent-stock)' } as const

export function SellWithdrawSheet({ item, open, context, goalId, goalProgressValue, goalTargetAmount, onClose, onSuccess, receivedPrefill, desktop }: Props) {
  const isVI = useLocale() === 'vi'
  const t = useTranslations('addTx')
  const tc = useTranslations('common')
  const idPrefix = useId()

  const [date, setDate] = useState(todayIso())
  const [note, setNote] = useState('')
  const sale = useSale(item, date, receivedPrefill)
  const [saving, setSaving] = useState(false)
  const submitting = useRef(false)
  const [error, setError] = useState<{ field: TxField | null; message: string; dest?: boolean } | null>(null)
  const [confirmingAll, setConfirmingAll] = useState(false)
  const [affectsProgress, setAffectsProgress] = useState(true)
  const mounted = useDialogMount(open)
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogA11y(dialogRef, open, () => { if (!saving) onClose() })
  const keyboard = useKeyboardViewport(open && !desktop)

  // A payout stated at maturity starts the form as well, and may arrive with it.
  useResetOnOpen(open, () => {
    sale.start(item, receivedPrefill)
    setDate(todayIso())
    setNote('')
    setSaving(false)
    setError(null)
    setConfirmingAll(false)
    setAffectsProgress(true)
  }, receivedPrefill)

  // Gold's reference price can arrive after the sheet is open; what was typed stays.
  const goldPrice = item?.type === 'gold' && item.navPerUnit ? String(Math.round(item.navPerUnit)) : ''
  useResetOnOpen(open, () => {
    if (goldPrice && sale.state.goldPrice === '') sale.patch({ goldPrice })
  }, goldPrice)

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

  if (!mounted) return null

  const isBank = !!item && isBankLike(item)
  const fromGoal = context === 'goal' ? goalId ?? null : null
  const { problem, view } = sale

  async function handleConfirm() {
    if (!item || submitting.current) return
    setError(null)
    if (problem) { setError({ field: problem.field, message: saleMessage(problem, item, t, isVI), dest: problem.dest }); return }
    if (view?.isAll && !confirmingAll) { setConfirmingAll(true); return }
    submitting.current = true
    setSaving(true)
    try {
      const { url, body } = sale.request({ note, goalId: fromGoal, affectsProgress: context === 'goal' ? affectsProgress : true })
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const saved = await res.json().catch(() => null)
      if (!res.ok) {
        setConfirmingAll(false)
        setError({ field: null, message: saved?.code === 'transfer_refused' ? t('transferRefused') : apiErrorText(saved?.error, isVI) ?? saved?.error ?? tc('error') })
        return
      }
      onSuccess()
      onClose()
      savedToast(t, saved, onSuccess)
    } catch {
      setConfirmingAll(false)
      setError({ field: null, message: tc('error') })
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  const title = t(item?.type === 'fund' ? 'titleSellFund' : item?.type === 'gold' ? 'titleSellGold' : item?.type === 'stock' ? 'titleSellOther' : 'titleWithdraw')
  const Icon = item ? TYPE_ICON[item.type] : TrendingUp
  // What is already wrong is said at once; what is only missing waits for the save.
  const shown = error ?? (item && problem?.live ? { field: problem.field, message: saleMessage(problem, item, t, isVI), dest: problem.dest } : null)
  const here = shown && !shown.dest ? shown : null
  const summary = saleSummary(sale, t, isVI)
  const settle = () => { if (error) setError(null); setConfirmingAll(false) }

  return (
    <div
      data-testid="sell-sheet"
      // A selection dragged out of the panel releases here; that is not a
      // click-away, and it used to close the sheet mid-edit.
      {...clickAway(onClose)}
      style={{
        position: 'fixed', inset: 0,
        background: desktop ? 'rgba(15, 23, 42, 0.4)' : 'rgba(15, 23, 42, 0.2)',
        zIndex: desktop ? 200 : 100,
        display: 'flex', alignItems: desktop ? 'center' : 'flex-end', justifyContent: 'center',
        padding: desktop ? 24 : 0,
        backdropFilter: desktop ? 'blur(2px)' : undefined,
        animation: open ? 'fade-in 180ms ease' : 'fade-out 180ms ease forwards',
        pointerEvents: open ? 'auto' : 'none',
        ...(keyboard ? { inset: `${keyboard.top}px 0 auto 0`, height: keyboard.height } : null),
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${idPrefix}-title`}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: desktop ? 560 : 480, maxHeight: desktop ? 'calc(100vh - 48px)' : keyboard ? '100%' : '90dvh',
          background: 'var(--c-card)', overflow: 'hidden',
          borderRadius: desktop ? 20 : '20px 20px 0 0',
          display: 'flex', flexDirection: 'column',
          animation: open
            ? (desktop ? 'modal-in 200ms cubic-bezier(0.2,0.8,0.2,1)' : 'slide-up 220ms cubic-bezier(0.2, 0.8, 0.2, 1)')
            : (desktop ? 'fade-out 150ms ease forwards' : 'slide-down 180ms ease forwards'),
          boxShadow: desktop
            ? '0 24px 48px rgba(15,23,42,0.18), 0 8px 16px rgba(15,23,42,0.08)'
            : `${SHEET_FILL}, 0 -8px 24px rgba(0,0,0,0.12)`,
        }}
      >
        {/* Drag handle — mobile bottom-sheet affordance only */}
        {!desktop && <div style={{ width: 36, height: 4, background: 'var(--c-line-strong)', borderRadius: 999, margin: '6px auto 14px', flexShrink: 0 }} />}

        {/* Header — pinned, sits outside the scrollable body */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: desktop ? '18px 20px 14px' : '0 16px 16px', borderBottom: desktop ? '1px solid var(--c-line)' : undefined, flexShrink: 0 }}>
          <h3 id={`${idPrefix}-title`} style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>{title}</h3>
          <button onClick={onClose} aria-label={isVI ? 'Đóng' : 'Close'} style={{ ...iconHit, border: 'none', background: 'transparent', borderRadius: 8, cursor: 'pointer', color: 'var(--c-muted)' }}>
            <X size={18} />
          </button>
        </div>

        {/* Desktop adds a top gap so the item card doesn't sit flush against the
            header divider (issue #256). */}
        <div data-testid="sell-body" style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain', padding: desktop ? '16px 20px 20px' : '0 16px 20px' }}>
          {item && (
            <FormErrorProvider value={{ idPrefix, field: here?.field ?? null, message: here?.message ?? '' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }} onInputCapture={settle} onClickCapture={() => setConfirmingAll(false)}>
                <div data-testid="sell-item" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', background: 'var(--c-card-2)', borderRadius: 12 }}>
                  <div style={{ width: 40, height: 40, borderRadius: 10, background: 'var(--c-card)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: TYPE_COLOR[item.type], border: '1px solid var(--c-line)', flexShrink: 0 }}>
                    <Icon size={18} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0, display: 'grid', gap: 2, fontSize: 12, lineHeight: 1.45, color: 'var(--c-muted)', overflowWrap: 'anywhere' }}>
                    <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--c-ink)' }}>{item.type === 'fund' ? fundTitle(item.fundCode, item.name) : item.name}</span>
                    {item.source && <span>{item.source}</span>}
                    {/* A deposit is withdrawn by its PRINCIPAL, so that is what is
                        said to be there, with the current value beside it (#578). */}
                    <span className="tabular">
                      {[
                        isBank ? t('pickPrincipal', { amount: fmt(principalOf(item)) }) : `${t('held')} ${fmtHoldingUnits(item.units ?? 0, item.type, isVI, { code: item.fundCode, type: item.fundType })}`,
                        t('pickValue', { amount: fmt(item.currentValue) }),
                        ...(isBank && item.interestRate ? [fmtRate(item.interestRate, isVI)] : []),
                      ].join(' · ')}
                    </span>
                  </div>
                </div>

                <SaleFields sale={sale} />
                <DateAndNote date={date} setDate={setDate} note={note} setNote={item.depositGroupId ? undefined : setNote} />

                <MoneyDestination sale={sale} goalId={fromGoal} idPrefix={idPrefix} error={shown?.dest && shown.field ? { field: shown.field, message: shown.message } : null}>
                  {/* Keyed off the VALUE released, which is what the goal loses
                      once the holding is revalued: an early withdrawal can forfeit
                      the interest and still take it out of the goal. */}
                  {context === 'goal' && (
                    <AffectsProgressControl
                      checked={affectsProgress} onChange={setAffectsProgress} isVi={isVI}
                      progressValue={goalProgressValue ?? 0} targetAmount={goalTargetAmount ?? null}
                      withdrawnValue={isBank ? (view?.principal ?? 0) + (view?.expectedInterest ?? 0) : item.type === 'fund' ? Math.round((view?.units ?? 0) * (item.navPerUnit ?? 0)) : view?.net ?? 0}
                    />
                  )}
                </MoneyDestination>
                <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>{t('settlement')}</p>
              </div>
            </FormErrorProvider>
          )}
        </div>

        {item && (
          <TradeFooter
            testId="sell-footer" desktop={desktop} compact={!!keyboard} summary={summary}
            error={error && !error.field ? error.message : undefined}
            missing={problem && !problem.live && !error ? saleMessage(problem, item, t, isVI) : null}
            confirm={confirmingAll ? {
              title: t(isBank ? 'confirmAllWithdraw' : 'confirmAllSell', { name: [item.name, item.source].filter(Boolean).join(' · ') }), body: t('confirmAllBody'),
              back: t('confirmBack'), yes: t(isBank ? 'confirmYesWithdraw' : 'confirmYesSell'), onBack: () => setConfirmingAll(false),
            } : null}
            onCancel={onClose} cancelLabel={tc('cancel')} onSubmit={handleConfirm} submitTestId="sell-confirm-btn"
            pending={saving} pendingLabel={tc('saving')} blocked={!!problem}
            submitLabel={t(isBank ? 'saveWithdraw' : 'saveSell')}
          />
        )}
      </div>
    </div>
  )
}
