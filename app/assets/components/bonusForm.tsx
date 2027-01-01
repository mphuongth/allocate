'use client'

import { useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import PendingButton from '@/components/ui/PendingButton'
import { DebtDialog, dialogFooter } from './debtShared'

// What the forms of the bonus section share: when a field says it is wrong, the save
// and the delete with its question, and the buttons under them.

type Method = 'POST' | 'PUT' | 'DELETE'

/** The refusals the page can put in the user's own words. */
const REFUSED = ['bonus_balance', 'bonus_start', 'bonus_part', 'bonus_source', 'bonus_year', 'bonus_year_total', 'bonus_net', 'bonus_gone', 'tax_income', 'tax_income_negative'] as const
type Refused = (typeof REFUSED)[number]
export const refusedCode = (code: unknown) => REFUSED.find((c) => c === code) ?? null

/** One write: whether it was stored, and the rule it was refused by. */
const writeBonus = (url: string, method: Method, body?: object): Promise<{ ok: boolean; refused: Refused | null }> => fetch(url, {
  method, ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
}).then(async (r) => ({ ok: r.ok, refused: r.ok ? null : refusedCode((await r.json().catch(() => null))?.code) }), () => ({ ok: false, refused: null }))

export const hintText: CSSProperties = { margin: 0, fontSize: 12, lineHeight: 1.45, color: 'var(--c-muted)' }
export const noteBox: CSSProperties = { margin: 0, padding: '10px 12px', borderRadius: 10, background: 'var(--c-navy-tint)', fontSize: 13, lineHeight: 1.5 }

/** Beside a bonus, or a year holding one, whose tax is not final. */
export function TaxOpenTag() {
  const t = useTranslations('bonuses')
  return <span data-testid="tax-open" style={{ display: 'inline-block', padding: '1px 7px', borderRadius: 999, border: '1px solid currentColor', fontSize: 11, fontWeight: 600, lineHeight: 1.5, whiteSpace: 'nowrap', color: 'var(--c-warn)' }}>{t('taxOpen')}</span>
}

interface Fields<F extends string> {
  id: (s: string) => string
  /** Spread on the input of a checked field. */
  input: (f: F) => object
  /** The message under a checked field, once it was changed or a save was tried. */
  error: (f: F) => ReactNode
  /** Call when the user changes a checked field. */
  touch: (f: F) => void
}

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <div id={id} role="alert" style={{ display: 'flex', alignItems: 'flex-start', gap: 5, fontSize: 12, lineHeight: 1.4, color: 'var(--c-neg)' }}>
      <AlertCircle size={14} aria-hidden style={{ flexShrink: 0, marginTop: 1 }} /><span>{children}</span>
    </div>
  )
}

export function EntryDialog<F extends string>({ desktop, title, url, editing, wrong, body, text, next, onBack, deleteBlocked, onClose, onSaved, onDeleted, children }: {
  desktop: boolean
  title: string
  /** Where it is stored: the list for a new one, the row itself when `editing`. */
  url: string
  editing: boolean
  /** What is wrong with each checked field, in the order they stand. */
  wrong: Record<F, string | null>
  body: () => object
  text: { save: string; saved: string; delete?: string; deleteAsk?: ReactNode; deleteConfirm?: string; deleted?: string }
  /** The button goes on to another step instead of saving; false when it could not. */
  next?: () => Promise<boolean>
  onBack?: () => void
  /** Why it cannot be deleted, said in place of the question. */
  deleteBlocked?: ReactNode
  onClose: () => void
  /** Reads the list again; the form closes once it is back, so no old figure shows behind it. */
  onSaved: (method: Method) => Promise<void>
  onDeleted?: () => void
  children: (fields: Fields<F>) => ReactNode
}) {
  const t = useTranslations('bonuses')
  const uid = useId()
  const id = (s: string) => `${uid}-${s}`
  const [shown, setShown] = useState<F[]>([])
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  // The button turns off on the next render only; a second tap can come before it.
  const sending = useRef(false)
  const [failed, setFailed] = useState<string | null>(null)
  const message = (f: F) => (shown.includes(f) ? wrong[f] : null)

  async function send(method: Method | 'next') {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setFailed(null)
    if (method === 'next') {
      if (!await next!()) setFailed(t('loadFailed'))
      setShown([])
    } else {
      const { ok, refused } = await writeBonus(url, method, method === 'DELETE' ? undefined : body())
      if (ok) {
        toast.success(method === 'DELETE' ? text.deleted ?? t('deleted') : text.saved)
        await onSaved(method)
        if (method === 'DELETE') (onDeleted ?? onClose)()
        else onClose()
        return
      }
      setFailed(t(refused ? `refused_${refused}` : method === 'DELETE' ? 'deleteFailed' : 'saveFailed'))
    }
    setBusy(false)
    sending.current = false
  }

  function save() {
    const fields = Object.keys(wrong) as F[]
    const first = fields.find((f) => wrong[f])
    if (!first) { send(next ? 'next' : editing ? 'PUT' : 'POST'); return }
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
        error: (f) => message(f) && <FieldError id={id(`${f}-error`)}>{message(f)}</FieldError>,
        touch: (f) => setShown((s) => [...s, f]),
      })}
      {editing && !asking && !onBack && text.deleteAsk && (
        <button type="button" onClick={() => setAsking(true)} disabled={busy} className="cn-btn ghost" style={{ justifySelf: 'start', minHeight: 44, color: 'var(--c-neg)', textAlign: 'left', whiteSpace: 'normal' }}>{text.delete ?? t('delete')}</button>
      )}
      {failed && <div role="alert" style={{ fontSize: 12, color: 'var(--c-neg)' }}>{failed}</div>}
      {/* The question is taller than one row of buttons, which is all the footer's own minimum leaves room for. */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, ...dialogFooter(desktop), ...(asking && { minHeight: 'auto' }) }}>
        {asking ? <>
          <div role="status" data-testid="delete-ask" style={{ flexBasis: '100%', minWidth: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, fontSize: 13, lineHeight: 1.45, overflowWrap: 'anywhere' }}>{deleteBlocked ?? text.deleteAsk}</div>
          <button type="button" autoFocus onClick={() => setAsking(false)} disabled={busy} className="cn-btn ghost" style={secondary}>{t(deleteBlocked ? 'understood' : 'keep')}</button>
          {!deleteBlocked && <PendingButton pending={busy} pendingLabel={t('deleting')} onClick={() => send('DELETE')} className="cn-btn" style={{ ...main, background: 'var(--c-neg-fill)', color: '#fff' }}>{text.deleteConfirm}</PendingButton>}
        </> : <>
          <button type="button" onClick={onBack ?? onClose} disabled={busy} className="cn-btn ghost" style={secondary}>{t(onBack ? 'back' : 'cancel')}</button>
          <PendingButton pending={busy} pendingLabel={t(next ? 'loading' : 'saving')} className="cn-btn primary" style={main} onClick={save}>{text.save}</PendingButton>
        </>}
      </div>
    </DebtDialog>
  )
}

interface Option<V extends string> { value: V; label: string; details?: ReactNode; disabled?: boolean }

/** A choice, all of it in view. `stacked`: one under another, for long words or figures. */
export function Choice<V extends string>({ label, value, options, onChange, stacked, firstId }: {
  label: string; value: V | null; options: Option<V>[]; onChange: (v: V) => void; stacked?: boolean; firstId?: string
}) {
  const name = useId()
  return (
    <div role="radiogroup" aria-labelledby={`${name}-label`} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 6 }}>
      <span id={`${name}-label`} style={stacked ? { fontSize: 13, fontWeight: 600, lineHeight: 1.45 } : { fontSize: 11, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--c-muted)' }}>{label}</span>
      <div style={{ display: stacked ? 'grid' : 'flex', gridTemplateColumns: 'minmax(0, 1fr)', flexWrap: 'wrap', gap: stacked ? 8 : 6 }}>
        {options.map((o, i) => (
          <label key={o.value} style={{
            flex: '1 1 auto', minHeight: 44, display: 'grid', alignContent: 'center', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, padding: stacked ? '10px 12px' : '0 10px', fontSize: 13, lineHeight: 1.4, cursor: o.disabled ? 'default' : 'pointer', borderRadius: 'var(--r-control)',
            border: `1px solid ${o.value === value ? 'var(--c-navy)' : 'var(--c-field-line)'}`, background: o.value === value ? 'var(--c-navy-tint)' : 'var(--c-field)',
          }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: o.details ? 600 : undefined }}>
              <input id={i === 0 ? firstId : undefined} type="radio" name={name} value={o.value} checked={o.value === value} disabled={o.disabled} onChange={() => onChange(o.value)} style={{ margin: 0, flexShrink: 0 }} />
              {o.label}
            </span>
            {o.details}
          </label>
        ))}
      </div>
    </div>
  )
}

/** The years a select offers: the last ten, and any the data already has. */
export const yearOptions = (latest: number, ...more: number[]) => [...new Set([...Array.from({ length: 11 }, (_, i) => latest - i), ...more])].sort((a, b) => b - a)
