'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { fmt } from '@/lib/formatters'
import type { OpeningBalanceRow } from '@/lib/openingBalances'

async function setRemoved(id: string, removed: boolean): Promise<boolean> {
  try {
    return (await fetch(`/api/v1/recurring-opening-balances/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ removed }),
    })).ok
  } catch { return false }
}

/**
 * Takes one month out of a goal's opening balance: it was not saved after all, or
 * it is recorded as a deposit now and would count twice. With the way back.
 */
export function RemoveOpeningBalance({ id, amount, onChanged }: { id: string; amount: number; onChanged: () => void }) {
  const t = useTranslations('openingBalance')
  const isVI = useLocale() === 'vi'
  const [busy, setBusy] = useState(false)
  async function change(removed: boolean) {
    setBusy(true)
    const ok = await setRemoved(id, removed)
    setBusy(false)
    if (!ok) { toast.error(t('failed')); return }
    if (removed) toast.success(t('removed', { amount: fmt(amount) }), { duration: 8000, action: { label: isVI ? 'Hoàn tác' : 'Undo', onClick: () => change(false) } })
    onChanged()
  }
  return (
    <button type="button" data-testid="remove-opening-balance" className="cn-btn ghost" disabled={busy} onClick={() => change(true)}
      style={{ minHeight: 32, padding: '0 8px', margin: '2px 0 0 -8px', fontSize: 12, color: 'var(--c-navy)' }}>
      {t('remove')}
    </button>
  )
}

/** On the form that records a month: that month already counts for something, and what is recorded comes on top. */
export function OpeningBalanceNotice({ savingId, ym }: { savingId: string; ym: string }) {
  const t = useTranslations('openingBalance')
  const [found, setFound] = useState<{ ym: string; amount: number } | null>(null)
  useEffect(() => {
    let live = true
    fetch(`/api/v1/recurring-opening-balances?month=${ym}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { balances: [] }))
      .then(({ balances }: { balances: OpeningBalanceRow[] }) => {
        const amount = (balances ?? []).filter((b) => b.saving_id === savingId).reduce((sum, b) => sum + b.amount_vnd, 0)
        if (live) setFound(amount > 0 ? { ym, amount } : null)
      })
      // It only warns; the form works without it.
      .catch(() => {})
    return () => { live = false }
  }, [savingId, ym])
  if (!found || found.ym !== ym) return null
  return (
    <p data-testid="opening-balance-notice" style={{ margin: 0, background: 'var(--c-warn-tint)', borderRadius: 10, padding: '9px 12px', fontSize: 13, lineHeight: 1.5, color: 'var(--c-ink)' }}>
      {t('notice', { month: `${ym.slice(5)}/${ym.slice(0, 4)}`, amount: fmt(found.amount) })}
    </p>
  )
}
