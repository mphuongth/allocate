'use client'

// Asks before a move between tracked assets is deleted. It is undone whole, so the
// question names everything that goes: what was sold, what was bought with it, and
// what the figures will be. When something since rests on the move it says what, and
// offers nothing that would fail.

import { useEffect, useState, type CSSProperties } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Trash } from 'lucide-react'
import { toast } from 'sonner'
import PendingButton from '@/components/ui/PendingButton'
import { fmt } from '@/lib/formatters'
import { DebtDialog, dialogFooter, fmtIsoDate } from './debtShared'
import { deleteTransaction } from './deleteTransaction'
import LoadError from './LoadError'
import { FigureChange, FigureRow, figureCard, signedVnd, type LoadedSale } from './saleFigures'

const text: CSSProperties = { margin: 0, fontSize: 13, lineHeight: 1.5, color: 'var(--c-muted)' }

interface Props {
  /** The withdrawal, or any purchase it paid for. */
  txId: string | null
  desktop: boolean
  onClose: () => void
  /** Deleted, or found already gone. */
  onDeleted: () => void
}

export default function UndoMoveDialog({ txId, ...rest }: Props) {
  return txId ? <Dialog key={txId} txId={txId} {...rest} /> : null
}

function Dialog({ txId, desktop, onClose, onDeleted }: Props & { txId: string }) {
  const t = useTranslations('undoMove')
  const td = useTranslations('deleteTransaction')
  const tc = useTranslations('common')
  const isVi = useLocale() === 'vi'
  const [got, setGot] = useState<{ data: LoadedSale | null } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    let stale = false
    fetch(`/api/v1/investment-transactions/${txId}/sale`)
      .then(async (r) => { if (!r.ok) throw new Error('load'); return await r.json() as LoadedSale })
      .then((data) => { if (!stale) setGot({ data }) })
      .catch(() => { if (!stale) setGot({ data: null }) })
    return () => { stale = true }
  }, [txId, attempt])

  const data = got?.data
  const blocked = data?.undo.blocked
  const count = (data?.sale.legs.length ?? 0) * 2

  async function remove() {
    if (!data || deleting) return
    setDeleting(true)
    const result = await deleteTransaction(data.sale.legs[0].purchaseId)
    setDeleting(false)
    if (result.ok) toast.success(t('done', { count }))
    else toast.error(td(result.code))
    if (result.ok || result.code === 'not_found') onDeleted()
    else onClose()
  }

  return (
    <DebtDialog desktop={desktop} titleId="undo-move-title" title={t(blocked ? 'blockedTitle' : 'title')} closeLabel={tc('close')} onClose={onClose} dismissOnClickAway={!deleting} gap={14}>
      {!got ? <p role="status" style={text}>{tc('loading')}</p>
        : !data ? <LoadError isVI={isVi} onRetry={() => { setGot(null); setAttempt((n) => n + 1) }} compact />
        : <Scope {...data} count={count} />}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, ...dialogFooter(desktop) }}>
        <button type="button" onClick={onClose} className="cn-btn" style={{ flex: '1 1 80px', justifyContent: 'center', minHeight: 44 }}>{tc(blocked ? 'close' : 'cancel')}</button>
        {data && !blocked && (
          <PendingButton data-testid="undo-move-confirm" pending={deleting} pendingLabel={tc('loading')} icon={<Trash size={14} />} onClick={remove}
            className="cn-btn" style={{ flex: '2 1 200px', justifyContent: 'center', minHeight: 44, background: 'var(--c-neg-fill)', borderColor: 'transparent', color: '#fff', fontWeight: 600 }}>
            {t('confirm')}
          </PendingButton>
        )}
      </div>
    </DebtDialog>
  )
}

function Scope({ sale, now, undo, count }: LoadedSale & { count: number }) {
  const t = useTranslations('undoMove')
  const ts = useTranslations('saleEdit')
  const label = (type: typeof sale.type, name: string) => name || ts(`asset_${type}`)
  const source = label(sale.type, sale.name)
  const moved = sale.legs.reduce((s, l) => s + l.amount, 0)
  const left = sale.sale.received - moved
  const from = sale.type === 'bank' ? (sale.held.cost === sale.sale.principal ? 'from_bank_all' : 'from_bank') : `from_${sale.type}` as const
  if (undo.blocked) {
    const { reason, by } = undo.blocked
    return (
      <div data-testid="undo-move-blocked" style={{ display: 'grid', gap: 10 }}>
        <p style={{ ...text, color: 'var(--c-ink)' }}>{t(`blocked_${reason}`, { name: label(undo.blocked.type, undo.blocked.name) })}</p>
        <p style={text}>{t(`first_${reason}`)}</p>
        {by.length > 0 && (
          <ul style={{ ...figureCard, listStyle: 'none', margin: 0 }}>
            {by.map((b, i) => <li key={i}><FigureRow label={fmtIsoDate(b.date)} value={fmt(b.amount)} /></li>)}
          </ul>
        )}
        <p style={text}>{t('nothingChanged')}</p>
      </div>
    )
  }
  return (
    <>
      <section style={figureCard} data-testid="undo-move-parts">
        <FigureRow label={t(from)} value={source} strong />
        {sale.legs.map((l) => <FigureRow key={l.purchaseId} label={t('into', { name: label(l.type, l.name) })} value={fmt(l.amount)} />)}
        {left !== 0 && <FigureRow label={t(left > 0 ? 'withdrawn' : 'added')} value={fmt(Math.abs(left))} />}
      </section>
      <p style={text}>{t('explain')}</p>
      <section style={figureCard} data-testid="undo-move-effect" aria-label={t('effect')}>
        <FigureRow label={t('count')} value={count} strong />
        <FigureRow label={t('restored', { name: source })} value={signedVnd(undo.impact.source)} />
        <FigureRow label={t('reduced', { name: sale.legs.map((l) => label(l.type, l.name)).join(', ') })} value={signedVnd(undo.impact.destination)} />
        {([['impactTotal', now.profit.total, undo.impact.total, signedVnd], ['impactNetWorth', now.netWorth, undo.impact.netWorth, fmt]] as const).map(([key, before, delta, money]) => (
          <FigureRow key={key} testId={`undo-${key}`} label={ts(key)} value={delta === 0 ? ts('unchanged') : <FigureChange before={before} delta={delta} money={money} />} />
        ))}
      </section>
    </>
  )
}
