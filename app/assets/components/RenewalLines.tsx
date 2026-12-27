import { renewalLines, type LedgerTransaction } from '@/features/dashboard/transactionUtils'

/** Under a renewal's row: where its new principal came from. */
export function RenewalLines({ tx, isVi }: { tx: Pick<LedgerTransaction, 'renewal' | 'amount_vnd'>; isVi: boolean }) {
  if (!tx.renewal) return null
  return (
    <div data-testid="renewal-lines" className="tabular" style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 2, lineHeight: 1.5 }}>
      {renewalLines(tx.renewal, tx.amount_vnd, isVi).map(([label, value]) => <div key={label}>{label}: {value}</div>)}
    </div>
  )
}
