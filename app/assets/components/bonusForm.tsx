'use client'

import { useId, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import type { Bonus } from '@/lib/bonuses'
import PendingButton from '@/components/ui/PendingButton'
import { DebtDialog, dialogFooter } from './debtShared'

// What the bonus form and the tax line form share: when a field says it is wrong,
// the save and the delete with its question, and the buttons under them.

type Method = 'POST' | 'PUT' | 'DELETE'

/** One write; true when it was stored. */
export const writeBonus = (url: string, method: Method, body?: object) => fetch(url, {
  method, ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
}).then((r) => r.ok, () => false)

/** A stored bonus as the API takes it. */
export const bonusBody = (b: Omit<Bonus, 'id' | 'taxLines'>) => ({
  name: b.name, amount_vnd: b.amount, received_date: b.receivedDate, note: b.note, bonus_year: b.year, tax_at_receipt: b.taxAtReceipt, tax_settled: b.taxSettled,
})

interface Fields<F extends string> {
  id: (s: string) => string
  /** Spread on the input of a checked field. */
  input: (f: F) => object
  /** The message under a checked field, once it was changed or a save was tried. */
  error: (f: F) => ReactNode
  /** Call when the user changes a checked field. */
  touch: (f: F) => void
}

export function EntryDialog<F extends string>({ desktop, title, url, editing, wrong, body, text, onClose, onSaved, onDeleted, children }: {
  desktop: boolean
  title: string
  /** Where it is stored: the list for a new one, the row itself when `editing`. */
  url: string
  editing: boolean
  /** What is wrong with each checked field, in the order they stand. */
  wrong: Record<F, string | null>
  body: () => object
  text: { save: string; saved: string; deleteAsk: string; deleteConfirm: string; deleted: string }
  onClose: () => void
  /** Reads the list again; the form closes once it is back, so no old figure shows behind it. */
  onSaved: () => Promise<void>
  onDeleted: () => void
  children: (fields: Fields<F>) => ReactNode
}) {
  const t = useTranslations('bonuses')
  const uid = useId()
  const id = (s: string) => `${uid}-${s}`
  const [shown, setShown] = useState<F[]>([])
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const message = (f: F) => (shown.includes(f) ? wrong[f] : null)

  async function send(method: Method) {
    setBusy(true)
    setFailed(null)
    if (await writeBonus(url, method, method === 'DELETE' ? undefined : body())) {
      toast.success(method === 'DELETE' ? text.deleted : text.saved)
      await onSaved()
      if (method === 'DELETE') onDeleted()
      else onClose()
      return
    }
    setFailed(t(method === 'DELETE' ? 'deleteFailed' : 'saveFailed'))
    setBusy(false)
  }

  function save() {
    const fields = Object.keys(wrong) as F[]
    const first = fields.find((f) => wrong[f])
    if (!first) { send(editing ? 'PUT' : 'POST'); return }
    setShown(fields)
    document.getElementById(id(first))?.focus()
  }

  const secondary = { flex: 1, minHeight: 44, justifyContent: 'center', border: '1px solid var(--c-line)' }
  const main = { flex: 2, minHeight: 44, justifyContent: 'center' }
  return (
    <DebtDialog desktop={desktop} titleId={id('title')} title={title} closeLabel={t('close')} onClose={onClose} dismissOnClickAway={!busy} gap={14}>
      {children({
        id,
        input: (f) => ({ id: id(f), className: 'cn-input', ...(message(f) && { 'aria-invalid': true, 'aria-describedby': id(`${f}-error`) }) }),
        error: (f) => message(f) && (
          <div id={id(`${f}-error`)} role="alert" style={{ display: 'flex', alignItems: 'flex-start', gap: 5, fontSize: 12, lineHeight: 1.4, color: 'var(--c-neg)' }}>
            <AlertCircle size={14} aria-hidden style={{ flexShrink: 0, marginTop: 1 }} /><span>{message(f)}</span>
          </div>
        ),
        touch: (f) => setShown((s) => [...s, f]),
      })}
      {editing && !asking && (
        <button type="button" onClick={() => setAsking(true)} disabled={busy} className="cn-btn ghost" style={{ justifySelf: 'start', minHeight: 44, color: 'var(--c-neg)' }}>{t('delete')}</button>
      )}
      {failed && <div role="alert" style={{ fontSize: 12, color: 'var(--c-neg)' }}>{failed}</div>}
      {/* The question is taller than one row of buttons, which is all the footer's own minimum leaves room for. */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, ...dialogFooter(desktop), ...(asking && { minHeight: 'auto' }) }}>
        {asking ? <>
          <p role="status" style={{ margin: 0, flexBasis: '100%', fontSize: 13, lineHeight: 1.45, overflowWrap: 'anywhere' }}>{text.deleteAsk}</p>
          <button type="button" autoFocus onClick={() => setAsking(false)} disabled={busy} className="cn-btn ghost" style={secondary}>{t('keep')}</button>
          <PendingButton pending={busy} pendingLabel={t('deleting')} onClick={() => send('DELETE')} className="cn-btn" style={{ ...main, background: 'var(--c-neg-fill)', color: '#fff' }}>{text.deleteConfirm}</PendingButton>
        </> : <>
          <button type="button" onClick={onClose} disabled={busy} className="cn-btn ghost" style={secondary}>{t('cancel')}</button>
          <PendingButton pending={busy} pendingLabel={t('saving')} className="cn-btn primary" style={main} onClick={save}>{text.save}</PendingButton>
        </>}
      </div>
    </DebtDialog>
  )
}

/** A short choice, all of it in view. */
export function Choice<V extends string>({ label, value, options, onChange }: { label: string; value: V; options: { value: V; label: string }[]; onChange: (v: V) => void }) {
  const name = useId()
  return (
    <div role="radiogroup" aria-labelledby={`${name}-label`} style={{ display: 'grid', gap: 6 }}>
      <span id={`${name}-label`} style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--c-muted)' }}>{label}</span>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {options.map((o) => (
          <label key={o.value} style={{
            flex: '1 1 auto', minHeight: 44, display: 'flex', alignItems: 'center', gap: 6, padding: '0 10px', fontSize: 13, cursor: 'pointer', borderRadius: 'var(--r-control)',
            border: `1px solid ${o.value === value ? 'var(--c-navy)' : 'var(--c-field-line)'}`, background: o.value === value ? 'var(--c-navy-tint)' : 'var(--c-field)',
          }}>
            <input type="radio" name={name} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} style={{ margin: 0 }} />
            {o.label}
          </label>
        ))}
      </div>
    </div>
  )
}

/** Whether a bonus's tax is over: what separates a final figure from one still moving. */
export function TaxStatus({ settled }: { settled: boolean }) {
  const t = useTranslations('bonuses')
  return settled
    ? <span style={{ fontSize: 11, color: 'var(--c-muted)', whiteSpace: 'nowrap' }}>{t('statusDone')}</span>
    : <span style={{ display: 'inline-block', padding: '1px 7px', borderRadius: 999, fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap', background: 'var(--c-warn-tint)', color: 'var(--c-warn)' }}>{t('statusOpen')}</span>
}
