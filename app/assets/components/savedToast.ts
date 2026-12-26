import { toast } from 'sonner'
import { deleteTransaction } from './deleteTransaction'

/**
 * Says a transaction was saved, with the way back. `saved` is the server's answer:
 * deleting the purchase of a transfer takes the sale that paid for it along.
 */
export function savedToast(t: (key: string) => string, saved: { transaction_id?: string; purchase_id?: string } | null, refresh: () => void): void {
  const id = saved?.purchase_id ?? saved?.transaction_id
  // It stays long enough to be used, so on a wide screen it keeps off the page's
  // own "add" button, which is where the next entry starts.
  const position = window.matchMedia?.('(min-width: 768px)').matches ? 'bottom-right' as const : undefined
  toast.success(t('saved'), id ? {
    duration: 8000, position,
    action: {
      label: t('undo'),
      onClick: async () => {
        const undone = await deleteTransaction(id)
        if (undone.ok) toast.success(t('undone'))
        else toast.error(t('undoFailed'))
        // Refused can mean it is already gone, so the screen is reloaded either way.
        refresh()
      },
    },
  } : undefined)
}
