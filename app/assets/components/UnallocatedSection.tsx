'use client'

import { fmtProgressPct } from '@/lib/goalProgress'
import { useState, useRef, useEffect } from 'react'
import { ChevronDown, ChevronUp, ChevronRight, Target, Building, Coins, TrendingUp, BarChart2, Clock, Edit2, ArrowDownToLine, ArrowDownRight, ArrowRight, Wallet, Check, X } from 'lucide-react'
import { HoldingProfit } from './ProfitDetails'
import { iconHit } from './iconHit'
import PendingButton from '@/components/ui/PendingButton'
import { SUCCESS_FLASH_MS } from '../successFlash'
import { useTranslations } from 'next-intl'
import { useLocale } from 'next-intl'
import type { FundBreakdownItem, NonFundUnallocatedItem } from '@/features/dashboard/contracts'
import { fmtCompact, fmtGoldUnits, fmtNav, fmtPct, fmtRate } from '@/lib/formatters'
import { fmtGoldPriceSource } from '@/lib/priceSource'
import { investedIn, nonFundGainPct } from '@/lib/unallocatedSummary'
import { gainTone } from '@/lib/gainTone'
import AssignGoalSheet from './AssignGoalSheet'
import NoGoalsYet from './NoGoalsYet'
import { assignHoldingsToGoal, type AssignKind } from '@/lib/assignToGoal'
import type { EditHoldingTarget } from './EditHoldingSheet'
import { useDialogA11y } from '@/components/ui/useDialogA11y'
import { clickAway } from '@/components/ui/clickAway'
import { SHEET_FILL } from '@/components/ui/sheetFill'
import { fmtFundUnits, fundUnitRule } from '@/lib/fundUnits'

function DesktopAssignPicker({
  goals, loading, selected, onSelect, confirming, error, success, successName,
  isVI, onBack, onConfirm, onGoalCreated, actionName, actionValue, actionType,
}: {
  item: { kind: 'fund' | 'nonFund' }
  goals: GoalOption[]
  loading: boolean
  selected: string | null
  onSelect: (id: string) => void
  confirming: boolean
  error: string
  success: boolean
  successName: string
  isVI: boolean
  onBack: () => void
  onConfirm: () => void
  onGoalCreated: (goalId: string) => void
  actionName: string
  actionValue: number
  actionType: string
}) {
  const locale = isVI ? 'vi' : 'en'
  const ItemIcon = { fund: TrendingUp, bank: Building, gold: Coins, stock: BarChart2 }[actionType] ?? TrendingUp
  const selectedGoal = goals.find((g) => g.id === selected)

  if (success) return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '32px 0', textAlign: 'center' }}>
      <div style={{ width: 56, height: 56, borderRadius: '50%', background: 'var(--c-pos-tint)', color: 'var(--c-pos)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
        <Check size={28} strokeWidth={2.5} />
      </div>
      <p style={{ fontWeight: 600, fontSize: 15, color: 'var(--c-ink)', margin: '0 0 4px' }}>
        {isVI ? 'Đã gán vào' : 'Assigned to'}
      </p>
      <p style={{ fontSize: 13, color: 'var(--c-navy)', fontWeight: 600, margin: 0 }}>{successName}</p>
    </div>
  )

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {/* Item chip */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', background: 'var(--c-card-2)', borderRadius: 10 }}>
        <div style={{ width: 32, height: 32, borderRadius: 8, background: 'var(--c-card)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--c-navy)', border: '1px solid var(--c-line)', flexShrink: 0 }}>
          <ItemIcon size={15} strokeWidth={1.8} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--c-ink)' }}>{actionName}</div>
          <div style={{ fontSize: 11, color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums' }}>{fmtCompact(actionValue, locale)}</div>
        </div>
        <ArrowRight size={14} color="var(--c-muted)" />
        <div style={{ fontSize: 12, fontWeight: 600, padding: '4px 10px', background: selectedGoal ? 'var(--c-navy-tint)' : 'var(--c-line)', color: selectedGoal ? 'var(--c-navy)' : 'var(--c-muted)', borderRadius: 8, whiteSpace: 'nowrap', maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {selectedGoal ? selectedGoal.name : (isVI ? 'Chọn...' : 'Choose…')}
        </div>
      </div>

      {error && <p style={{ fontSize: 13, color: 'var(--c-neg)', margin: 0 }}>{error}</p>}

      {/* Goal list */}
      <div>
        <div style={{ fontSize: 11, color: 'var(--c-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>
          {isVI ? 'Chọn mục tiêu' : 'Choose a goal'}
        </div>
        <div style={{ display: 'grid', gap: 8 }}>
          {loading && <p style={{ color: 'var(--c-muted)', fontSize: 14, textAlign: 'center', padding: '24px 0', margin: 0 }}>{isVI ? 'Đang tải…' : 'Loading…'}</p>}
          {!loading && goals.length === 0 && <NoGoalsYet isVI={isVI} desktop onCreated={onGoalCreated} />}
          {!loading && goals.map((g) => {
            const isSel = selected === g.id
            const isComplete = g.progressPercent != null && g.progressPercent >= 100
            const remaining = g.targetAmount != null ? Math.max(0, g.targetAmount - g.progressValue) : null
            return (
              <button key={g.id} onClick={() => onSelect(g.id)} style={{ width: '100%', textAlign: 'left', padding: '12px 14px', background: isSel ? 'var(--c-navy-tint)' : 'var(--c-card)', border: `1.5px solid ${isSel ? 'var(--c-navy)' : 'var(--c-line)'}`, borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit', transition: 'border-color 120ms, background 120ms' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: isSel ? 'var(--c-navy)' : 'var(--c-ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
                      {isComplete ? (isVI ? 'Đã hoàn thành' : 'Completed') : remaining != null ? `${fmtCompact(remaining, locale)} ${isVI ? 'còn lại' : 'remaining'}` : fmtCompact(g.currentValue, locale)}
                    </div>
                  </div>
                  {g.progressPercent != null && <div style={{ fontSize: 12, fontWeight: 600, color: isSel ? 'var(--c-navy)' : 'var(--c-ink)', flexShrink: 0 }}>{fmtProgressPct(g.progressPercent, isVI)}</div>}
                  {isSel && <div style={{ width: 20, height: 20, borderRadius: 10, background: 'var(--c-btn-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Check size={12} strokeWidth={2.5} color="var(--c-btn-ink)" /></div>}
                </div>
                {g.progressPercent != null && (
                  <div style={{ height: 4, background: 'var(--c-track-soft)', borderRadius: 999, overflow: 'hidden', marginTop: 8 }}>
                    <div style={{ height: '100%', borderRadius: 999, width: `${Math.min(100, Math.max(0, g.progressPercent))}%`, background: isComplete ? 'var(--c-pos)' : 'var(--c-progress)' }} />
                  </div>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Actions */}
      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
        <button onClick={onBack} className="cn-btn" style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }}>
          {isVI ? 'Quay lại' : 'Back'}
        </button>
        <PendingButton pending={confirming} pendingLabel={isVI ? 'Đang xử lý…' : 'Assigning…'} icon={<Check size={14} strokeWidth={2.4} />} onClick={onConfirm} disabled={!selected} className={selected ? 'cn-btn primary' : 'cn-btn'} style={{ flex: 2, justifyContent: 'center', gap: 6, opacity: !selected ? 0.5 : 1 }}>
          {isVI ? 'Xác nhận gán' : 'Confirm assignment'}
        </PendingButton>
      </div>
    </div>
  )
}

interface GoalOption {
  id: string
  name: string
  currentValue: number
  /** What the bar is filled by; money withdrawn for the goal still counts in it. */
  progressValue: number
  targetAmount: number | null
  progressPercent: number | null
}

const TYPE_ICON: Record<string, React.ElementType> = {
  fund:  TrendingUp,
  bank:  Building,
  gold:  Coins,
  stock: BarChart2,
}
const TYPE_COLOR: Record<string, string> = {
  fund:  'var(--c-accent-fund)',
  bank:  'var(--c-accent-bank)',
  gold:  'var(--c-fund-gold)',
  stock: 'var(--c-accent-stock)',
}

type ActionTarget =
  | { kind: 'fund'; fund: FundBreakdownItem }
  | { kind: 'nonFund'; item: NonFundUnallocatedItem }

interface Props {
  unallocatedAmount: number
  funds: FundBreakdownItem[]
  nonFunds: NonFundUnallocatedItem[]
  /** When the gold price was read; null when there is none (rows sit at cost). */
  goldPriceUpdatedAt?: string | null
  onFundClick: (fundId: string) => void
  onAssignToGoal: (fundId: string, name: string, value: number, type: string) => void
  onSellFund: (fund: FundBreakdownItem) => void
  onAssignNonFundToGoal: (transactionId: string, name: string, value: number, type: string) => void
  onSellNonFund: (item: NonFundUnallocatedItem) => void
  onEdit?: (target: EditHoldingTarget) => void
  /** Desktop-only: called when user confirms assignment in the inline two-step modal */
  onDesktopAssign?: (kind: 'fund' | 'nonFund', id: string, goalId: string) => Promise<void>
  /**
   * Desktop-only: the assignment is done *and* its success flash has finished, so
   * it is safe to refresh. This section owns that timing — a refresh drops the
   * assigned row and unmounts it, which used to tear the success state down
   * early when the dashboard ran its own timer of the same length (#567).
   */
  onDesktopAssigned?: () => void
  /** Several holdings were assigned at once: refresh. Offers the selection when set. */
  onAssignedMany?: () => void
  desktopCard?: boolean
}

export default function UnallocatedSection({
  unallocatedAmount, funds, nonFunds, goldPriceUpdatedAt,
  onFundClick, onAssignToGoal, onSellFund,
  onAssignNonFundToGoal, onSellNonFund, onEdit,
  onDesktopAssign,
  onDesktopAssigned,
  onAssignedMany,
  desktopCard = false,
}: Props) {
  const t = useTranslations('dashboard')
  const tt = useTranslations('transactions')
  const tg = useTranslations('goals')
  const tc = useTranslations('common')
  const locale = useLocale()
  const isVI = locale === 'vi'
  const [open, setOpen] = useState(true)
  const [actionTarget, setActionTarget] = useState<ActionTarget | null>(null)

  // Choosing several holdings to assign together (#863); null when not choosing.
  const [chosen, setChosen] = useState<string[] | null>(null)
  const [assigningChosen, setAssigningChosen] = useState(false)
  const chosenAssigned = useRef(false)

  // Desktop two-step assign flow
  const [desktopStep, setDesktopStep] = useState<'actions' | 'assign'>('actions')
  const [assignGoals, setAssignGoals] = useState<GoalOption[]>([])
  const [assignLoading, setAssignLoading] = useState(false)
  const [assignSelected, setAssignSelected] = useState<string | null>(null)
  const [assignConfirming, setAssignConfirming] = useState(false)
  const [assignError, setAssignError] = useState('')
  const [assignSuccess, setAssignSuccess] = useState(false)
  const [assignSuccessName, setAssignSuccessName] = useState('')
  // The flash is a UI courtesy; the refresh it gates is not optional, because by
  // then the assignment has already been written. Crossing the 768px breakpoint
  // swaps DashboardClient's desktop tree for the mobile one and unmounts this
  // section mid-flash — so unmounting abandons the flash and releases the
  // refresh immediately, rather than cancelling both. The callback belongs to
  // the still-mounted dashboard, so running it here is safe.
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingRefresh = useRef<(() => void) | null>(null)
  useEffect(() => () => {
    if (!flashTimer.current) return
    clearTimeout(flashTimer.current)
    flashTimer.current = null
    const refresh = pendingRefresh.current
    pendingRefresh.current = null
    refresh?.()
  }, [])

  const typeLabelMap: Record<string, string> = {
    fund:  tt('assetFund'),
    bank:  tt('assetBank'),
    gold:  tt('assetGold'),
    stock: tt('assetStock'),
  }

  const totalItems = funds.length + nonFunds.length

  function closeAction() {
    setActionTarget(null)
    setDesktopStep('actions')
    setAssignSelected(null)
    setAssignError('')
    setAssignSuccess(false)
  }
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogA11y(dialogRef, actionTarget !== null, () => { if (!assignConfirming) closeAction() })

  function startDesktopAssign() {
    setDesktopStep('assign')
    setAssignLoading(true)
    setAssignSelected(null)
    setAssignError('')
    setAssignSuccess(false)
    fetch('/api/v1/savings-goals?stats=true')
      .then((r) => r.ok ? r.json() : { goals: [] })
      .then((res: { goals?: Array<{ goal_id: string; goal_name: string; current_value?: number; progress_value?: number; target_amount?: number | null; progress_percentage?: number | null }> }) => {
        const rows = res.goals ?? []
        setAssignGoals(rows.map((g) => ({
          id: g.goal_id,
          name: g.goal_name,
          currentValue: g.current_value ?? 0,
          progressValue: g.progress_value ?? g.current_value ?? 0,
          targetAmount: g.target_amount ?? null,
          progressPercent: g.progress_percentage ?? null,
        })))
      })
      .catch(() => setAssignGoals([]))
      .finally(() => setAssignLoading(false))
  }

  async function handleDesktopAssignConfirm() {
    if (!assignSelected || !actionTarget || !onDesktopAssign) return
    setAssignConfirming(true)
    setAssignError('')
    try {
      const kind = actionTarget.kind === 'fund' ? 'fund' as const : 'nonFund' as const
      const id = actionTarget.kind === 'fund' ? actionTarget.fund.fundId : actionTarget.item.transactionId
      await onDesktopAssign(kind, id, assignSelected)
      const goalName = assignGoals.find((g) => g.id === assignSelected)?.name ?? ''
      setAssignSuccessName(goalName)
      setAssignSuccess(true)
      // One timer ends the flash and releases the refresh, in that order. Two
      // timers of the same length — one here, one on the dashboard — raced, and
      // the refresh could unmount this section before the flash had been seen.
      pendingRefresh.current = () => onDesktopAssigned?.()
      flashTimer.current = setTimeout(() => {
        flashTimer.current = null
        pendingRefresh.current = null
        closeAction()
        onDesktopAssigned?.()
      }, SUCCESS_FLASH_MS)
    } catch (e: unknown) {
      setAssignError(e instanceof Error ? e.message : (isVI ? 'Lỗi kết nối' : 'Connection error'))
    }
    setAssignConfirming(false)
  }

  const canSell = actionTarget?.kind === 'fund' || (
    actionTarget?.kind === 'nonFund' && (actionTarget.item.type === 'bank' || actionTarget.item.type === 'gold')
  )

  const actionName = actionTarget?.kind === 'fund'
    ? actionTarget.fund.fundName
    : (actionTarget?.item.notes || (actionTarget ? new Date(actionTarget.item.investmentDate).toLocaleDateString('vi-VN') : ''))

  const actionValue = actionTarget?.kind === 'fund'
    ? actionTarget.fund.currentValue
    : actionTarget?.item.currentValue ?? 0

  const actionGainPct = actionTarget?.kind === 'fund'
    ? actionTarget.fund.profitLossPercentage
    : actionTarget?.kind === 'nonFund'
      ? nonFundGainPct(actionTarget.item)
      : null

  const actionType = actionTarget?.kind === 'fund' ? 'fund' : actionTarget?.kind === 'nonFund' ? actionTarget.item.type : 'fund'
  const ActionIcon = TYPE_ICON[actionType] ?? TrendingUp
  const actionColor = TYPE_COLOR[actionType] ?? 'var(--c-accent-other)'

  const isBank = actionTarget?.kind === 'nonFund' && actionTarget.item.type === 'bank'
  const SellIcon = isBank ? ArrowDownToLine : ArrowDownRight

  const choosable = [
    ...funds.map((f) => ({ key: `fund:${f.fundId}`, kind: 'fund' as AssignKind, id: f.fundId, value: f.currentValue })),
    ...nonFunds.map((n) => ({ key: `tx:${n.transactionId}`, kind: 'nonFund' as AssignKind, id: n.transactionId, value: n.currentValue })),
  ]
  const chosenHoldings = choosable.filter((c) => chosen?.includes(c.key))

  // While choosing, a row is a checkbox instead of the opener of its menu.
  const rowProps = (key: string, openMenu: () => void) => chosen === null ? { onClick: openMenu } : {
    role: 'checkbox',
    'aria-checked': chosen.includes(key),
    onClick: () => setChosen(chosen.includes(key) ? chosen.filter((k) => k !== key) : [...chosen, key]),
  }
  const rowEnd = (key: string) => {
    if (chosen === null) return <ChevronRight size={14} color="var(--c-muted-2)" style={{ flexShrink: 0 }} />
    const on = chosen.includes(key)
    return (
      <span style={{
        width: 20, height: 20, borderRadius: 6, flexShrink: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: on ? 'var(--c-btn-primary)' : 'transparent',
        border: `1.5px solid ${on ? 'var(--c-btn-primary)' : 'var(--c-line-strong)'}`,
      }}>
        {on && <Check size={12} strokeWidth={3} color="var(--c-btn-ink)" />}
      </span>
    )
  }

  function renderChooser(padding: string) {
    if (chosen === null) {
      if (!onAssignedMany || choosable.length < 2) return null
      return (
        <div style={{ padding, borderTop: '1px solid var(--c-line)' }}>
          <button type="button" className="cn-btn" onClick={() => setChosen([])} style={{ width: '100%', minHeight: 44, justifyContent: 'center', border: '1px solid var(--c-line)' }}>
            {t('selectSeveral')}
          </button>
        </div>
      )
    }
    const none = chosenHoldings.length === 0
    return (
      <div style={{ padding, borderTop: '1px solid var(--c-line)', display: 'flex', alignItems: 'center', gap: 8 }}>
        <span aria-live="polite" style={{ flex: 1, minWidth: 0, fontSize: 13, color: none ? 'var(--c-muted)' : 'var(--c-ink)' }}>
          {none ? t('selectHint') : t('selectedCount', { count: chosenHoldings.length })}
        </span>
        <button type="button" className="cn-btn" onClick={() => setChosen(null)} style={{ minHeight: 44, border: '1px solid var(--c-line)' }}>
          {tc('cancel')}
        </button>
        <button type="button" data-testid="assign-selected" className="cn-btn primary" disabled={none} onClick={() => setAssigningChosen(true)} style={{ minHeight: 44, opacity: none ? 0.5 : 1 }}>
          {t('assignSelected')}
        </button>
      </div>
    )
  }

  const chosenSheet = (
    <AssignGoalSheet
      open={assigningChosen}
      desktop={desktopCard}
      onGoalCreated={onAssignedMany}
      item={{ name: t('selectedHoldings', { count: chosenHoldings.length }), value: chosenHoldings.reduce((s, c) => s + c.value, 0), type: 'fund' }}
      onConfirm={async (goalId) => {
        await assignHoldingsToGoal(chosenHoldings, goalId)
        chosenAssigned.current = true
      }}
      onClose={() => {
        setAssigningChosen(false)
        if (!chosenAssigned.current) return
        chosenAssigned.current = false
        setChosen(null)
        onAssignedMany?.()
      }}
    />
  )

  // Shared rows renderer — padding differs between mobile and desktop
  function renderRows(rowPadding: string) {
    return (
      <>
        {funds.map((fund, i) => {
          const isLast = i === funds.length - 1 && nonFunds.length === 0
          return (
            <button
              key={fund.fundId}
              data-testid="unallocated-row"
              {...rowProps(`fund:${fund.fundId}`, () => setActionTarget({ kind: 'fund', fund }))}
              onMouseEnter={desktopCard ? (e) => { (e.currentTarget as HTMLElement).style.background = 'var(--c-card-2)' } : undefined}
              onMouseLeave={desktopCard ? (e) => { (e.currentTarget as HTMLElement).style.background = 'transparent' } : undefined}
              style={{
                width: '100%', textAlign: 'left',
                display: 'flex', alignItems: 'center', gap: 12,
                padding: rowPadding,
                background: 'transparent', border: 'none',
                borderBottom: isLast ? 'none' : '1px solid var(--c-line)',
                cursor: 'pointer', fontFamily: 'inherit',
                transition: desktopCard ? 'background 120ms' : undefined,
              }}
            >
              <div style={{
                width: 30, height: 30, borderRadius: 7, flexShrink: 0,
                background: 'var(--c-card-2)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: TYPE_COLOR.fund,
              }}>
                <TrendingUp size={14} />
              </div>
              <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--c-ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {fund.fundName}
                </div>
                <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 1, fontVariantNumeric: 'tabular-nums' }}>
                  {/* An ETF is counted in whole certificates (HOSE trades them
                      that way), and the price beside it is the exchange's, not
                      the NAV its manager publishes — two different numbers on
                      the same day, so the NAV label belongs only to a fund. */}
                  {fmtFundUnits(fund.quantity, fundUnitRule({ code: fund.fundCode, type: fund.fundType }))} {tt('unitsDefault')} · {fund.fundType === 'etf' ? '' : 'NAV '}{fmtNav(fund.currentNAV)}
                </div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmtCompact(fund.currentValue, locale)}</div>
                <div style={{ fontSize: 11, marginTop: 1, fontVariantNumeric: 'tabular-nums', color: gainTone(fund.profitLossPercentage).color }}>
                  {fmtPct(fund.profitLossPercentage, isVI)}
                </div>
              </div>
              {rowEnd(`fund:${fund.fundId}`)}
            </button>
          )
        })}

        {nonFunds.map((item, i) => {
          const plPct = nonFundGainPct(item) ?? 0
          const Icon = TYPE_ICON[item.type] ?? Building
          const color = TYPE_COLOR[item.type] ?? 'var(--c-muted)'
          const typeLabel = typeLabelMap[item.type] ?? item.type
          const isLast = i === nonFunds.length - 1
          return (
            <button
              key={item.transactionId}
              data-testid="unallocated-row"
              {...rowProps(`tx:${item.transactionId}`, () => setActionTarget({ kind: 'nonFund', item }))}
              onMouseEnter={desktopCard ? (e) => { (e.currentTarget as HTMLElement).style.background = 'var(--c-card-2)' } : undefined}
              onMouseLeave={desktopCard ? (e) => { (e.currentTarget as HTMLElement).style.background = 'transparent' } : undefined}
              style={{
                width: '100%', textAlign: 'left',
                display: 'flex', alignItems: 'center', gap: 12,
                padding: rowPadding,
                background: 'transparent', border: 'none',
                borderBottom: isLast ? 'none' : '1px solid var(--c-line)',
                cursor: 'pointer', fontFamily: 'inherit',
                transition: desktopCard ? 'background 120ms' : undefined,
              }}
            >
              <div style={{
                width: 30, height: 30, borderRadius: 7, flexShrink: 0,
                background: 'var(--c-card-2)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color,
              }}>
                <Icon size={14} />
              </div>
              <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--c-ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {item.notes || new Date(item.investmentDate).toLocaleDateString('vi-VN')}
                </div>
                <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 1, fontVariantNumeric: 'tabular-nums' }}>
                  {typeLabel}
                  {item.interestRate != null && ` · ${fmtRate(item.interestRate, isVI)}`}
                  {item.type === 'gold' && item.units != null && ` · ${fmtGoldUnits(item.units, isVI)}`}
                  {item.expiryDate && ` · ${t('expiry')} ${new Date(item.expiryDate).toLocaleDateString('vi-VN')}`}
                </div>
                {item.type === 'gold' && goldPriceUpdatedAt !== undefined && (
                  <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 1 }}>{fmtGoldPriceSource(goldPriceUpdatedAt, isVI)}</div>
                )}
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmtCompact(item.currentValue, locale)}</div>
                <div style={{ fontSize: 11, marginTop: 1, fontVariantNumeric: 'tabular-nums', color: gainTone(plPct).color }}>
                  {fmtPct(plPct, isVI)}
                </div>
              </div>
              {rowEnd(`tx:${item.transactionId}`)}
            </button>
          )
        })}
      </>
    )
  }

  // Shared action popup content
  const actionPopupContent = actionTarget && (
    <>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 12,
        padding: '12px 14px',
        background: 'var(--c-card-2)', borderRadius: 12,
        marginBottom: 12,
      }}>
        <div style={{
          width: 40, height: 40, borderRadius: 10, flexShrink: 0,
          background: 'var(--c-card)', border: '1px solid var(--c-line)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: actionColor,
        }}>
          <ActionIcon size={18} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--c-ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {actionName}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 3 }}>
            <span style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmtCompact(actionValue, locale)}</span>
            {actionGainPct != null && (
              <span style={{
                fontSize: 11, padding: '1px 6px', borderRadius: 999, fontWeight: 500,
                ...gainTone(actionGainPct),
                fontVariantNumeric: 'tabular-nums',
              }}>
                {fmtPct(actionGainPct, isVI)}
              </span>
            )}
          </div>
          <HoldingProfit
            gain={actionTarget?.kind === 'fund' ? actionTarget.fund.profitLoss : actionTarget && actionTarget.item.type !== 'stock' ? actionTarget.item.currentValue - investedIn(actionTarget.item) : null}
            realized={actionTarget?.kind === 'fund' ? actionTarget.fund.realized : actionTarget?.item.realized}
            isVi={isVI} style={{ marginTop: 4 }}
          />
        </div>
      </div>

      <div style={{ display: 'grid', gap: 10 }}>
        <button
          data-testid="action-assign"
          onClick={() => {
            if (desktopCard && onDesktopAssign) {
              startDesktopAssign()
            } else {
              closeAction()
              if (actionTarget.kind === 'fund') {
                const f = actionTarget.fund
                onAssignToGoal(f.fundId, f.fundName, f.currentValue, 'fund')
              } else {
                const it = actionTarget.item
                const name = it.notes || typeLabelMap[it.type] || it.type
                onAssignNonFundToGoal(it.transactionId, name, it.currentValue, it.type)
              }
            }
          }}
          style={{
            width: '100%', textAlign: 'left', padding: '14px 16px',
            background: 'var(--c-card)', border: '1px solid var(--c-line)',
            borderRadius: 14, cursor: 'pointer', fontFamily: 'inherit',
            display: 'flex', alignItems: 'center', gap: 14, transition: 'background 120ms',
          }}
          onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = 'var(--c-card-2)' }}
          onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = 'var(--c-card)' }}
        >
          <div style={{ width: 42, height: 42, borderRadius: 12, flexShrink: 0, background: 'var(--c-navy-tint)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--c-navy)' }}>
            <Target size={20} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--c-ink)' }}>{t('assignToGoal')}</div>
            <div style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 2 }}>{t('assignToGoalSub')}</div>
          </div>
          <ChevronRight size={16} color="var(--c-muted)" />
        </button>

        {canSell && (
          <button
            data-testid="action-sell"
            onClick={() => {
              closeAction()
              if (actionTarget.kind === 'fund') onSellFund(actionTarget.fund)
              else onSellNonFund(actionTarget.item)
            }}
            style={{
              width: '100%', textAlign: 'left', padding: '14px 16px',
              background: 'var(--c-card)', border: '1px solid var(--c-line)',
              borderRadius: 14, cursor: 'pointer', fontFamily: 'inherit',
              display: 'flex', alignItems: 'center', gap: 14, transition: 'background 120ms',
            }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = 'var(--c-card-2)' }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = 'var(--c-card)' }}
          >
            <div style={{ width: 42, height: 42, borderRadius: 12, flexShrink: 0, background: 'var(--c-flow-tint)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--c-flow)' }}>
              <SellIcon size={20} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--c-ink)' }}>{isBank ? tg('withdraw') : tg('sell')}</div>
              <div style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 2 }}>{isBank ? t('actionWithdrawSub') : t('actionSellSub')}</div>
            </div>
            <ChevronRight size={16} color="var(--c-muted)" />
          </button>
        )}

        {/* A stock has no edit form in the transaction sheet. */}
        {onEdit && !(actionTarget.kind === 'nonFund' && actionTarget.item.type === 'stock') && (
          <button
            data-testid="action-edit"
            onClick={() => {
              closeAction()
              onEdit(actionTarget.kind === 'fund'
                ? { fundId: actionTarget.fund.fundId, goalId: null }
                : { transactionIds: actionTarget.item.trancheIds ?? [actionTarget.item.transactionId] })
            }}
            style={{
              width: '100%', textAlign: 'left', padding: '14px 16px',
              background: 'var(--c-card)', border: '1px solid var(--c-line)',
              borderRadius: 14, cursor: 'pointer', fontFamily: 'inherit',
              display: 'flex', alignItems: 'center', gap: 14, transition: 'background 120ms',
            }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = 'var(--c-card-2)' }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = 'var(--c-card)' }}
          >
            <div style={{ width: 42, height: 42, borderRadius: 12, flexShrink: 0, background: 'var(--c-card-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--c-muted)' }}>
              <Edit2 size={20} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--c-ink)' }}>{t('actionEdit')}</div>
              <div style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 2 }}>{t('actionEditSub')}</div>
            </div>
            <ChevronRight size={16} color="var(--c-muted)" />
          </button>
        )}

        {actionTarget.kind === 'fund' && (
          <button
            data-testid="action-history"
            onClick={() => { closeAction(); onFundClick(actionTarget.fund.fundId) }}
            style={{
              width: '100%', textAlign: 'left', padding: '14px 16px',
              background: 'var(--c-card)', border: '1px solid var(--c-line)',
              borderRadius: 14, cursor: 'pointer', fontFamily: 'inherit',
              display: 'flex', alignItems: 'center', gap: 14, transition: 'background 120ms',
            }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = 'var(--c-card-2)' }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = 'var(--c-card)' }}
          >
            <div style={{ width: 42, height: 42, borderRadius: 12, flexShrink: 0, background: 'var(--c-card-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--c-muted)' }}>
              <Clock size={20} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--c-ink)' }}>{t('actionHistory')}</div>
              <div style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 2 }}>{t('actionHistorySub')}</div>
            </div>
            <ChevronRight size={16} color="var(--c-muted)" />
          </button>
        )}
      </div>
    </>
  )

  if (desktopCard) {
    return (
      <>
        <div className="cn-card" style={{ overflow: 'hidden' }}>
          <button
            data-testid="unallocated-card-header"
            onClick={() => setOpen((o) => !o)}
            style={{
              width: '100%', textAlign: 'left', background: 'transparent', border: 'none',
              padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 12,
              cursor: 'pointer', fontFamily: 'inherit',
            }}
          >
            <div style={{
              width: 32, height: 32, borderRadius: 8,
              background: 'var(--c-card-2)', color: 'var(--c-muted)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
            }}>
              <Wallet size={15} />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 14, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                {t('sectionUnallocated')}
                <span style={{
                  fontSize: 11, fontWeight: 500, padding: '2px 7px', borderRadius: 999,
                  background: 'var(--c-card-2)', color: 'var(--c-muted)',
                }}>
                  {totalItems}
                </span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 1, fontVariantNumeric: 'tabular-nums' }}>
                {fmtCompact(unallocatedAmount, locale)} {t('availableToAssign')}
              </div>
            </div>
            {open
              ? <ChevronUp size={16} color="var(--c-muted)" />
              : <ChevronDown size={16} color="var(--c-muted)" />
            }
          </button>

          {open && (
            <div style={{ borderTop: '1px solid var(--c-line)' }}>
              <p style={{ margin: 0, padding: '10px 16px', fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.5, borderBottom: '1px solid var(--c-line)' }}>
                {t('unallocatedHint')}
              </p>
              {renderRows('12px 16px')}
              {renderChooser('12px 16px')}
            </div>
          )}
        </div>

        {chosenSheet}

        {/* Desktop: centered modal overlay */}
        {actionTarget && (
          <div
            data-testid="action-sheet"
            // A selection dragged out of the panel releases here; that is not a
            // click-away, and it used to close the sheet mid-edit.
            {...clickAway(closeAction)}
            style={{
              position: 'fixed', inset: 0,
              background: 'rgba(15, 23, 42, 0.4)',
              zIndex: 300,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              padding: 24,
              animation: 'fade-in 150ms ease',
              backdropFilter: 'blur(2px)',
            }}
          >
            <div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%', maxWidth: 460, maxHeight: 'calc(100vh - 48px)',
                background: 'var(--c-card)',
                borderRadius: 16,
                boxShadow: '0 24px 48px rgba(15,23,42,0.18), 0 8px 16px rgba(15,23,42,0.08)',
                display: 'flex', flexDirection: 'column',
                animation: 'modal-in 200ms cubic-bezier(0.2,0.8,0.2,1)',
                overflow: 'hidden',
              }}
            >
              {/* Modal header */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 20px 14px', borderBottom: '1px solid var(--c-line)', flexShrink: 0 }}>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>
                  {desktopStep === 'assign' ? (isVI ? 'Gán vào mục tiêu' : 'Assign to goal') : (isVI ? 'Tùy chọn' : 'Options')}
                </h3>
                <button onClick={closeAction} aria-label={isVI ? 'Đóng' : 'Close'} style={{ ...iconHit, border: 'none', background: 'transparent', borderRadius: 8, cursor: 'pointer', color: 'var(--c-muted)' }}>
                  <X size={18} />
                </button>
              </div>

              {/* Modal body */}
              <div style={{ flex: 1, padding: '18px 20px', overflowY: 'auto' }}>
                {desktopStep === 'assign' ? (
                  <DesktopAssignPicker
                    item={actionTarget}
                    goals={assignGoals}
                    loading={assignLoading}
                    selected={assignSelected}
                    onSelect={setAssignSelected}
                    confirming={assignConfirming}
                    error={assignError}
                    success={assignSuccess}
                    successName={assignSuccessName}
                    isVI={isVI}
                    onBack={() => setDesktopStep('actions')}
                    onConfirm={handleDesktopAssignConfirm}
                    onGoalCreated={(id) => { startDesktopAssign(); setAssignSelected(id); onAssignedMany?.() }}
                    actionName={actionName}
                    actionValue={actionValue}
                    actionType={actionType}
                  />
                ) : actionPopupContent}
              </div>
            </div>
          </div>
        )}
      </>
    )
  }

  return (
    <>
      <section>
        <button
          onClick={() => setOpen((o) => !o)}
          style={{
            width: '100%', textAlign: 'left',
            background: 'transparent', border: 'none', padding: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            cursor: 'pointer', marginBottom: 8, fontFamily: 'inherit',
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>
              {t('sectionUnallocated')}
              <span style={{
                display: 'inline-flex', alignItems: 'center',
                fontSize: 11, fontWeight: 500, padding: '3px 8px', borderRadius: 999,
                background: 'var(--c-card-2)', color: 'var(--c-muted)',
                marginLeft: 8, verticalAlign: 'middle',
              }}>
                {totalItems}
              </span>
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>
              {fmtCompact(unallocatedAmount, locale)} {t('availableToAssign')}
            </p>
          </div>
          {open
            ? <ChevronUp size={18} color="var(--c-muted)" />
            : <ChevronDown size={18} color="var(--c-muted)" />
          }
        </button>

        {open && (
          <div style={{
            background: 'var(--c-card)',
            border: '1px solid var(--c-line)',
            borderRadius: 'var(--r-card)',
            boxShadow: 'var(--shadow-card)',
            overflow: 'hidden',
            padding: '4px 14px',
          }}>
            <p style={{ margin: 0, padding: '8px 0', fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.5, borderBottom: '1px solid var(--c-line)' }}>
              {t('unallocatedHint')}
            </p>
            {renderRows('12px 0')}
            {renderChooser('12px 0')}
          </div>
        )}
      </section>

      {chosenSheet}

      {/* Mobile: bottom sheet overlay */}
      {actionTarget && (
        <div
          data-testid="action-sheet"
          // A selection dragged out of the panel releases here; that is not a
          // click-away, and it used to close the sheet mid-edit.
          {...clickAway(closeAction)}
          style={{
            position: 'fixed', inset: 0,
            background: 'rgba(15, 23, 42, 0.2)',
            zIndex: 300,
            display: 'flex', alignItems: 'flex-end',
            animation: 'fade-in 180ms ease',
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={actionName}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              background: 'var(--c-card)',
              borderRadius: '20px 20px 0 0',
              padding: '12px 16px calc(env(safe-area-inset-bottom) + 20px)',
              animation: 'slide-up 220ms cubic-bezier(0.2, 0.8, 0.2, 1)',
              boxShadow: `${SHEET_FILL}, 0 -8px 24px rgba(0,0,0,0.08)`,
            }}
          >
            <div style={{ width: 36, height: 4, borderRadius: 2, background: 'var(--c-line)', margin: '0 auto 16px' }} />
            {actionPopupContent}
          </div>
        </div>
      )}
    </>
  )
}
