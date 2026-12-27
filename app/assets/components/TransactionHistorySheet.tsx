'use client'

import { fmtTxDate } from '@/features/dashboard/transactionUtils'
import { useRef } from 'react'
import { ChevronLeft, ArrowUpRight, ArrowDownRight, Plus } from 'lucide-react'
import { useLocale } from 'next-intl'
import { fmtCompact, fmtNav, fmtPct } from '@/lib/formatters'
import { gainTone } from '@/lib/gainTone'
import { HoldingProfit } from './ProfitDetails'
import { TxRowsSkeleton } from './Skeletons'
import LoadError from './LoadError'
import { useDialogMount } from '@/components/ui/useDialogMount'
import { useDialogA11y } from '@/components/ui/useDialogA11y'
import { PAGE_FILL } from '@/components/ui/sheetFill'
import { fmtFundUnits, fundUnitRule, isFinerThanRule, type FundKind } from '@/lib/fundUnits'
import UnitsCheck from './UnitsCheck'

export interface PurchaseHistoryRow {
  purchase_date: string
  units: number | null
  /** Worked out from a reference NAV, not read off the confirmation. */
  units_estimated?: boolean | null
  nav_at_purchase: number | null
}

const TITLE_ID = 'transaction-history-title'

interface Props {
  open: boolean
  onClose: () => void
  fundName: string
  /** Decides how finely its units are written. */
  fund?: FundKind
  currentNAV: number
  quantity: number
  currentValue: number
  purchasePrice: number
  /** What the units held cost, fees included. */
  costBasis?: number
  /** Made by the units already sold. */
  realized?: number
  profitLoss: number
  profitLossPercentage: number
  purchaseHistory: PurchaseHistoryRow[]
  loading?: boolean
  /** The history fetch failed — show a retry state instead of "no history". */
  error?: boolean
  onRetry?: () => void
  onAddTransaction?: () => void
}

export default function TransactionHistorySheet({
  open, onClose,
  fundName, fund = {}, currentNAV, quantity, currentValue, purchasePrice, costBasis, realized,
  profitLoss, profitLossPercentage, purchaseHistory, loading, error, onRetry, onAddTransaction,
}: Props) {
  const locale = useLocale()
  const isVI = locale === 'vi'
  const mounted = useDialogMount(open)

  // Applied directly rather than through DialogShell: this sheet IS the fixed
  // element — full-screen, its own scroll container, no scrim and so no
  // click-away. What it owes a keyboard user is the same either way (#688).
  const panelRef = useRef<HTMLDivElement>(null)
  useDialogA11y(panelRef, open && mounted, onClose)

  if (!mounted) return null

  const rule = fundUnitRule(fund)
  const isPositive = profitLoss >= 0
  const totalInvested = costBasis ?? quantity * purchasePrice

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      // The fund heading below is the name; pointing at it keeps one name rather
      // than a second copy that can drift.
      aria-labelledby={TITLE_ID}
      style={{
        position: 'fixed', inset: 0, zIndex: 200,
        boxShadow: PAGE_FILL,
        background: 'var(--c-canvas)',
        animation: open
          ? 'pop-in 220ms cubic-bezier(0.2, 0.8, 0.2, 1)'
          : 'fade-out 180ms ease forwards',
        overflowY: 'auto',
      }}
    >
      {/* Header */}
      <div style={{
        position: 'sticky', top: 0, zIndex: 10,
        background: 'var(--c-canvas)',
        padding: '14px 16px 10px',
        borderBottom: '1px solid transparent',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 32 }}>
          <button
            onClick={onClose}
            aria-label={isVI ? 'Quay lại' : 'Back'}
            data-testid="history-back-btn"
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              padding: 6, color: 'var(--c-ink)',
              display: 'flex', alignItems: 'center', flexShrink: 0,
            }}
          >
            <ChevronLeft size={20} />
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{
              fontSize: 11, color: 'var(--c-muted)', letterSpacing: '0.06em',
              textTransform: 'uppercase', fontWeight: 600,
            }}>
              {isVI ? 'Khoản nắm giữ' : 'Holding'}
            </div>
            <h1 id={TITLE_ID} style={{
              margin: 0, fontSize: 22, fontWeight: 600,
              letterSpacing: '-0.015em', color: 'var(--c-ink)',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              {fundName}
            </h1>
          </div>
        </div>
      </div>

      <div style={{ padding: '16px 16px calc(env(safe-area-inset-bottom,0) + 40px)', display: 'grid', gap: 12 }}>
        {/* Hero — current value + gain */}
        <div style={{ background: 'var(--c-card)', borderRadius: 16, padding: 18, boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
          <p style={{ fontSize: 12, color: 'var(--c-muted)', marginBottom: 4 }}>
            {isVI ? 'Giá trị hiện tại' : 'Current value'}
          </p>
          <p style={{
            fontSize: 30, fontWeight: 700, color: 'var(--c-ink)',
            fontVariantNumeric: 'tabular-nums', lineHeight: 1.2, letterSpacing: '-0.02em',
          }}>
            {fmtCompact(currentValue, locale)}
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
            <span style={{
              display: 'inline-flex', alignItems: 'center', gap: 3,
              padding: '2px 7px', borderRadius: 999, fontSize: 12, fontWeight: 600,
              ...gainTone(profitLossPercentage),
              fontVariantNumeric: 'tabular-nums',
            }}>
              {isPositive
                ? <ArrowUpRight size={12} strokeWidth={2.2} />
                : <ArrowDownRight size={12} strokeWidth={2.2} />}
              {fmtPct(profitLossPercentage, isVI)}
            </span>
            <span style={{
              fontSize: 13, fontVariantNumeric: 'tabular-nums',
              color: isPositive ? 'var(--c-pos)' : 'var(--c-neg)',
            }}>
              {isPositive ? '+' : ''}{fmtCompact(profitLoss, locale)}
            </span>
          </div>
          <HoldingProfit gain={profitLoss} realized={realized} isVi={isVI} style={{ marginTop: 6 }} />
        </div>

        {/* Stats — 3 cols matching design */}
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1,
          background: 'var(--c-line)', borderRadius: 12, overflow: 'hidden',
        }}>
          {[
            { label: isVI ? 'Giá vốn còn giữ' : 'Cost held', value: fmtCompact(totalInvested, locale) },
            { label: isVI ? 'Số CCQ' : 'Units', value: fmtFundUnits(quantity, rule) },
            { label: 'NAV', value: fmtNav(currentNAV) },
          ].map(({ label, value }) => (
            <div key={label} style={{ background: 'var(--c-card)', padding: '10px 12px' }}>
              <div style={{ fontSize: 11, color: 'var(--c-muted)', marginBottom: 2 }}>{label}</div>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-ink)', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
            </div>
          ))}
        </div>

        <UnitsCheck units={quantity} fund={fund} />

        {/* Transaction history */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '4px 0 10px' }}>
            <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-ink)', margin: 0 }}>
              {isVI ? 'Lịch sử giao dịch' : 'Transaction history'}
            </p>
            <button
              onClick={onAddTransaction}
              aria-label={isVI ? 'Thêm giao dịch' : 'Add transaction'}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 4,
                padding: '4px 8px', borderRadius: 8, border: 'none',
                background: 'transparent', color: 'var(--c-muted)',
                fontSize: 12, fontWeight: 500, cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              <Plus size={12} strokeWidth={2.4} />
              {isVI ? 'Thêm giao dịch' : 'Add transaction'}
            </button>
          </div>
          <div style={{ background: 'var(--c-card)', borderRadius: 16, padding: '0 14px', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
            {loading && <TxRowsSkeleton />}
            {!loading && error && (
              <LoadError isVI={isVI} onRetry={() => onRetry?.()} />
            )}
            {!loading && !error && purchaseHistory.length === 0 && (
              <p style={{ color: 'var(--c-muted)', fontSize: 14, textAlign: 'center', padding: '24px 0' }}>
                {isVI ? 'Chưa có lịch sử giao dịch' : 'No transaction history'}
              </p>
            )}
            {!loading && !error && purchaseHistory.map((row, i) => {
              const amountPaid = row.units != null && row.nav_at_purchase != null
                ? Math.round(row.units * row.nav_at_purchase)
                : null
              return (
                <div
                  key={i}
                  style={{
                    padding: '12px 0',
                    borderBottom: i === purchaseHistory.length - 1 ? 'none' : '1px solid var(--c-line)',
                    display: 'flex', alignItems: 'center', gap: 10,
                  }}
                >
                  <div style={{
                    width: 30, height: 30, borderRadius: 6, flexShrink: 0,
                    background: 'var(--c-flow-tint)', color: 'var(--c-flow)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    <ArrowUpRight size={14} strokeWidth={2.2} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--c-ink)' }}>
                      {isVI ? 'Mua' : 'Buy'}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 1, fontVariantNumeric: 'tabular-nums' }}>
                      {fmtTxDate(row.purchase_date, locale)}
                      {row.units != null && <>{' · '}{fmtFundUnits(row.units, rule)} {isVI ? 'CCQ' : 'units'}{row.units_estimated && (isVI ? ' (ước tính)' : ' (estimated)')}{isFinerThanRule(row.units, rule) && ' · '}<UnitsCheck units={row.units} fund={fund} brief /></>}
                    </div>
                  </div>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-pos)', fontVariantNumeric: 'tabular-nums' }}>
                    {amountPaid != null ? `+${fmtCompact(amountPaid, locale)}` : '—'}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
