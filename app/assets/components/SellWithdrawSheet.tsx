'use client'

import { useState, useMemo, useRef } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowDownRight, ArrowDownToLine, Building, Check, Coins, Shield, TrendingUp, Wallet, X } from 'lucide-react'
import { iconHit } from './iconHit'
import { fmt, fmtGoldUnits, fmtHoldingUnits, fmtRate } from '@/lib/formatters'
import { todayIso } from '@/lib/dates'
import DecimalInput from '@/components/ui/DecimalInput'
import { formatIntVN, parseIntVN } from '@/lib/numberFormat'
import PendingButton from '@/components/ui/PendingButton'
import { AffectsProgressControl } from './goalDetailShared'
import { useDialogMount, useResetOnOpen } from '@/components/ui/useDialogMount'
import type { SellItem } from '@/features/dashboard/contracts'
export type { SellItem } from '@/features/dashboard/contracts'
import { previewBankWithdrawal, estimateReceivedForPrincipal } from '@/lib/bankWithdrawal'
import { goldCostBasis, goldUnitCost } from '@/lib/goldWithdrawal'
import { fundReceivedPrefill, fundSaleFigures, fundSaleTax } from '@/lib/fundWithdrawal'
import { clickAway } from '@/components/ui/clickAway'
import { useDialogA11y } from '@/components/ui/useDialogA11y'
import { SHEET_FILL } from '@/components/ui/sheetFill'
const fmtVND = (n: number, _locale?: string) => fmt(n)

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
  // means the whole book goes: the amount opens at the full principal and the
  // received field at their figure, instead of the estimate this sheet computes.
  // They can still change both here — it is a starting point, not a lock.
  receivedPrefill?: number | null
  // Desktop renders a centered modal dialog; mobile keeps the bottom sheet.
  desktop?: boolean
}

const TYPE_ICON = {
  fund: TrendingUp,
  bank: Building,
  gold: Coins,
  stock: TrendingUp,
} as const

const TYPE_COLOR = {
  fund: '#2563eb',
  bank: '#047857',
  gold: 'var(--c-fund-gold)',
  stock: '#7c3aed',
} as const

// A maturity close is a FULL close, so the amount it opens with is the whole
// remaining principal — the payout the user carried over says what the bank paid
// for it, not how much of the book is leaving.
function maturityCloseAmount(item: SellItem | null, receivedPrefill?: number | null): string {
  if (item?.type !== 'bank' || receivedPrefill == null) return ''
  return String(Math.round(item.purchasePrice ?? item.currentValue ?? 0))
}

export function SellWithdrawSheet({ item, open, context, goalId, goalProgressValue, goalTargetAmount, onClose, onSuccess, receivedPrefill, desktop }: Props) {
  const locale = useLocale()
  const t = useTranslations('addTx')
  // Generic fallback shown when the API fails without a message. Inline-localized
  // to match the rest of this file (no next-intl t() here).
  const sellError = locale === 'vi'
    ? 'Đã xảy ra lỗi. Vui lòng thử lại.'
    : 'An error occurred. Please try again.'

  // Seeded lazily for the same reason the gold price below is: this sheet is
  // often rendered by a parent that mounts it ALREADY open (the maturity
  // hand-off does exactly that), and useResetOnOpen only fires on a transition.
  const [amount, setAmount] = useState(() => maturityCloseAmount(item, receivedPrefill))
  const [units, setUnits] = useState('')
  const [received, setReceived] = useState(
    () => (item?.type === 'bank' && receivedPrefill != null ? String(Math.round(receivedPrefill)) : ''),
  ) // bank: cash actually received
  // Seeded lazily as well as synced below: useResetOnOpen fires on a *transition*
  // into open, so a sheet that mounts already open — which is how it renders when
  // the parent shows it in the same commit — would otherwise never get its gold
  // prefill. Reads item directly because isGold/navPerUnit are derived further
  // down the component.
  const [salePrice, setSalePrice] = useState(
    () => (item?.type === 'gold' && item?.navPerUnit ? String(Math.round(item.navPerUnit)) : ''),
  ) // gold: sale price per chỉ
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [soldAmount, setSoldAmount] = useState(0)
  const [affectsProgress, setAffectsProgress] = useState(true)
  const mounted = useDialogMount(open)
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogA11y(dialogRef, open, () => { if (!saving) onClose() })

  // The form used to be wiped after the exit animation finished; clearing it on
  // the way back in is equivalent to the user and doesn't need its own timer.
  useResetOnOpen(open, () => {
    setAmount('')
    setUnits('')
    setReceived('')
    setSalePrice('')
    setSaving(false)
    setError('')
    setConfirmed(false)
    setSoldAmount(0)
    setAffectsProgress(true)
  })

  const isFund = item?.type === 'fund'
  const isGold = item?.type === 'gold'
  const isBank = item?.type === 'bank'
  // An accumulating book: a FULL close (all tranches at once), not a partial
  // withdrawal — so the amount is fixed at the book balance and only the cash
  // received is editable (handles an early-withdrawal penalty / the exact payout).
  const isBook = isBank && !!item?.depositGroupId

  // Whole đồng: a fund's value is units × NAV and carries a fraction, which the
  // integer-only money fields would render as extra digits. Rounded here, once,
  // so the "All" prefill, the cap and the figure on screen are the same number.
  const maxAmount = Math.round(item?.currentValue ?? 0)
  const numAmount = Number(amount) || 0
  const navPerUnit = item?.navPerUnit

  // Gold: quantity (chỉ) × sale price → proceeds / cost / profit. Bounded by chỉ
  // held, not by value.
  const numUnits = Number(units) || 0
  const numSalePrice = Number(salePrice) || 0
  const goldMaxUnits = item?.units ?? 0
  // Per-unit price for display; the basis divides once and states a full sell
  // exactly, so "sell all" can't post a đồng more than the holding has (#587).
  const goldBuyUnit = isGold && item ? goldUnitCost(item.purchasePrice, item.units) : null
  const goldProceeds = isGold ? Math.round(numUnits * numSalePrice) : 0
  const goldCostSold = isGold && item
    ? goldCostBasis({ currentPrincipal: item.purchasePrice, units: item.units, sellUnits: numUnits })
    : null
  const goldProfit = isGold && goldProceeds > 0 && goldCostSold != null ? goldProceeds - goldCostSold : null
  const goldRemUnits = isGold && item?.units != null ? item.units - numUnits : null
  const isOverUnits = isGold && item?.units != null && numUnits > item.units

  // Bank: the entered amount is the PRINCIPAL leaving the book, and the cash
  // received is editable on top of it — an early withdrawal can forfeit the
  // accrued interest, so only the user's bank slip knows the real payout. The
  // amount used to be a slice of currentValue (principal + projected interest)
  // that got converted back into a principal fraction, which meant the recorded
  // principal was never the number the user typed (#578).
  //
  // A book withdraws the same way (partial up to the principal, "All" = full
  // close) — only the confirm routes to the book endpoint, which spreads the
  // principal across tranches.
  const numReceived = Number(received) || 0
  const bankPrincipal = item?.purchasePrice ?? maxAmount
  const bankPreview = previewBankWithdrawal({ currentPrincipal: bankPrincipal, amount: numAmount, received: numReceived })
  const bankGain = isBank && numReceived > 0 && numAmount > 0 ? bankPreview.interest : null
  // Withdrawals are capped by what the holding actually holds: principal for a
  // bank deposit, current value for anything sold at market.
  const bankPct = bankPrincipal > 0 ? Math.min(1, numAmount / bankPrincipal) : 0

  const withdrawMax = isBank ? bankPrincipal : maxAmount

  // Value released from the holding by this withdrawal. After saving,
  // valueNonFundHolding revalues the deposit from its remaining principal, so the
  // holding falls by the withdrawn principal PLUS its projected interest —
  // calcProjectedInterest is linear in principal, which makes that slice exact.
  // The cash received is not that figure: an early withdrawal can forfeit the
  // interest and still release it from the goal.
  const bankValueReleased = isBank
    ? estimateReceivedForPrincipal({ currentPrincipal: bankPrincipal, currentValue: maxAmount, amount: numAmount })
    : 0
  const isOverMax = isGold ? isOverUnits : (numAmount > withdrawMax && withdrawMax > 0)
  const isValid = isGold
    ? (numUnits > 0 && !isOverUnits && numSalePrice > 0 && !saving)
    : isBank
      ? (numAmount > 0 && !isOverMax && numReceived > 0 && !saving)
      : (numAmount > 0 && !isOverMax && !saving)

  const gainLoss = useMemo(() => {
    if (!numAmount || isBank) return null
    // A fund sale knows both real figures — the cash the user says arrived and
    // the basis leaving the bucket — so the gain is those two subtracted rather
    // than the holding's average percentage applied to the amount. That average
    // cannot see the brokerage fee or the sale tax, which are a real loss.
    if (isFund && item?.costBasis != null) {
      return fundSaleFigures({
        gross: numAmount, navPerUnit, heldUnits: item.units,
        totalBasis: item.costBasis, received: numReceived,
      }).gain
    }
    if (item?.gainPct == null) return null
    return numAmount * item.gainPct / (100 + item.gainPct)
  }, [numAmount, isBank, isFund, navPerUnit, numReceived, item])

  const taxAmount = useMemo(() => {
    if (!isFund || !numAmount) return null
    return fundSaleTax(numAmount)
  }, [isFund, numAmount])

  const showUnits = isFund && item?.units != null

  // Gold: prefill the sale price with the current market price when the sheet
  // opens. navPerUnit is the sync key as well, so a price arriving after the
  // sheet is already open still lands in the field — the old effect listed it as
  // a dependency for exactly that reason.
  useResetOnOpen(open, () => {
    if (isGold && navPerUnit) setSalePrice(String(Math.round(navPerUnit)))
  }, navPerUnit)

  // A maturity close arrives with its payout already stated (#705). Seeded the
  // same way as the gold price and for the same reason: the reset above runs on
  // the way in, so this has to land after it. The amount is the full principal
  // because "Không tái tục — rút" is a full close, and the received field takes
  // the user's figure rather than estimateReceivedForPrincipal's.
  useResetOnOpen(open, () => {
    if (item?.type !== 'bank' || receivedPrefill == null) return
    setAmount(maturityCloseAmount(item, receivedPrefill))
    setReceived(String(Math.round(receivedPrefill)))
  }, receivedPrefill)

  function handleAmountChange(val: string) {
    const raw = parseIntVN(val)
    setAmount(raw)
    setError('')
    // Bank: the received field tracks the amount until edited down, but the
    // amount is principal — so add back the interest accrued on that slice or an
    // unedited field would record a withdrawal that earned nothing.
    if (isBank) {
      setReceived(raw
        ? String(estimateReceivedForPrincipal({ currentPrincipal: bankPrincipal, currentValue: maxAmount, amount: Number(raw) }))
        : '')
    }
    // Fund: the cash starts out as the amount being sold less the tax, and the
    // user edits it down to whatever the broker actually paid. It has to be its own
    // field rather than the amount itself, because the amount is what decides
    // how many units go — see lib/fundWithdrawal.fundSaleFigures.
    if (isFund) setReceived(Number(raw) ? String(fundReceivedPrefill(Number(raw))) : '')
    if (navPerUnit && raw) {
      const u = Number(raw) / navPerUnit
      setUnits(u > 0 ? u.toFixed(2) : '')
    } else {
      setUnits('')
    }
  }

  function handleUnitsChange(v: string) {
    setUnits(v)
    setError('')
    if (navPerUnit && v) {
      const a = Number(v) * navPerUnit
      const rounded = a > 0 ? Math.round(a).toString() : ''
      setAmount(rounded)
      if (isFund) setReceived(rounded ? String(fundReceivedPrefill(Number(rounded))) : '')
    } else {
      setAmount('')
      if (isFund) setReceived('')
    }
  }

  function handleSetAll() {
    if (isGold && item?.units != null) {
      setUnits(String(item.units))
      setError('')
      return
    }
    // Bank: "All" is the whole remaining PRINCIPAL, and the payout estimate for
    // it is the full current value — the same figure this field was pre-filled
    // with before the amount became principal.
    setAmount(String(isBank ? bankPrincipal : maxAmount))
    if (isBank) {
      setReceived(String(estimateReceivedForPrincipal({ currentPrincipal: bankPrincipal, currentValue: maxAmount, amount: bankPrincipal })))
    }
    if (isFund) setReceived(String(fundReceivedPrefill(maxAmount)))
    if (navPerUnit && item?.units != null) setUnits(item.units.toFixed(2))
    setError('')
  }

  async function handleConfirm() {
    if (!item || !isValid) return
    setSaving(true)
    setError('')
    try {
      const today = todayIso()
      // Withdrawals from a goal carry that goal's id so the goal-detail view
      // (which fetches by goal_id) sees them; from the unallocated list there
      // is no goal to link to (issue #261).
      const withdrawalGoalId = context === 'goal' ? (goalId ?? null) : null

      if (isBook && item.transactionId) {
        // Full book close: one atomic call writes a withdrawal per tranche.
        const res = await fetch(`/api/v1/investment-transactions/${item.transactionId}/withdraw-book`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            withdraw_principal: bankPreview.principal,
            total_received: bankPreview.received,
            investment_date: today,
            affects_progress: context === 'goal' ? affectsProgress : true,
          }),
        })
        if (!res.ok) {
          const { error: e } = await res.json().catch(() => ({ error: sellError }))
          setError(e ?? sellError)
          setSaving(false)
          return
        }
      } else if (isFund && item.fundId) {
        // The units posted are the ones the basis is allocated from, so round them
        // FIRST — otherwise the two disagree at the 4th decimal and a full sale can
        // claim a đồng the holding doesn't have (#587, lib/fundWithdrawal).
        const sale = fundSaleFigures({
          gross: numAmount, navPerUnit, heldUnits: item.units,
          totalBasis: item.costBasis, received: numReceived,
        })
        const res = await fetch('/api/v1/investment-transactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transaction_type: 'withdrawal',
            asset_type: 'fund',
            fund_id: item.fundId,
            investment_date: today,
            // Cash from the received field, quantity from the amount. The two
            // diverge by the brokerage fee and the 0.1% sale tax on a listed
            // certificate, and conflating them sells fewer units than left.
            amount_vnd: sale.proceeds,
            units_withdrawn: sale.units,
            principal_withdrawn: sale.principal,
            goal_id: withdrawalGoalId,
            affects_progress: context === 'goal' ? affectsProgress : true,
          }),
        })
        if (!res.ok) {
          const { error: e } = await res.json()
          setError(e ?? sellError)
          setSaving(false)
          return
        }
      } else if (item.transactionId) {
        const body: Record<string, unknown> = {
          transaction_type: 'withdrawal',
          asset_type: item.type,
          parent_transaction_id: item.transactionId,
          investment_date: today,
          // Gold: amount = proceeds (qty × sale price), principal = cost basis of
          // the sold chỉ. Bank: amount = cash received, principal = the principal
          // the user entered.
          amount_vnd: isGold ? goldProceeds : isBank ? bankPreview.received : Math.round(numAmount),
          principal_withdrawn: isGold ? (goldCostSold ?? goldProceeds) : isBank ? bankPreview.principal : Math.round(numAmount),
          goal_id: withdrawalGoalId,
          affects_progress: context === 'goal' ? affectsProgress : true,
        }
        if (isGold) {
          body.units_withdrawn = parseFloat(numUnits.toFixed(4))
        }
        const res = await fetch('/api/v1/investment-transactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        if (!res.ok) {
          const { error: e } = await res.json()
          setError(e ?? sellError)
          setSaving(false)
          return
        }
      }

      setSoldAmount(isGold ? goldProceeds : isBank ? numReceived : numAmount)
      setConfirmed(true)
      setTimeout(() => {
        setConfirmed(false)
        onSuccess()
        onClose()
      }, 2000)
    } catch {
      setError(sellError)
    }
    setSaving(false)
  }

  const isVI = locale === 'vi'
  // What was sold is named: "Bán vàng", never "Rút tiền" for a gold holding.
  const titleText = isBank
    ? (isVI ? 'Rút tiền' : 'Withdraw')
    : item?.type === 'gold' ? (isVI ? 'Bán vàng' : 'Sell gold') : (isVI ? 'Bán' : 'Sell')
  // "Principal", explicitly: the field is the principal leaving the book, not a
  // share of the deposit's current value (#578).
  const amountLabel = isBank
    ? (isVI ? 'Số tiền gốc muốn rút' : 'Principal amount to withdraw')
    : (isVI ? 'Số tiền muốn bán' : 'Amount to sell')
  const confirmLabel = isBank
    ? (isVI ? 'Xác nhận rút' : 'Confirm withdrawal')
    : (isVI ? 'Xác nhận bán' : 'Confirm sale')
  // Cairn records what happened elsewhere; it moves no money and cannot say when
  // the bank or the fund company will pay.
  const settlementCopy = isVI
    ? 'Cairn chỉ ghi nhận giao dịch. Thời điểm tiền về tài khoản do ngân hàng hoặc nơi mua bán quyết định.'
    : 'Cairn only records this. When the money arrives is up to your bank or the seller.'

  if (!mounted) return null

  const Icon = item ? (TYPE_ICON[item.type as keyof typeof TYPE_ICON] ?? TrendingUp) : TrendingUp
  const typeColor = item ? (TYPE_COLOR[item.type as keyof typeof TYPE_COLOR] ?? '#94a3b8') : '#94a3b8'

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
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 480, maxHeight: desktop ? 'calc(100vh - 48px)' : '90dvh',
          background: 'var(--c-card)',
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
        {!desktop && <div style={{ width: 36, height: 4, background: 'var(--c-line-strong, #cbd5e1)', borderRadius: 999, margin: '6px auto 14px', flexShrink: 0 }} />}

        {/* Header — pinned, sits outside the scrollable body */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: desktop ? '18px 20px 14px' : '0 16px 16px', borderBottom: desktop ? '1px solid var(--c-line)' : undefined, flexShrink: 0 }}>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>{titleText}</h3>
          <button onClick={onClose} aria-label={isVI ? 'Đóng' : 'Close'} style={{ ...iconHit, border: 'none', background: 'transparent', borderRadius: 8, cursor: 'pointer', color: 'var(--c-muted)' }}>
            <X size={18} />
          </button>
        </div>

        {/* Scrollable body — wraps both success and form states. Desktop adds a
            top gap so the item card doesn't sit flush against the header divider
            (issue #256); mobile relies on the header's own bottom padding. */}
        <div data-testid="sell-body" style={{ flex: 1, overflowY: 'auto', padding: desktop ? '16px 16px 32px' : '0 16px 32px' }}>
        {confirmed ? (
          // ── Success state ────────────────────────────────────────────────
          <div data-testid="sell-success" style={{ padding: '32px 0', textAlign: 'center' }}>
            <div style={{
              width: 64, height: 64, borderRadius: 32,
              background: 'var(--c-pos-tint, #dcfce7)', color: 'var(--c-pos, #16a34a)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              margin: '0 auto 16px',
            }}>
              <Check size={30} strokeWidth={2.5} />
            </div>
            <div style={{ fontSize: 16, fontWeight: 700 }}>{isBank ? (isVI ? 'Đã ghi nhận khoản rút' : 'Withdrawal recorded') : (isVI ? 'Đã ghi nhận giao dịch bán' : 'Sale recorded')}</div>
            <div style={{ fontSize: 13, color: 'var(--c-muted)', marginTop: 4 }}>{item?.name}</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--c-pos, #16a34a)', marginTop: 12, letterSpacing: '-0.02em' }}>
              {fmtVND(soldAmount, locale)}
            </div>
            <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 8, padding: '0 24px', lineHeight: 1.5 }}>
              {settlementCopy}
            </div>
          </div>
        ) : (
          // ── Form ────────────────────────────────────────────────────────
          <div style={{ display: 'grid', gap: 14 }}>

            {/* Item summary card */}
            {item && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', background: 'var(--c-card-2)', borderRadius: 12 }}>
                <div style={{ width: 40, height: 40, borderRadius: 10, background: 'var(--c-card)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: typeColor, border: '1px solid var(--c-line)', flexShrink: 0 }}>
                  <Icon size={18} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 2, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    {/* Bank: the withdrawable figure is the PRINCIPAL, so show
                        that as available and the current value beside it —
                        offering a value you can't enter is what made the old cap
                        misleading. */}
                    <span>{isBank ? (isVI ? 'Gốc khả dụng' : 'Principal available') : (isVI ? 'Khả dụng' : 'Available')}: <span style={{ fontWeight: 600, color: 'var(--c-ink)' }}>{fmtVND(isBank ? bankPrincipal : maxAmount, locale)}</span></span>
                    {isBank && <span>{isVI ? 'Giá trị' : 'Value'}: <span style={{ fontWeight: 600, color: 'var(--c-ink)' }}>{fmtVND(maxAmount, locale)}</span></span>}
                    {item.units != null && <span>{fmtHoldingUnits(item.units, item.type, isVI)}</span>}
                    {isBank && item.interestRate && <span>{fmtRate(item.interestRate, isVI)}</span>}
                  </div>
                </div>
              </div>
            )}

            {!isGold ? (
            <>
            {/* Amount input (a book is editable too — partial up to the balance) */}
            <div>
              <div style={{ fontSize: 11, color: 'var(--c-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>{amountLabel}</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{
                  flex: 1, display: 'flex', alignItems: 'center', gap: 8,
                  padding: '10px 12px', background: 'var(--c-card)',
                  border: `1.5px solid ${isOverMax ? 'var(--c-neg, #dc2626)' : 'var(--c-navy, #1e3a5f)'}`,
                  borderRadius: 10,
                }}>
                  <input
                    data-testid="sell-amount-input"
                    type="text"
                    inputMode="numeric"
                    value={formatIntVN(amount)}
                    onChange={e => handleAmountChange(e.target.value)}
                    placeholder="0"
                    style={{ flex: 1, border: 'none', outline: 'none', fontSize: 16, fontWeight: 600, background: 'transparent', color: isOverMax ? 'var(--c-neg, #dc2626)' : 'var(--c-ink)' }}
                  />
                  <span style={{ fontSize: 14, color: 'var(--c-muted)' }}>₫</span>
                </div>
                <button
                  data-testid="sell-all-btn"
                  onClick={handleSetAll}
                  style={{ padding: '8px 12px', background: 'var(--c-navy-tint, #e8edf3)', color: 'var(--c-navy, #1e3a5f)', border: '1px solid var(--c-navy-tint, #e8edf3)', borderRadius: 10, fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}
                >
                  {isVI ? 'Tất cả' : 'All'}
                </button>
              </div>
              {isOverMax && (
                <div style={{ fontSize: 11, color: 'var(--c-neg, #dc2626)', marginTop: 5, display: 'flex', alignItems: 'center', gap: 4 }}>
                  <X size={12} strokeWidth={2.5} />
                  {isBank
                    ? (isVI ? 'Vượt quá tiền gốc còn lại' : 'Exceeds remaining principal')
                    : (isVI ? 'Vượt quá số dư khả dụng' : 'Exceeds available balance')} · {isVI ? 'Tối đa' : 'Max'} {fmtVND(withdrawMax, locale)}
                </div>
              )}
            </div>

            {/* Editable cash received. A bank can cut the interest on an early
                withdrawal; a fund sale loses the brokerage fee and, on a listed
                certificate, the 0.1% sale tax. Either way only the confirmation
                slip knows the real figure, so the app asks instead of guessing
                at a fee schedule it cannot see. */}
            {(isBank || isFund) && (
              <div>
                <div style={{ fontSize: 11, color: 'var(--c-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>{isVI ? 'Số tiền thực nhận' : "Amount you'll receive"}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', background: 'var(--c-card)', border: '1.5px solid var(--c-navy, #1e3a5f)', borderRadius: 10 }}>
                  <input
                    data-testid="sell-received-input"
                    type="text"
                    inputMode="numeric"
                    value={formatIntVN(received)}
                    onChange={e => { setReceived(parseIntVN(e.target.value)); setError('') }}
                    placeholder="0"
                    style={{ flex: 1, border: 'none', outline: 'none', fontSize: 16, fontWeight: 600, background: 'transparent', color: 'var(--c-ink)' }}
                  />
                  <span style={{ fontSize: 14, color: 'var(--c-muted)' }}>₫</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 4 }}>
                  {/* Bank: not the whole current value any more — the prefill is
                      the principal entered plus the interest accrued on that
                      slice. Fund: the prefill is the sale value less tax, and
                      editing it changes only the cash, never the units sold. */}
                  {isBank
                    ? (isVI
                      ? 'Ước tính từ giá trị hiện tại — hãy đối chiếu với số tiền ngân hàng thực trả, nhất là khi rút trước hạn.'
                      : "Estimated from the current value — verify it against the bank's actual payout, especially for an early withdrawal.")
                    : (isVI
                      ? 'Đã trừ thuế 0,1%, chưa trừ phí. Sửa cho khớp sổ xác nhận lệnh. Số CCQ bán không đổi.'
                      : 'After the 0.1% tax, before fees. Adjust to match your confirmation. The quantity sold is unchanged.')}
                </div>
              </div>
            )}

            {/* Units input — fund & gold only */}
            {showUnits && (
              <div>
                <div style={{ fontSize: 11, color: 'var(--c-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>{isVI ? 'Số CCQ' : 'Units'}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '10px 12px', background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 10 }}>
                  <DecimalInput
                    data-testid="sell-units-input"
                    value={units}
                    onChange={handleUnitsChange}
                    placeholder="0,00"
                    style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', fontSize: 16, fontWeight: 600, background: 'transparent', color: 'var(--c-ink)' }}
                  />
                  <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{isVI ? 'CCQ' : 'units'}</span>
                </div>
                {navPerUnit && (
                  <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 4 }}>
                    {isVI ? 'Giá NAV' : 'NAV'}: <span style={{ fontWeight: 500 }}>{fmtVND(navPerUnit, locale)}</span> / {isVI ? 'CCQ' : 'unit'}
                  </div>
                )}
              </div>
            )}

            {/* Fund summary: remaining / gain-loss / tax */}
            {!isBank && numAmount > 0 && !isOverMax && (
              <div data-testid="sell-summary-strip" style={{ background: 'var(--c-card-2)', borderRadius: 12, overflow: 'hidden' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--c-line)' }}>
                  <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{isVI ? 'Còn lại sau giao dịch' : 'Remaining after transaction'}</span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-ink)' }}>{fmtVND(Math.max(0, maxAmount - numAmount), locale)}</span>
                </div>
                {gainLoss != null && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderBottom: taxAmount ? '1px solid var(--c-line)' : 'none' }}>
                    <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{isVI ? 'Lãi/Lỗ ước tính' : 'Est. gain / loss'}</span>
                    <span style={{ fontSize: 13, fontWeight: 600, color: gainLoss >= 0 ? 'var(--c-pos, #16a34a)' : 'var(--c-neg, #dc2626)' }}>
                      {gainLoss >= 0 ? '+' : ''}{fmtVND(gainLoss, locale)}
                    </span>
                  </div>
                )}
                {taxAmount != null && (
                  <div data-testid="sell-tax-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px' }}>
                    <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{isVI ? 'Thuế TNCN (0.1%)' : 'Personal income tax (0.1%)'}</span>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-muted)' }}>−{fmtVND(taxAmount, locale)}</span>
                  </div>
                )}
              </div>
            )}

            {/* Bank summary: principal portion / received / gain-loss / remaining */}
            {isBank && numAmount > 0 && !isOverMax && numReceived > 0 && (
              <div data-testid="sell-summary-strip" style={{ background: 'var(--c-card-2)', borderRadius: 12, overflow: 'hidden' }}>
                <div data-testid="sell-bank-principal" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--c-line)' }}>
                  <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{isVI ? 'Tiền gốc' : 'Principal'}{bankPct < 0.999 && <span> · {Math.round(bankPct * 100)}%</span>}</span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-ink)' }}>{fmtVND(bankPreview.principal, locale)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--c-line)' }}>
                  <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{isVI ? 'Số tiền thực nhận' : "Amount you'll receive"}</span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-ink)' }}>{fmtVND(numReceived, locale)}</span>
                </div>
                {bankGain != null && (
                  <div data-testid="sell-bank-gain" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '11px 14px', borderBottom: '1px solid var(--c-line)' }}>
                    <span style={{ fontSize: 12, fontWeight: 600 }}>{isVI ? 'Lãi/Lỗ' : 'Gain / Loss'}</span>
                    <span style={{ fontSize: 15, fontWeight: 700, color: bankGain >= 0 ? 'var(--c-pos, #16a34a)' : 'var(--c-neg, #dc2626)' }}>{bankGain >= 0 ? '+' : '−'}{fmtVND(Math.abs(bankGain), locale)}</span>
                  </div>
                )}
                {/* Remaining PRINCIPAL — what the next withdrawal is capped
                    against, and what depositValuation reduces. */}
                <div data-testid="sell-bank-remaining" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px' }}>
                  <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{isVI ? 'Tiền gốc còn lại' : 'Remaining principal'}</span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-ink)' }}>{fmtVND(bankPreview.remainingPrincipal, locale)}</span>
                </div>
              </div>
            )}
            </>
            ) : (
            <>
            {/* Gold: quantity (chỉ) to sell */}
            <div>
              <div style={{ fontSize: 11, color: 'var(--c-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>{isVI ? 'Số lượng bán' : 'Quantity to sell'}</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '10px 12px', background: 'var(--c-card)', border: `1.5px solid ${isOverUnits ? 'var(--c-neg, #dc2626)' : 'var(--c-navy, #1e3a5f)'}`, borderRadius: 10 }}>
                  <DecimalInput
                    data-testid="sell-gold-qty-input"
                    value={units}
                    onChange={(v) => { setUnits(v); setError('') }}
                    placeholder="0,00"
                    style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', fontSize: 16, fontWeight: 600, background: 'transparent', color: isOverUnits ? 'var(--c-neg, #dc2626)' : 'var(--c-ink)' }}
                  />
                  <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>chỉ</span>
                </div>
                <button data-testid="sell-all-btn" onClick={handleSetAll} style={{ padding: '8px 12px', background: 'var(--c-navy-tint, #e8edf3)', color: 'var(--c-navy, #1e3a5f)', border: '1px solid var(--c-navy-tint, #e8edf3)', borderRadius: 10, fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                  {isVI ? 'Tất cả' : 'All'}
                </button>
              </div>
              {isOverUnits && (
                <div style={{ fontSize: 11, color: 'var(--c-neg, #dc2626)', marginTop: 5, display: 'flex', alignItems: 'center', gap: 4 }}>
                  <X size={12} strokeWidth={2.5} />
                  {isVI ? 'Vượt quá số lượng đang giữ' : 'Exceeds quantity held'} · {isVI ? 'Tối đa' : 'Max'} {fmtGoldUnits(goldMaxUnits, isVI)}
                </div>
              )}
            </div>

            {/* Gold: sale price per chỉ (prefilled with current market price) */}
            <div>
              <div style={{ fontSize: 11, color: 'var(--c-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>{isVI ? 'Giá bán mỗi chỉ' : 'Sale price per chỉ'}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 10 }}>
                <input
                  data-testid="sell-gold-price-input"
                  type="text"
                  inputMode="numeric"
                  value={formatIntVN(salePrice)}
                  onChange={e => { setSalePrice(parseIntVN(e.target.value)); setError('') }}
                  placeholder="0"
                  style={{ flex: 1, border: 'none', outline: 'none', fontSize: 16, fontWeight: 600, background: 'transparent', color: 'var(--c-ink)' }}
                />
                <span style={{ fontSize: 14, color: 'var(--c-muted)' }}>₫</span>
                <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>/chỉ</span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 4 }}>
                {isVI ? 'Tạm tính theo giá hiện tại — sửa theo giá bạn bán được' : 'Pre-filled at current price — edit to what you can sell for'}
              </div>
            </div>

            {/* Gold summary: proceeds / cost / P&L / remaining */}
            {numUnits > 0 && !isOverUnits && numSalePrice > 0 && (
              <div data-testid="sell-summary-strip" style={{ background: 'var(--c-card-2)', borderRadius: 12, overflow: 'hidden' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--c-line)' }}>
                  <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{isVI ? 'Tổng tiền nhận được' : 'Total received'}<span> · {fmtGoldUnits(numUnits, isVI)} × {fmtVND(numSalePrice, locale)}</span></span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-ink)' }}>{fmtVND(goldProceeds, locale)}</span>
                </div>
                {goldCostSold != null && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--c-line)' }}>
                    <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{isVI ? 'Giá vốn' : 'Your cost'}{goldBuyUnit != null && <span> · {fmtGoldUnits(numUnits, isVI)} × {fmtVND(goldBuyUnit, locale)}</span>}</span>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-ink)' }}>{fmtVND(goldCostSold, locale)}</span>
                  </div>
                )}
                {goldProfit != null && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '11px 14px', borderBottom: '1px solid var(--c-line)' }}>
                    <span style={{ fontSize: 12, fontWeight: 600 }}>{isVI ? 'Lãi/Lỗ' : 'Profit / Loss'}</span>
                    <span style={{ fontSize: 15, fontWeight: 700, color: goldProfit >= 0 ? 'var(--c-pos, #16a34a)' : 'var(--c-neg, #dc2626)' }}>{goldProfit >= 0 ? '+' : '−'}{fmtVND(Math.abs(goldProfit), locale)}</span>
                  </div>
                )}
                {goldRemUnits != null && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px' }}>
                    <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{isVI ? 'Còn lại sau giao dịch' : 'Remaining after transaction'}</span>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-ink)' }}>{fmtGoldUnits(Math.max(0, goldRemUnits), isVI)}</span>
                  </div>
                )}
              </div>
            )}
            </>
            )}

            {/* Count toward goal progress — only when withdrawing from a goal.
                Keyed off the VALUE released (see bankValueReleased), which is what
                the goal actually loses once the holding is revalued. */}
            {context === 'goal' && (
              <AffectsProgressControl
                checked={affectsProgress}
                onChange={setAffectsProgress}
                isVi={isVI}
                progressValue={goalProgressValue ?? 0}
                targetAmount={goalTargetAmount ?? null}
                withdrawnValue={isGold ? goldProceeds : isBank ? bankValueReleased : numAmount}
              />
            )}

            {/* Bank early-withdrawal warning */}
            {isBank && (
              <div data-testid="sell-bank-warning" style={{ display: 'flex', gap: 10, padding: '10px 12px', background: 'var(--c-warn-tint, #fffbeb)', borderRadius: 10, border: '1px solid rgba(180,83,9,0.15)' }}>
                <Shield size={16} color="var(--c-warn, #d97706)" style={{ flexShrink: 0, marginTop: 1 }} />
                <p style={{ margin: 0, fontSize: 12, color: 'var(--c-warn, #d97706)', lineHeight: 1.5 }}>
                  {isVI ? 'Rút sớm có thể mất lãi.' : 'Early withdrawal may forfeit accrued interest.'}
                </p>
              </div>
            )}

            {/* What happens to net worth + settlement */}
            <div style={{ display: 'grid', gap: 6 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '9px 12px', background: 'var(--c-card-2)', borderRadius: 8 }}>
                <Wallet size={14} color="var(--c-muted)" style={{ marginTop: 1, flexShrink: 0 }} />
                <span style={{ fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.5 }}>{t('cashNotTracked')}</span>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '9px 12px', background: 'var(--c-card-2)', borderRadius: 8 }}>
                <ArrowDownToLine size={14} color="var(--c-muted)" style={{ marginTop: 1, flexShrink: 0 }} />
                <span style={{ fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.5 }}>{settlementCopy}</span>
              </div>
            </div>

            {/* Error */}
            {error && (
              <p style={{ margin: 0, fontSize: 12, color: 'var(--c-neg, #dc2626)', textAlign: 'center' }}>{error}</p>
            )}

            {/* Actions */}
            <div style={{ display: 'flex', gap: 8, marginTop: 2 }}>
              <button onClick={onClose} style={{ flex: 1, padding: '11px 14px', border: '1px solid var(--c-line)', borderRadius: 10, fontSize: 13, fontWeight: 600, background: 'transparent', color: 'var(--c-ink)', cursor: 'pointer' }}>
                {isVI ? 'Hủy' : 'Cancel'}
              </button>
              <PendingButton
                pending={saving}
                pendingLabel={isVI ? 'Đang xử lý…' : 'Processing…'}
                icon={isBank ? <ArrowDownToLine size={15} strokeWidth={2.2} /> : <ArrowDownRight size={15} strokeWidth={2.2} />}
                data-testid="sell-confirm-btn"
                onClick={isValid ? handleConfirm : undefined}
                disabled={!isValid}
                style={{
                  flex: 2, padding: '11px 14px',
                  // Keep the active (red) look while saving so the loader stays
                  // legible and the button reads as "processing", not disabled.
                  background: (isValid || saving) ? 'var(--c-neg-fill)' : 'var(--c-line)',
                  color: (isValid || saving) ? '#fff' : 'var(--c-muted)',
                  border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 600,
                  cursor: isValid ? 'pointer' : 'default',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                  transition: 'background 120ms, color 120ms',
                }}
              >
                {(isGold ? numUnits <= 0 : numAmount <= 0)
                  ? (isVI
                      ? (isBank ? 'Nhập số tiền gốc rút' : isGold ? 'Nhập số lượng bán' : 'Nhập số tiền bán')
                      : (isBank ? 'Enter principal to withdraw' : isGold ? 'Enter quantity to sell' : 'Enter sale amount'))
                  : (isGold && numSalePrice <= 0)
                  ? (isVI ? 'Nhập giá bán' : 'Enter sale price')
                  : isOverMax
                  ? (isVI
                      ? (isGold ? 'Vượt quá số lượng' : isBank ? 'Vượt quá tiền gốc' : 'Vượt quá số dư')
                      : (isGold ? 'Exceeds quantity' : isBank ? 'Exceeds principal' : 'Exceeds balance'))
                  : (isBank && numReceived <= 0)
                  ? (isVI ? 'Nhập số tiền thực nhận' : 'Enter amount received')
                  : confirmLabel}
              </PendingButton>
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  )
}
