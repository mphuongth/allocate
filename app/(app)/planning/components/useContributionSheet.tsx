'use client'

import { useState } from 'react'
import AddTransactionSheet, { type EditableTransaction, type PrefillTransaction } from '@/app/assets/components/AddTransactionSheet'
import type { PlanLineContext, RecordContext } from '@/app/assets/components/addTransactionModel'
import { contributionProgress, type GoalItem, type GoalRow } from '@/lib/planning'
import type { FundInvestment, MonthlyPlan } from '@/features/planning/contracts'
import { buildBuyEdit, buildContributionPrefill, buildRecordContext, depositToast, pendingRecurringOf } from '../usePlanningActions'

interface SheetTarget {
  /** The month's planned purchase, completed in place. */
  edit?: EditableTransaction
  /** A contribution of its own. */
  prefill?: PrefillTransaction
  pending: Array<{ name: string; amount: number }>
  record: RecordContext | null
  line: PlanLineContext | null
}

// Where both plan views record money: the canonical Add-Transaction sheet, told
// which line of the plan it is for. A line takes as many recordings as it needs;
// none of them changes what the line plans.
export function useContributionSheet({ plan, investments, month, year, isVI, desktop, onRefresh, onToast }: {
  plan: MonthlyPlan | null
  investments: FundInvestment[]
  month: number
  year: number
  isVI: boolean
  desktop?: boolean
  onRefresh: () => void
  onToast: (msg: string) => void
}) {
  const [target, setTarget] = useState<SheetTarget | null>(null)
  const planId = plan?.id ?? null
  const ym = `${year}-${String(month).padStart(2, '0')}`

  /** The goal header's "+": log any contribution toward the goal. */
  function openContribution(row: GoalRow) {
    setTarget({ prefill: buildContributionPrefill(row, planId), pending: pendingRecurringOf(row), record: null, line: null })
  }

  /** A line's own "Record", first or further: opens at what the line still misses. */
  function openLine(row: GoalRow, item: GoalItem) {
    const contributed = item.contributed ?? 0
    const amount = contributionProgress(item.amount, contributed).remaining || null
    if (item.isRecurring) {
      setTarget({
        // A recurring saving is a bank deposit, told which saving and month it
        // records — it starts on the linked book (#782).
        prefill: buildContributionPrefill(row, planId, { asset_type: 'bank', amount_vnd: amount }),
        pending: [],
        record: buildRecordContext(item, month, year, planId),
        line: { name: item.name, ym, planned: item.amount, contributed },
      })
      return
    }
    const goalId = row.isUnallocated ? null : row.goalId
    const line = { name: item.name, ym, planned: item.amount, contributed, fundId: item.fundId, goalId }
    // Saving completes the seeded row while it still waits (a PUT, so the plan
    // never holds the purchase twice); after that every purchase is its own.
    const edit = buildBuyEdit(item.transactionId, investments)
    setTarget(edit
      ? { edit: { ...edit, amount_vnd: amount ?? 0 }, pending: [], record: null, line }
      : { prefill: buildContributionPrefill(row, planId, { asset_type: 'fund', fund_id: item.fundId, amount_vnd: amount }), pending: [], record: null, line })
  }

  const close = () => setTarget(null)
  const sheet = (
    <AddTransactionSheet
      open={!!target}
      existing={target?.edit ?? null}
      prefill={target?.prefill ?? null}
      depositOnly={!!target?.prefill}
      pendingRecurring={target?.pending ?? []}
      record={target?.record ?? null}
      planLine={target?.line ?? null}
      planYm={plan ? ym : null}
      desktop={desktop}
      onClose={close}
      // The buy we were editing is gone: reload the plan so the list stops
      // offering a row the server no longer has (#721).
      onStale={() => { close(); onRefresh() }}
      ownToast
      onSaved={(summary) => {
        const wasBuy = !!target?.line?.fundId
        close()
        onRefresh()
        onToast(wasBuy ? (isVI ? 'Đã ghi nhận giao dịch mua' : 'Purchase recorded') : depositToast(summary, isVI))
      }}
    />
  )
  return { openContribution, openLine, sheet }
}
