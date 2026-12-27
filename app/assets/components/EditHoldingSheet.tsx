'use client'

import { useEffect, useState } from 'react'
import { useLocale } from 'next-intl'
import { ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
import { fmt } from '@/lib/formatters'
import { CairnLoader } from '@/components/ui/CairnLoader'
import type { InvRow } from '@/features/dashboard/contracts'
import AddTransactionSheet, { type EditableTransaction } from './AddTransactionSheet'
import { DebtDialog } from './debtShared'
import { fmtTxDate } from '@/features/dashboard/transactionUtils'

/** A holding, named by the transactions that make it up. A fund's are looked up. */
export type EditHoldingTarget =
  | { fundId: string; goalId: string | null }
  | { transactionIds: string[] }

/** The target for a goal's holding row, or null when its type has no edit form. */
export function editTargetFor(inv: InvRow, goalId: string): EditHoldingTarget | null {
  if (inv.type === 'stock') return null
  if (inv.type === 'fund') return inv.fund ? { fundId: inv.fund.fundId, goalId } : { transactionIds: [inv.id] }
  return { transactionIds: inv.tranches?.map((t) => t.id) ?? [inv.id] }
}

// The route takes at most this many ids in one request.
const IDS_PER_REQUEST = 100

async function getJson(url: string) {
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(url)
  return res.json()
}

async function loadPurchases(target: EditHoldingTarget): Promise<EditableTransaction[]> {
  const ids = 'transactionIds' in target
    ? target.transactionIds
    : ((await getJson(`/api/v1/fund-investments?fund_id=${target.fundId}`)) as { id: string; goal_id: string | null }[])
        .filter((r) => (r.goal_id ?? null) === target.goalId)
        .map((r) => r.id)
  const pages: string[][] = []
  for (let i = 0; i < ids.length; i += IDS_PER_REQUEST) pages.push(ids.slice(i, i + IDS_PER_REQUEST))
  const results = await Promise.all(pages.map((page) =>
    getJson(`/api/v1/investment-transactions?ids=${page.join(',')}&limit=${IDS_PER_REQUEST}`)))
  return (results.flatMap((r) => r.transactions ?? []) as (EditableTransaction & { transaction_type: string })[])
    // Sales are corrected from the history, not in the purchase form.
    .filter((tx) => tx.transaction_type !== 'withdrawal')
    .sort((a, b) => (a.investment_date < b.investment_date ? 1 : -1))
}

/**
 * "Edit" on a holding (#858): the edit form of its transaction. A fund or an
 * accumulating book is several transactions, so the user says which one first.
 */
export default function EditHoldingSheet({ target, onClose, onSaved, desktop }: {
  target: EditHoldingTarget | null
  onClose: () => void
  onSaved: () => void
  desktop: boolean
}) {
  const locale = useLocale()
  const isVi = locale === 'vi'
  // Both remember the target they belong to, so a new one starts clean.
  const [loaded, setLoaded] = useState<{ target: EditHoldingTarget; rows: EditableTransaction[] } | null>(null)
  const [picked, setPicked] = useState<{ target: EditHoldingTarget; row: EditableTransaction } | null>(null)

  const failed = isVi ? 'Không tải được giao dịch. Vui lòng thử lại.' : 'Could not load the transaction. Please try again.'
  useEffect(() => {
    if (!target) return
    let stale = false
    loadPurchases(target)
      .then((rows) => {
        if (stale) return
        if (rows.length === 0) throw new Error('no transactions')
        setLoaded({ target, rows })
      })
      .catch(() => {
        if (stale) return
        toast.error(failed)
        onClose()
      })
    return () => { stale = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- one load per target; onClose is a new arrow every render
  }, [target])

  const rows = target && loaded?.target === target ? loaded.rows : null
  const only = rows?.length === 1 ? rows[0] : null
  const editing = only ?? (target && picked?.target === target ? picked.row : null)
  const done = () => { onClose(); onSaved() }

  return (
    <>
      {target && !editing && (
        <DebtDialog
          desktop={desktop}
          titleId="edit-holding-title"
          title={rows ? (isVi ? 'Chọn giao dịch cần sửa' : 'Choose a transaction to edit') : (isVi ? 'Sửa giao dịch' : 'Edit transaction')}
          closeLabel={isVi ? 'Đóng' : 'Close'}
          onClose={onClose}
          dismissOnClickAway
          gap={8}
        >
          {!rows && <div style={{ display: 'flex', justifyContent: 'center', padding: 24 }}><CairnLoader label={isVi ? 'Đang tải' : 'Loading'} size={24} variant="muted" /></div>}
          {rows?.map((row) => (
            <button
              key={row.transaction_id}
              type="button"
              data-testid="edit-holding-choice"
              onClick={() => setPicked({ target, row })}
              style={{
                width: '100%', textAlign: 'left', padding: '12px 14px', minHeight: 44,
                background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 12,
                cursor: 'pointer', fontFamily: 'inherit', color: 'var(--c-ink)',
                display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, fontVariantNumeric: 'tabular-nums',
              }}
            >
              <span style={{ flex: 1 }}>{fmtTxDate(row.investment_date, locale)}</span>
              <span style={{ fontWeight: 600 }}>{fmt(row.amount_vnd)}</span>
              <ChevronRight size={14} color="var(--c-muted)" />
            </button>
          ))}
        </DebtDialog>
      )}
      <AddTransactionSheet
        open={!!editing}
        existing={editing}
        // Leaving one of several goes back to the list it was picked from.
        onClose={() => (only ? onClose() : setPicked(null))}
        onSaved={done}
        onStale={done}
        desktop={desktop}
      />
    </>
  )
}
