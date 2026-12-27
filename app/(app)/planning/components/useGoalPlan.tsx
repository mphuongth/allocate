'use client'

import { useState } from 'react'
import TransactionLedgerSheet from '@/app/assets/components/TransactionLedgerSheet'
import type { GoalItem, GoalRow } from '@/lib/planning'
import type { Goal } from '@/features/planning/contracts'
import { goalPlan, goalsWithoutPlan, monthPlan, type GoalPlan } from '@/features/planning/goalPlan'
import { monthPhrase } from '@/features/planning/planModel'
import { businessYearMonth } from '@/lib/dates'
import type { usePlanningActions } from '../usePlanningActions'
import type { useContributionSheet } from './useContributionSheet'
import type { useParkDca } from './useParkDca'
import GoalPlanSection from './GoalPlanSection'

export interface RecurringTarget {
  tab: 'saving' | 'dca'
  /** Open on this item's form. */
  editId?: string
  /** Open on taking this paused item up again. */
  resumeId?: string
  /** Open on an empty form for this goal. */
  goalId?: string
}

const storeKey = (ym: string) => `cairn.plan.goals.${ym}`
function readChoices(ym: string): Record<string, boolean> {
  try { return JSON.parse(sessionStorage.getItem(storeKey(ym)) ?? '{}') } catch { return {} }
}

/**
 * Which goals are open, and their order. A goal that still misses money comes first
 * and opened, as the month was when it was first shown: recording the last of it must
 * not close or move the goal under the user's hand. What the user opened or closed
 * wins, and is still so when they come back.
 */
function useGoalOrder(ym: string, plans: GoalPlan[]) {
  const [seen, setSeen] = useState<{ ym: string; chosen: Record<string, boolean>; first: Record<string, boolean> }>({ ym: '', chosen: {}, first: {} })
  const known = seen.ym === ym ? seen : { ym, chosen: readChoices(ym), first: {} }
  const news = plans.filter((p) => !(p.goal.goalId in known.first))
  if (news.length > 0) {
    setSeen({ ...known, first: { ...known.first, ...Object.fromEntries(news.map((p) => [p.goal.goalId, p.missing > 0])) } })
  }
  const missingFirst = (p: GoalPlan) => known.first[p.goal.goalId] ?? p.missing > 0
  const isOpen = (goalId: string) => known.chosen[goalId] ?? known.first[goalId] ?? false
  return {
    ordered: [...plans.filter(missingFirst), ...plans.filter((p) => !missingFirst(p))],
    isOpen,
    toggle: (goalId: string) => {
      const chosen = { ...known.chosen, [goalId]: !isOpen(goalId) }
      setSeen({ ...known, chosen })
      try { sessionStorage.setItem(storeKey(ym), JSON.stringify(chosen)) } catch { /* kept for this visit only */ }
    },
  }
}

/** The plan by goal with everything its lines can do, for either layout. */
export function useGoalPlan({ desktop, isVI, year, month, ready, byGoal, goals, actions, contribution, park, onAdjust, onManage, onChanged, onCreateGoal }: {
  desktop: boolean
  isVI: boolean
  year: number
  month: number
  /** The month on screen is loaded. */
  ready: boolean
  byGoal: GoalRow[]
  goals: Goal[]
  actions: ReturnType<typeof usePlanningActions>
  contribution: ReturnType<typeof useContributionSheet>
  park: ReturnType<typeof useParkDca>
  onAdjust: (item: GoalItem) => void
  onManage: (target: RecurringTarget) => void
  onChanged: () => void
  onCreateGoal: () => void
}) {
  const now = businessYearMonth()
  const future = year * 12 + month > now.year * 12 + now.month
  const when = monthPhrase(month, year, isVI)
  const plans = ready ? byGoal.map((g) => goalPlan(g, future)) : []
  const { ordered, isOpen, toggle } = useGoalOrder(`${year}-${String(month).padStart(2, '0')}`, plans)
  const [ledger, setLedger] = useState<{ title: string; params: Record<string, string>; empty: string } | null>(null)
  const [ledgerOpen, setLedgerOpen] = useState(false)
  const show = (scope: NonNullable<typeof ledger>) => { setLedger(scope); setLedgerOpen(true) }

  const history = (item: GoalItem) => show({
    title: isVI ? `Lịch sử đóng góp · ${item.name}` : `Contributions · ${item.name}`,
    params: item.recurringId ? { recurring_saving_id: item.recurringId } : { fund_id: item.fundId! },
    empty: isVI ? 'Chưa có khoản góp nào được ghi nhận.' : 'Nothing recorded yet.',
  })
  const section = (
    <GoalPlanSection
      desktop={desktop} isVI={isVI} when={when} future={future}
      plans={ordered} noPlan={ready ? goalsWithoutPlan(goals, byGoal) : []}
      isOpen={isOpen} onToggle={toggle} onCreateGoal={onCreateGoal}
      h={{
        record: contribution.openLine,
        contribute: contribution.openContribution,
        history,
        transactions: (item) => item.txIds?.length
          ? show({
            title: isVI ? `Đã góp ${when} · ${item.name}` : `${item.name} · ${when}`,
            params: { ids: item.txIds.slice(0, 100).join(',') },
            empty: isVI ? 'Không còn giao dịch nào.' : 'Nothing left.',
          })
          : history(item),
        adjust: onAdjust,
        editPlan: (item) => onManage(item.recurringId ? { tab: 'saving', editId: item.recurringId } : { tab: 'dca', editId: item.fundId ?? undefined }),
        resume: (item) => onManage(item.recurringId ? { tab: 'saving', resumeId: item.recurringId } : { tab: 'dca', resumeId: item.fundId ?? undefined }),
        restoreAmount: (item) => item.isFundDca ? actions.restoreDcaAmount(item) : actions.restoreRecurring(item),
        skip: (item) => item.isFundDca ? actions.skipDca(item) : actions.skipRecurring(item),
        include: (item) => item.isFundDca ? actions.restoreDca(item) : actions.restoreRecurring(item),
        park: (goal, item) => park.openPark(item, goal.items),
        unpark: (goal, item) => park.askUnpark(item, goal.items),
        setUp: (goal) => onManage({ tab: 'saving', goalId: goal.goal_id }),
      }}
    />
  )
  return {
    section,
    totals: monthPlan(plans),
    when,
    dialogs: <TransactionLedgerSheet open={ledgerOpen} desktop={desktop} locale={isVI ? 'vi' : 'en'} scope={ledger} onClose={() => setLedgerOpen(false)} onChanged={onChanged} />,
  }
}
