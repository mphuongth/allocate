'use client'

// Deleting a one-off "other" expense, shared by the mobile and desktop plan: the
// question, the request and its outcome. Each view only draws the row's button.
import { useState } from 'react'
import { toast } from 'sonner'
import { fmt } from '@/lib/formatters'
import DeleteConfirm from '@/components/ui/DeleteConfirm'
import type { OtherExpense } from '@/features/planning/contracts'
import { deleteOtherExpense } from '../planActions'

export function useDeleteOtherExpense({ planId, isVI, variant, onDeleted, onToast }: {
  planId: string | undefined
  isVI: boolean
  variant: 'modal' | 'sheet'
  onDeleted: (id: string) => void
  onToast: (msg: string) => void
}) {
  const [target, setTarget] = useState<OtherExpense | null>(null)
  const [deleting, setDeleting] = useState(false)

  async function confirm() {
    if (!planId || !target) return
    setDeleting(true)
    const r = await deleteOtherExpense(planId, target.id)
    setDeleting(false)
    // Refused: the question stays open, so the user can try again.
    if (!r.ok) { toast.error(isVI ? 'Có lỗi, vui lòng thử lại' : 'Something went wrong — please try again'); return }
    setTarget(null)
    onDeleted(target.id)
    onToast(isVI ? 'Đã xoá khoản chi' : 'Expense deleted')
  }

  const dialog = target && (
    <DeleteConfirm
      variant={variant}
      testIdPrefix="oe"
      title={isVI ? 'Xoá khoản chi?' : 'Delete expense?'}
      description={isVI
        ? `“${target.description}” (${fmt(target.amount_vnd)}) sẽ bị xoá khỏi kế hoạch tháng này.`
        : `“${target.description}” (${fmt(target.amount_vnd)}) is removed from this month’s plan.`}
      cancelLabel={isVI ? 'Huỷ' : 'Cancel'}
      confirmLabel={isVI ? 'Xoá' : 'Delete'}
      deletingLabel={isVI ? 'Đang xoá...' : 'Deleting...'}
      deleting={deleting}
      onCancel={() => { if (!deleting) setTarget(null) }}
      onConfirm={confirm}
    />
  )

  return { askDelete: setTarget, dialog }
}
