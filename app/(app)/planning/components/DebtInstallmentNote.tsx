import { Check } from 'lucide-react'
import { debtInstallmentNote } from '@/features/planning/planModel'

/** The line under a debt's installment: paid, or where the debt is edited. */
export default function DebtInstallmentNote({ paid, isVI }: { paid?: boolean; isVI: boolean }) {
  if (!paid) return debtInstallmentNote(isVI)
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--c-pos)', fontWeight: 600 }}>
      <Check size={12} aria-hidden />{isVI ? 'Trả nợ · đã trả' : 'Debt · paid'}
    </span>
  )
}
