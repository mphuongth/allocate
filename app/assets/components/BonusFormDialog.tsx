'use client'

import { useId, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import type { Bonus } from '@/lib/bonuses'
import { todayIso } from '@/lib/dates'
import { fmt } from '@/lib/formatters'
import AmountInput from '@/components/ui/AmountInput'
import DateInput from '@/components/ui/DateInput'
import PendingButton from '@/components/ui/PendingButton'
import { DebtDialog, Field, dialogFooter } from './debtShared'

const SUGGESTIONS = ['suggestTet', 'suggest13', 'suggestPerformance', 'suggestProject'] as const
const DONE = { POST: 'saved', PUT: 'changed', DELETE: 'deleted' } as const
type Checked = 'name' | 'amount' | 'date'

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
  // A field is told it is wrong once it was changed, or once a save was tried.
  const [shown, setShown] = useState<Checked[]>([])
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)

  const wrong: Record<Checked, string | null> = {
    name: name.trim() === '' ? t('nameRequired') : null,
    amount: Number(amount) > 0 ? null : t('amountPositive'),
    date: !/^\d{4}-\d{2}-\d{2}$/.test(date) ? t('dateRequired') : date > todayIso() ? t('dateFuture') : null,
  }
  const error = (f: Checked) => (shown.includes(f) ? wrong[f] : null)
  const change = (f: Checked, set: (v: string) => void) => (v: string) => { set(v); setShown((s) => [...s, f]) }
  const field = (f: Checked) => ({ id: id(f), className: 'cn-input', ...(error(f) && { 'aria-invalid': true, 'aria-describedby': id(`${f}-error`) }) })
  const message = (f: Checked): ReactNode => error(f) && (
    <div id={id(`${f}-error`)} role="alert" style={{ display: 'flex', alignItems: 'flex-start', gap: 5, fontSize: 12, lineHeight: 1.4, color: 'var(--c-neg)' }}>
      <AlertCircle size={14} aria-hidden style={{ flexShrink: 0, marginTop: 1 }} /><span>{error(f)}</span>
    </div>
  )

  async function send(method: keyof typeof DONE, body?: object) {
    setBusy(true)
    setFailed(null)
    const ok = await fetch(bonus ? `/api/v1/bonuses/${bonus.id}` : '/api/v1/bonuses', {
      method, ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    }).then((r) => r.ok, () => false)
    if (ok) { toast.success(t(DONE[method])); onSaved(); onClose(); return }
    setFailed(t(method === 'DELETE' ? 'deleteFailed' : 'saveFailed'))
    setBusy(false)
  }

  function save() {
    const first = (['name', 'amount', 'date'] as const).find((f) => wrong[f])
    if (first) {
      setShown(['name', 'amount', 'date'])
      document.getElementById(id(first))?.focus()
      return
    }
    send(bonus ? 'PUT' : 'POST', { name: name.trim(), amount_vnd: Number(amount), received_date: date, note: note.trim() })
  }

  const secondary = { flex: 1, minHeight: 44, justifyContent: 'center', border: '1px solid var(--c-line)' }
  const main = { flex: 2, minHeight: 44, justifyContent: 'center' }
  return (
    <DebtDialog desktop={desktop} titleId={id('title')} title={t(bonus ? 'editTitle' : 'addTitle')} closeLabel={t('close')} onClose={onClose} dismissOnClickAway={!busy} gap={14}>
      <Field id={id('name')} label={t('name')}>
        <input {...field('name')} value={name} placeholder={t('namePlaceholder')} onChange={(e) => change('name', setName)(e.target.value)} maxLength={200} />
        {message('name')}
        {!bonus && (
          <div role="group" aria-label={t('suggestions')} style={{ display: 'flex', flexWrap: 'wrap', columnGap: 6 }}>
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" onClick={() => change('name', setName)(t(s))}
                style={{ minHeight: 44, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer', fontFamily: 'inherit', color: 'var(--c-ink)' }}>
                <span style={{ display: 'block', padding: '5px 10px', border: '1px solid var(--c-line)', borderRadius: 999, background: 'var(--c-card-2)', fontSize: 12 }}>{t(s)}</span>
              </button>
            ))}
          </div>
        )}
      </Field>
      <Field id={id('amount')} label={t('amount')}>
        <AmountInput {...field('amount')} value={amount} onChange={change('amount', setAmount)} />
        {message('amount')}
      </Field>
      <Field id={id('date')} label={t('date')}>
        <DateInput {...field('date')} type="date" value={date} max={todayIso()} onChange={(e) => change('date', setDate)(e.target.value)} />
        {message('date')}
      </Field>
      <Field id={id('note')} label={t('note')}>
        <input id={id('note')} className="cn-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
      </Field>
      <p style={{ margin: 0, fontSize: 12, color: 'var(--c-muted)', lineHeight: 1.4 }}>{t('notCounted')}</p>
      {bonus && !asking && (
        <button type="button" onClick={() => setAsking(true)} disabled={busy} className="cn-btn ghost" style={{ justifySelf: 'start', minHeight: 44, color: 'var(--c-neg)' }}>{t('delete')}</button>
      )}
      {failed && <div role="alert" style={{ fontSize: 12, color: 'var(--c-neg)' }}>{failed}</div>}
      {/* The question is taller than one row of buttons, which is all the footer's own minimum leaves room for. */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, ...dialogFooter(desktop), ...(asking && { minHeight: 'auto' }) }}>
        {asking && bonus ? <>
          <p role="status" style={{ margin: 0, flexBasis: '100%', fontSize: 13, lineHeight: 1.45, overflowWrap: 'anywhere' }}>{t('deleteAsk', { name: bonus.name, amount: fmt(bonus.amount) })}</p>
          <button type="button" autoFocus onClick={() => setAsking(false)} disabled={busy} className="cn-btn ghost" style={secondary}>{t('keep')}</button>
          <PendingButton pending={busy} pendingLabel={t('deleting')} onClick={() => send('DELETE')} className="cn-btn" style={{ ...main, background: 'var(--c-neg-fill)', color: '#fff' }}>{t('deleteConfirm')}</PendingButton>
        </> : <>
          <button type="button" onClick={onClose} className="cn-btn ghost" style={secondary}>{t('cancel')}</button>
          <PendingButton pending={busy} pendingLabel={t('saving')} className="cn-btn primary" style={main} onClick={save}>{t(bonus ? 'saveChanges' : 'save')}</PendingButton>
        </>}
      </div>
    </DebtDialog>
  )
}
