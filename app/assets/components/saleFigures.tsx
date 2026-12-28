import type { CSSProperties, ReactNode } from 'react'
import { fmt } from '@/lib/formatters'
import type { Profit } from '@/lib/profit'
import type { SaleContext, SaleImpact, UndoBlock } from '@/lib/saleEdit'

// What the edit and the delete of a move show alike: GET /investment-transactions/:id/sale
// and the rows its figures are read in.

export interface LoadedSale {
  sale: SaleContext
  now: { netWorth: number; profit: Profit; goals: { goalId: string; name: string; value: number; target: number | null }[] }
  undo: { blocked: UndoBlock | null; impact: SaleImpact }
}

export const signedVnd = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v))}`
export const tone = (v: number) => (v === 0 ? undefined : v > 0 ? 'var(--c-pos)' : 'var(--c-neg)')
export const figureCard: CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10, padding: 12, borderRadius: 12, border: '1px solid var(--c-line)', background: 'var(--c-card-2)' }

export function FigureRow({ label, value, strong, color, testId }: { label: string; value: ReactNode; strong?: boolean; color?: string; testId?: string }) {
  return (
    <div data-testid={testId} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '2px 12px', fontSize: 13, lineHeight: 1.45, fontWeight: strong ? 600 : undefined }}>
      <span style={{ color: strong ? undefined : 'var(--c-muted)', minWidth: 0, overflowWrap: 'anywhere' }}>{label}</span>
      <span className="tabular" style={{ marginLeft: 'auto', textAlign: 'right', color }}>{value}</span>
    </div>
  )
}

export function FigureChange({ before, delta, money }: { before: number | null; delta: number; money: (v: number) => string }) {
  return <>{before != null && <>{money(before)} → {money(before + delta)} </>}<span style={{ color: tone(delta) }}>{before != null ? `(${signedVnd(delta)})` : signedVnd(delta)}</span></>
}
