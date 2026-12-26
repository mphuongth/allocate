import type { InvRow } from './goalDetailShared'
import type { SellItem } from '@/features/dashboard/contracts'
import { sellItemForFund } from '@/features/dashboard/dashboardModel'

// Map a goal-detail investment row to the payload SellWithdrawSheet expects.
// Shared by GoalDetailSheet (mobile) and DesktopGoalDetail so both open the same
// canonical sell/withdraw sheet instead of a per-surface reimplementation (#467).
// Type-only imports keep this a leaf module (no runtime cycle with SellWithdrawSheet).
export function invToSellItem(inv: InvRow): SellItem {
  // Through the same builder as every other surface, so a sale here takes the
  // same basis out of the bucket (#587).
  if (inv.fund) return sellItemForFund(inv.fund)
  const navPerUnit = inv.units && inv.units > 0 ? inv.value / inv.units : undefined
  return {
    type: inv.type as 'bank' | 'gold' | 'stock',
    name: inv.name,
    currentValue: inv.value,
    units: inv.units ?? undefined,
    navPerUnit,
    gainPct: inv.gainPct ?? undefined,
    // The deposit rate drives the sheet's summary / early-withdrawal context.
    interestRate: inv.interestRate ?? undefined,
    transactionId: inv.id, // for a book this is the anchor (= deposit_group_id)
    purchasePrice: inv.principal ?? inv.value,
    depositGroupId: inv.depositGroupId ?? null,
    expiryDate: inv.expiryDate, investmentDate: inv.investmentDate,
  }
}
