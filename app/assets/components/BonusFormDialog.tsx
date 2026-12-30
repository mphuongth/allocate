'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { Bonus } from '@/lib/bonuses'
import { todayIso } from '@/lib/dates'
import AmountInput from '@/components/ui/AmountInput'
import DateInput from '@/components/ui/DateInput'
import PendingButton from '@/components/ui/PendingButton'
import { DebtDialog, Field, dialogFooter } from './debtShared'

/** Record a bonus, or edit and delete one. Rendered only while open. */
export default function BonusFormDialog({ bonus, desktop, onClose, onSaved }: {
  /** The bonus to edit; absent to record one. */
  bonus?: Bonus
  desktop: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const t = useTranslations('bonuses')
  const uid = useId()
  const id = (s: string) => `${uid}-${s}`
  const [name, setName] = useState(bonus?.name ?? '')
  const [amount, setAmount] = useState(bonus ? String(bonus.amount) : '')
  const [date, setDate] = useState(bonus?.receivedDate ?? todayIso())
  const [note, setNote] = useState(bonus?.note ?? '')
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canSave = !busy && name.trim() !== '' && Number(amount) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= todayIso()

  async function send(method: 'POST' | 'PUT' | 'DELETE', body?: object) {
    setBusy(true)
    setError(null)
    const ok = await fetch(bonus ? `/api/v1/bonuses/${bonus.id}` : '/api/v1/bonuses', {
      method, ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    }).then((r) => r.ok, () => false)
    if (ok) { onSaved(); onClose(); return }
    setError(t(method === 'DELETE' ? 'deleteFailed' : 'saveFailed'))
    setBusy(false)
  }

  const secondary = { flex: 1, justifyContent: 'center', border: '1px solid var(--c-line)' }
  return (
    <DebtDialog desktop={desktop} titleId={id('title')} title={t(bonus ? 'editTitle' : 'addTitle')} closeLabel={t('close')} onClose={onClose} dismissOnClickAway={!busy} gap={14}>
      <Field id={id('name')} label={t('name')}>
        <input id={id('name')} className="cn-input" value={name} placeholder={t('namePlaceholder')} onChange={(e) => setName(e.target.value)} maxLength={200} />
      </Field>
      <Field id={id('amount')} label={t('amount')}>
        <AmountInput id={id('amount')} className="cn-input" value={amount} onChange={setAmount} />
      </Field>
      <Field id={id('date')} label={t('date')}>
        <DateInput id={id('date')} type="date" className="cn-input" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field id={id('note')} label={t('note')}>
        <input id={id('note')} className="cn-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
      </Field>
      <p style={{ margin: 0, fontSize: 12, color: 'var(--c-muted)', lineHeight: 1.4 }}>{t('notCounted')}</p>
      {bonus && !asking && (
        <button type="button" onClick={() => setAsking(true)} disabled={busy} className="cn-btn ghost" style={{ justifySelf: 'start', minHeight: 44, color: 'var(--c-neg)' }}>{t('delete')}</button>
      )}
      {error && <div role="alert" style={{ fontSize: 12, color: 'var(--c-neg)' }}>{error}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, ...dialogFooter(desktop) }}>
        {asking ? <>
          <p role="status" style={{ margin: 0, flexBasis: '100%', fontSize: 13 }}>{t('deleteAsk')}</p>
          <button type="button" onClick={() => setAsking(false)} disabled={busy} className="cn-btn ghost" style={secondary}>{t('keep')}</button>
          <PendingButton pending={busy} pendingLabel={t('deleting')} onClick={() => send('DELETE')} className="cn-btn" style={{ flex: 2, justifyContent: 'center', background: 'var(--c-neg-fill)', color: '#fff' }}>{t('deleteConfirm')}</PendingButton>
        </> : <>
          <button type="button" onClick={onClose} className="cn-btn ghost" style={secondary}>{t('cancel')}</button>
          <PendingButton pending={busy} pendingLabel={t('saving')} disabled={!canSave} className="cn-btn primary" style={{ flex: 2, justifyContent: 'center', opacity: canSave || busy ? 1 : 0.6 }}
            onClick={() => send(bonus ? 'PUT' : 'POST', { name: name.trim(), amount_vnd: Number(amount), received_date: date, note: note.trim() })}>{t('save')}</PendingButton>
        </>}
      </div>
    </DebtDialog>
  )
}
