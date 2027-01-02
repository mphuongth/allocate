'use client'

// The pieces every form that records a trade is built from.

import { useId, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown, ChevronUp, type LucideIcon } from 'lucide-react'
import DecimalInput from '@/components/ui/DecimalInput'
import DateInput from '@/components/ui/DateInput'
import PendingButton from '@/components/ui/PendingButton'
import { formatIntVN, parseIntVN } from '@/lib/numberFormat'
import { convertGold, type GoldEntry } from './addTransactionModel'
import { useFormField, type TxField } from './formFieldError'

export const inputStyle: CSSProperties = {
  width: '100%', boxSizing: 'border-box',
  padding: '10px 12px', fontSize: 16,
  background: 'var(--c-field)', border: '1px solid var(--c-field-line)',
  borderRadius: 10, color: 'var(--c-ink)', fontFamily: 'inherit',
  outline: 'none',
}

export const labelStyle: CSSProperties = {
  display: 'block', fontSize: 11, fontWeight: 600,
  letterSpacing: '0.06em', textTransform: 'uppercase',
  color: 'var(--c-muted)', marginBottom: 6,
}

const hintStyle: CSSProperties = { fontSize: 12, lineHeight: 1.45, color: 'var(--c-muted)', marginTop: 5 }
export const Hint = ({ children, testId }: { children: ReactNode; testId?: string }) => <div data-testid={testId} style={hintStyle}>{children}</div>

export const Pair = ({ children }: { children: ReactNode }) => (
  // Labels of two lengths still leave the two inputs on one line.
  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10, alignItems: 'start' }}>{children}</div>
)

export const LinkButton = ({ onClick, children, testId }: { onClick: () => void; children: ReactNode; testId?: string }) => (
  <button type="button" data-testid={testId} onClick={onClick} className="hit-44" style={{ padding: 0, border: 'none', background: 'none', color: 'var(--c-navy)', font: 'inherit', fontWeight: 600, textDecoration: 'underline', cursor: 'pointer' }}>{children}</button>
)

/** One choice of a few, on one line. */
export function Segmented<T extends string>({ label, options, value, onChange, hideLabel }: {
  label: string
  hideLabel?: boolean
  options: { v: T; label: string; Icon?: LucideIcon; color?: string; bg?: string }[]
  value: T | ''
  onChange: (v: T) => void
}) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id}>
      <div id={id} style={hideLabel ? { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' } : labelStyle}>{label}</div>
      <div style={{ display: 'flex', gap: 3, padding: 3, background: 'var(--c-card-2)', border: '1px solid var(--c-line)', borderRadius: 11 }}>
        {options.map(({ v, label: text, Icon, color = 'var(--c-navy)', bg = 'var(--c-navy-tint)' }) => {
          const active = value === v
          return (
            <button
              key={v} type="button" aria-pressed={active} onClick={() => onChange(v)}
              style={{
                flex: '1 1 auto', minWidth: 0, minHeight: 38, padding: '4px 6px', borderRadius: 8, lineHeight: 1.2,
                background: active ? bg : 'transparent', color: active ? color : 'var(--c-muted)',
                border: `1px solid ${active ? color : 'transparent'}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5,
                cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 600,
              }}
            >
              {Icon && <Icon size={14} strokeWidth={2} style={{ flexShrink: 0 }} />}
              {text}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** A money or decimal field with its label, its error, and where its figure came from. */
export function NumberField({ field, label, value, onChange, decimal, origin, hint, placeholder = '0', signed, testId, disabled }: {
  field: TxField
  label: string
  value: string
  onChange: (v: string) => void
  /** Units and NAV take decimals; money is whole đồng. A rate has no thousands. */
  decimal?: boolean | 'rate'
  /** Whether the figure shown was typed or worked out. */
  origin?: 'entered' | 'calculated'
  hint?: ReactNode
  placeholder?: string
  /** May be below zero. */
  signed?: boolean
  testId?: string
  disabled?: boolean
}) {
  const t = useTranslations('addTx')
  const f = useFormField(field)
  // Emptied to type afresh: a worked-out figure must not jump back in mid-typing.
  // It holds until the field is left, or the figure is changed from elsewhere.
  const [blank, setBlank] = useState<{ over?: string } | null>(null)
  if (blank && blank.over === undefined) setBlank({ over: value })
  else if (blank && blank.over !== value) setBlank(null)
  const shown = blank ? '' : value
  const change = (v: string) => { setBlank(v === '' ? {} : null); onChange(v) }
  const props = {
    ...f.input, 'data-testid': testId, placeholder, disabled, onBlur: () => setBlank(null),
    style: {
      ...inputStyle, fontVariantNumeric: 'tabular-nums' as const,
      ...(f.invalid ? { borderColor: 'var(--c-neg)' } : null),
      ...(origin === 'calculated' ? { color: 'var(--c-ink-2, var(--c-muted))', borderStyle: 'dashed' as const } : null),
    },
  }
  const negative = signed && shown.startsWith('-')
  return (
    <div style={{ minWidth: 0 }}>
      <label htmlFor={f.id} style={labelStyle}>{label}</label>
      {decimal
        ? <DecimalInput {...props} rate={decimal === 'rate'} value={shown} onChange={change} />
        : (
          <input
            {...props} type="text" inputMode="numeric"
            value={(negative ? '-' : '') + formatIntVN(shown)}
            onChange={(e) => change((signed && e.target.value.trim().startsWith('-') ? '-' : '') + parseIntVN(e.target.value).replace(/^0+(?=\d)/, ''))}
          />
        )}
      {f.error}
      {!f.invalid && (origin || hint) && (
        <Hint>
          {origin && <span data-testid={testId && `${testId}-origin`}>{t(origin === 'entered' ? 'youEntered' : 'calculated')}</span>}
          {origin && hint ? ' · ' : ''}{hint}
        </Hint>
      )}
    </div>
  )
}

export interface GoldAmount { goldUnit: 'chi' | 'luong'; goldQty: string; goldPrice: string }

/** Quantity and price in chỉ or lượng; switching the unit leaves the total alone. */
export function GoldAmountFields({ value, onChange, qtyLabel, priceHint, priceLabel, children, testPrefix }: {
  value: GoldAmount
  onChange: (v: Partial<GoldAmount>) => void
  qtyLabel?: string
  priceHint?: ReactNode
  /** "Sale price" in place of "Price". */
  priceLabel?: string
  /** Between the quantity and the price. */
  children?: ReactNode
  testPrefix?: string
}) {
  const t = useTranslations('addTx')
  const [switched, setSwitched] = useState<{ from: GoldEntry; to: GoldEntry } | null>(null)
  const { goldUnit, goldQty, goldPrice } = value
  const per = goldUnit === 'chi' ? t('unitChi') : t('unitLuong')
  return (
    <>
      <Pair>
        <Segmented
          label={t('unit')} value={goldUnit}
          options={[{ v: 'chi', label: t('unitChi'), color: 'var(--c-fund-gold)', bg: 'var(--c-fund-gold-bg)' }, { v: 'luong', label: t('unitLuong'), color: 'var(--c-fund-gold)', bg: 'var(--c-fund-gold-bg)' }]}
          onChange={(u) => {
            if (goldUnit === u) return
            // Back to the unit the figures were typed in, untouched since: put
            // those very figures back, so a price per lượng that does not divide
            // by ten loses nothing on the way.
            const now = { qty: goldQty, price: goldPrice }
            const next = switched && switched.to.qty === now.qty && switched.to.price === now.price ? switched.from : convertGold(now, u)
            setSwitched({ from: now, to: next })
            onChange({ goldUnit: u, goldQty: next.qty, goldPrice: next.price })
          }}
        />
        <NumberField field="goldQty" label={qtyLabel ?? t('qty')} decimal value={goldQty} onChange={(v) => onChange({ goldQty: v })} placeholder="1" testId={testPrefix && `${testPrefix}-qty-input`} />
      </Pair>
      {children}
      <NumberField
        field="goldPrice" label={`${priceLabel ?? t('sumPrice')} / ${per} (₫)`} value={goldPrice} onChange={(v) => onChange({ goldPrice: v })}
        placeholder={goldUnit === 'chi' ? '9.200.000' : '92.000.000'} hint={priceHint} testId={testPrefix && `${testPrefix}-price-input`}
      />
    </>
  )
}

const GOLD_PROVIDERS = ['PNJ', 'DOJI', 'SJC', 'Bảo Tín']

/** Brand and kind are two questions: an SJC piece can be a bar or a ring. */
export function GoldKindFields({ provider, setProvider, kind, setKind }: {
  provider: string
  setProvider: (v: string) => void
  kind: string
  setKind: (v: 'bar' | 'ring' | 'other') => void
}) {
  const t = useTranslations('addTx')
  const providerField = useFormField('goldProvider')
  const kindField = useFormField('goldKind')
  const chip = (active: boolean): CSSProperties => ({
    minHeight: 36, padding: '4px 12px', borderRadius: 999, fontSize: 12.5, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer',
    background: active ? 'var(--c-fund-gold-bg)' : 'var(--c-card)', color: active ? 'var(--c-fund-gold)' : 'var(--c-muted)',
    border: `1.5px solid ${active ? 'var(--c-fund-gold)' : 'var(--c-line-strong)'}`,
  })
  const row: CSSProperties = { display: 'flex', gap: 6, flexWrap: 'wrap', outline: 'none' }
  return (
    <>
      <div>
        <div id={`${providerField.id}-label`} style={labelStyle}>{t('provider')}</div>
        <div {...providerField.input} tabIndex={-1} role="group" aria-labelledby={`${providerField.id}-label`} style={row}>
          {/* A brand recorded elsewhere stays on offer, so it is never swapped for one of these. */}
          {[...GOLD_PROVIDERS, ...(provider && !GOLD_PROVIDERS.includes(provider) ? [provider] : [])].map((p) => (
            <button key={p} type="button" aria-pressed={provider === p} onClick={() => setProvider(p)} style={chip(provider === p)}>{p}</button>
          ))}
        </div>
        {providerField.error}
      </div>
      <div>
        <div id={`${kindField.id}-label`} style={labelStyle}>{t('goldKind')}</div>
        <div {...kindField.input} tabIndex={-1} role="group" aria-labelledby={`${kindField.id}-label`} style={row}>
          {([['bar', 'goldKindBar'], ['ring', 'goldKindRing'], ['other', 'goldKindOther']] as const).map(([v, key]) => (
            <button key={v} type="button" aria-pressed={kind === v} onClick={() => setKind(v)} style={chip(kind === v)}>{t(key)}</button>
          ))}
        </div>
        {kindField.error}
      </div>
    </>
  )
}

/** Fields that belong to a whole move: shown, but changed there. */
export function Locked({ when, children }: { when: boolean; children: ReactNode }) {
  return <fieldset disabled={when} className="cn-locked" style={{ display: 'contents' }}>{children}</fieldset>
}

export function DateAndNote({ date, setDate, note, setNote, between, dateLocked = false }: {
  dateLocked?: boolean
  date: string
  setDate: (v: string) => void
  note?: string
  setNote?: (v: string) => void
  between?: ReactNode
}) {
  const t = useTranslations('addTx')
  const f = useFormField('date')
  return (
    <>
      <div>
        <label htmlFor={f.id} style={labelStyle}>{t('date')}</label>
        <DateInput {...f.input} type="date" value={date} disabled={dateLocked} onChange={(e) => setDate(e.target.value)} style={inputStyle} />
        {f.error}
      </div>
      {between}
      {setNote && <NoteField note={note ?? ''} setNote={setNote} />}
    </>
  )
}

function NoteField({ note, setNote }: { note: string; setNote: (v: string) => void }) {
  const t = useTranslations('addTx')
  const [opened, setOpened] = useState(false)
  // A note already written is not hidden behind a tap.
  const open = opened || note !== ''
  return open ? (
    <div>
      <label style={labelStyle}>{t('noteOptional')}</label>
      <textarea aria-label={t('note')} autoFocus={opened && note === ''} rows={2} value={note} onChange={(e) => { setOpened(true); setNote(e.target.value) }} placeholder={t('notePlaceholder')} style={{ ...inputStyle, resize: 'none' }} />
    </div>
  ) : (
    <button type="button" data-testid="note-open" onClick={() => setOpened(true)} style={{ justifySelf: 'start', minHeight: 36, padding: 0, border: 'none', background: 'none', color: 'var(--c-navy)', fontSize: 13, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>+ {t('noteOptional')}</button>
  )
}

export interface Summary {
  label: string
  value: string
  /** Not a confirmed figure yet. */
  estimate?: boolean
  /** The one or two figures worth reading without opening the details. */
  facts: { text: string; tone?: 'pos' | 'neg' }[]
  rows: { label: string; value: string; tone?: 'pos' | 'neg'; testId?: string }[]
}

const tone = (v?: 'pos' | 'neg') => (v ? `var(--c-${v})` : undefined)

/** What stops the save, beside the button; pressing it goes to the field. */
export function MissingLine({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return <button type="button" data-testid="funding-missing" onClick={onClick} style={{ flexBasis: '100%', minHeight: 44, padding: 0, border: 'none', background: 'none', textAlign: 'left', fontFamily: 'inherit', fontSize: 12, lineHeight: 1.45, color: 'var(--c-ink)', textDecoration: 'underline', textUnderlineOffset: 3, cursor: 'pointer' }}>{children}</button>
}

/**
 * The result above the buttons, and the buttons. Outside the scrolling form, so
 * both are in reach however long it is.
 */
export function TradeFooter({ summary, compact, desktop, error, missing, onMissing, confirm, onCancel, cancelLabel, onSubmit, submitLabel, pending, pendingLabel, blocked, off, icon, submitTestId, testId }: {
  summary?: Summary | null
  /** The keyboard has half the screen: only the result itself. */
  compact?: boolean
  desktop?: boolean
  error?: string
  /** What the form still needs, in words. */
  missing?: string | null
  /** Takes the user to the field it is about, when that can be out of sight. */
  onMissing?: () => void
  /** Asked before a sale that leaves nothing. */
  confirm?: { title: string; body: string; back: string; yes: string; onBack: () => void } | null
  onCancel: () => void
  cancelLabel: string
  onSubmit: () => void
  submitLabel: ReactNode
  pending: boolean
  pendingLabel: string
  /** Not ready: looks off, and pressing it says why. */
  blocked?: boolean
  /** Nothing to press for at all. */
  off?: boolean
  icon?: ReactNode
  submitTestId: string
  testId?: string
}) {
  const t = useTranslations('addTx')
  const [open, setOpen] = useState(false)
  const id = useId()
  const box: CSSProperties = {
    flexShrink: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, borderTop: '1px solid var(--c-line)',
    padding: desktop ? '12px 20px 16px' : compact ? '8px 16px' : '10px 16px calc(12px + env(safe-area-inset-bottom, 0px))',
  }
  const submit = (label: ReactNode) => (
    <PendingButton
      pending={pending} pendingLabel={pendingLabel} icon={icon} onClick={onSubmit} data-testid={submitTestId}
      disabled={off} aria-disabled={blocked || undefined}
      style={{
        flex: 2, minWidth: 0, minHeight: 46, padding: '8px 14px', borderRadius: 10, lineHeight: 1.25,
        background: 'var(--c-btn-primary)', border: 'none', color: 'var(--c-btn-ink)',
        fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: pending || off ? 'not-allowed' : 'pointer',
        opacity: blocked || off ? 0.55 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
      }}
    >{label}</PendingButton>
  )
  const back = (label: string, onClick: () => void) => (
    <button type="button" onClick={onClick} style={{ flex: 1, minHeight: 46, padding: '8px 12px', borderRadius: 10, background: 'var(--c-card-2)', border: '1px solid var(--c-line)', color: 'var(--c-ink)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>{label}</button>
  )

  const result = summary && (
    <div data-testid="trade-summary" style={{ display: 'grid', gap: 6 }}>
      {open && !compact && !confirm && (
        <dl id={id} data-testid="trade-summary-rows" style={{ margin: 0, maxHeight: '32dvh', overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '6px 14px', fontSize: 13, paddingBottom: 6, borderBottom: '1px solid var(--c-line)' }}>
          {summary.rows.map((r) => (
            <div key={r.label} data-testid={r.testId} style={{ display: 'contents' }}>
              <dt style={{ color: 'var(--c-muted)' }}>{r.label}</dt>
              <dd className="tabular" style={{ margin: 0, textAlign: 'right', fontWeight: 600, color: tone(r.tone), overflowWrap: 'anywhere' }}>{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 }}>
        <span style={{ fontSize: 13, color: 'var(--c-muted)' }}>{summary.label}{summary.estimate && ` (${t('sumEstimate')})`}</span>
        <span data-testid="trade-summary-value" className="tabular" style={{ fontSize: 17, fontWeight: 700, whiteSpace: 'nowrap' }}>{summary.value}</span>
      </div>
      {!compact && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <span className="tabular" style={{ fontSize: 12, lineHeight: 1.45, color: 'var(--c-muted)' }}>
            {summary.facts.map((f, i) => <span key={f.text}>{i > 0 && ' · '}<span style={{ color: tone(f.tone), fontWeight: f.tone && 600 }}>{f.text}</span></span>)}
          </span>
          {!confirm && (
            <button type="button" className="hit-44" data-testid="trade-summary-toggle" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((o) => !o)}
              style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 3, padding: 0, border: 'none', background: 'none', color: 'var(--c-navy)', fontSize: 12, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>
              {t('sumDetails')}{open ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
            </button>
          )}
        </div>
      )}
    </div>
  )

  if (confirm) {
    return (
      <div role="alertdialog" aria-labelledby={`${id}-t`} aria-describedby={`${id}-b`} data-testid="trade-confirm-all" style={box}>
        <p id={`${id}-t`} style={{ margin: 0, fontSize: 15, fontWeight: 600, overflowWrap: 'anywhere' }}>{confirm.title}</p>
        <p id={`${id}-b`} style={{ margin: 0, fontSize: 13, lineHeight: 1.45, color: 'var(--c-muted)' }}>{confirm.body}</p>
        {result}
        <div style={{ display: 'flex', gap: 8 }}>{back(confirm.back, confirm.onBack)}{submit(confirm.yes)}</div>
      </div>
    )
  }
  return (
    <div data-testid={testId} style={box}>
      {error && <p role="alert" data-testid="form-error" style={{ margin: 0, fontSize: 13, color: 'var(--c-neg)' }}>{error}</p>}
      {result}
      {missing && onMissing ? <MissingLine onClick={onMissing}>{missing}</MissingLine> : missing && !compact && <p data-testid="trade-missing" style={{ margin: 0, fontSize: 12, lineHeight: 1.4, color: 'var(--c-muted)' }}>{missing}</p>}
      <div style={{ display: 'flex', gap: 8 }}>{back(cancelLabel, onCancel)}{submit(submitLabel)}</div>
    </div>
  )
}
