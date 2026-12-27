'use client'

import { useState, useEffect, useCallback } from 'react'
import { displayYm, otherPlanYm } from '@/lib/planPeriod'
import { useTranslations } from 'next-intl'
import { Calendar, ArrowUpRight, ArrowDownRight, ArrowRight, PiggyBank, GitMerge, RefreshCw } from 'lucide-react'
import { fmtCompact } from '@/lib/formatters'
import TransactionLedgerSheet from './TransactionLedgerSheet'
import {
  type LedgerTransaction,
  type AssetType,
  txActionLabel,
  txDir,
  txPrimaryName,
  fmtTxDate,
  isClosedCycle,
  closedCycleLabel,
} from '@/features/dashboard/transactionUtils'
import { RenewalLines } from './RenewalLines'
import { TxRowsSkeleton } from './Skeletons'
import { Skeleton } from '@/components/ui/Skeleton'

// Asset-type badge colors for investment rows. Withdrawals use the negative
// color regardless of asset.
const ASSET_BADGE: Record<AssetType, string> = {
  fund: 'var(--c-accent-fund)',
  bank: 'var(--c-accent-bank)',
  stock: 'var(--c-accent-stock)',
  gold: 'var(--c-fund-gold)',
}

interface Props {
  locale: string
  /** Desktop renders an in-card header; mobile a section header above the card. */
  desktop?: boolean
  /** Bumped by the dashboard when it refetches, so the preview stays fresh. */
  refreshKey?: number
  /** Called after a mutation in the ledger so the dashboard can refresh. */
  onChanged?: () => void
}

export default function RecentActivityCard({ locale, desktop, refreshKey, onChanged }: Props) {
  const t = useTranslations('dashboard')
  const tt = useTranslations('transactions')
  const tc = useTranslations('common')
  const [txs, setTxs] = useState<LedgerTransaction[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [showLedger, setShowLedger] = useState(false)
  const [detail, setDetail] = useState<LedgerTransaction | null>(null)
  const [localKey, setLocalKey] = useState(0)

  const assetLabel = useCallback((tx: LedgerTransaction): string => {
    const a = tx.asset_type
    if (!a) return ''
    return tt(`asset${a.charAt(0).toUpperCase() + a.slice(1)}` as 'assetFund' | 'assetBank' | 'assetStock' | 'assetGold')
  }, [tt])

  useEffect(() => {
    let cancelled = false
    fetch('/api/v1/investment-transactions?limit=5&include_history=true')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json()
      })
      .then((data) => {
        if (cancelled) return
        setTxs(data.transactions ?? [])
        setTotal(data.total ?? 0)
        setFailed(false)
      })
      .catch(() => { if (!cancelled) setFailed(true) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [refreshKey, localKey])

  const retry = () => { setFailed(false); setLoading(true); setLocalKey((k) => k + 1) }

  // Only a count that has been read: "0 transactions" while the list is on its
  // way, or after it failed, reads as lost data.
  const count = loading ? <Skeleton width={72} height={10} /> : failed ? null : t('transactions', { count: total })

  const viewAll = (
    <button
      data-testid="recent-activity-view-all"
      onClick={() => setShowLedger(true)}
      className="cn-btn ghost"
      style={{ padding: '4px 8px', fontSize: 12, fontWeight: 600, color: 'var(--c-navy)', gap: 4 }}
    >
      {t('viewAll')}
      <ArrowRight size={13} />
    </button>
  )

  const rows = loading ? (
    <TxRowsSkeleton rows={3} />
  ) : failed ? (
    <div role="alert" style={{ padding: '20px 16px', fontSize: 13, color: 'var(--c-muted)', display: 'grid', justifyItems: 'center', gap: 10 }}>
      {t('recentActivityError')}
      <button onClick={retry} className="cn-btn" style={{ padding: '7px 14px', fontSize: 12 }}>{tc('tryAgain')}</button>
    </div>
  ) : total === 0 ? (
    <div style={{ padding: '20px 16px', fontSize: 13, color: 'var(--c-muted)', textAlign: 'center' }}>
      {t('recentActivityEmpty')}
    </div>
  ) : (
    txs.map((tx, i) => {
      // The arrow, the word and the sign give the direction; red and green are kept
      // for loss and gain. Held/merged settlements are muted.
      const { kind, tone, sign } = txDir(tx)
      const color = tone === 'muted' ? 'var(--c-muted)' : 'var(--c-flow)'
      const badgeColor = kind === 'investment' && !tx.renewal ? (ASSET_BADGE[tx.asset_type as AssetType] ?? 'var(--c-muted)') : color
      const badgeText = txActionLabel(tx, locale === 'vi')
      const DirIcon = tx.renewal ? RefreshCw : kind === 'held' ? PiggyBank : kind === 'consumed' ? GitMerge : kind === 'withdrawal' ? ArrowDownRight : ArrowUpRight
      const goalName = tx.savings_goals?.goal_name ?? tt('noGoal')
      return (
        <button
          key={tx.transaction_id}
          type="button"
          data-testid="recent-activity-row"
          aria-haspopup="dialog"
          onClick={() => setDetail(tx)}
          className="hover:bg-[var(--c-card-2)]"
          style={{ width: '100%', textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 12, padding: '11px 14px', borderBottom: i < txs.length - 1 ? '1px solid var(--c-line)' : 'none' }}
        >
          <div style={{ width: 30, height: 30, borderRadius: 8, background: `color-mix(in srgb, ${color} 12%, transparent)`, color, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <DirIcon size={14} strokeWidth={2.2} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 11, fontWeight: 700, padding: '1px 6px', borderRadius: 999, color: badgeColor, background: `color-mix(in srgb, ${badgeColor} 12%, transparent)`, flexShrink: 0 }}>
                {badgeText}
              </span>
              <span style={{ fontSize: 12, color: 'var(--c-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {txPrimaryName(tx, assetLabel(tx))}
              </span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 2 }}>
              {goalName} · {fmtTxDate(tx.investment_date, locale)}{otherPlanYm(tx) && ` · ${tt('planMonthShort', { month: displayYm(otherPlanYm(tx)) })}`}{isClosedCycle(tx) && ` · ${closedCycleLabel(locale === 'vi')}`}
            </div>
            <RenewalLines tx={tx} isVi={locale === 'vi'} />
          </div>
          <span className="tabular" style={{ fontSize: 12, fontWeight: 600, color, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
            {sign}{fmtCompact(tx.amount_vnd, locale)}
          </span>
        </button>
      )
    })
  )

  const ledger = (
    <TransactionLedgerSheet
      open={showLedger}
      desktop={desktop}
      locale={locale}
      onClose={() => setShowLedger(false)}
      preview={txs}
      detail={detail}
      onDetailClose={() => setDetail(null)}
      onChanged={() => { setLocalKey((k) => k + 1); onChanged?.() }}
    />
  )

  // Mobile: section header above the card (matches Goals / Insurance sections).
  if (!desktop) {
    return (
      <section data-testid="recent-activity">
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, letterSpacing: '-0.01em' }}>{t('recentActivity')}</h2>
            <div style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>{count}</div>
          </div>
          {viewAll}
        </div>
        <div className="cn-card" style={{ overflow: 'hidden' }}>{rows}</div>
        {ledger}
      </section>
    )
  }

  // Desktop: in-card header with the calendar icon.
  return (
    <section data-testid="recent-activity" style={{
      background: 'var(--c-card)',
      border: '1px solid var(--c-line)',
      borderRadius: 'var(--r-card)',
      boxShadow: 'var(--shadow-card)',
      overflow: 'hidden',
    }}>
      <div style={{ padding: '13px 16px', borderBottom: (loading || failed || total > 0) ? '1px solid var(--c-line)' : 'none', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <div style={{ width: 32, height: 32, borderRadius: 8, background: 'var(--c-card-2)', color: 'var(--c-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Calendar size={15} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{t('recentActivity')}</div>
            <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 1 }}>{count}</div>
          </div>
        </div>
        {viewAll}
      </div>
      {rows}
      {ledger}
    </section>
  )
}
