'use client'

// Puts a recorded sale right together with what its money paid for. The maths is
// lib/saleEdit: here the figures are typed, and money that no longer matches gets
// an answer before Save works.

import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import AmountInput from '@/components/ui/AmountInput'
import DateInput from '@/components/ui/DateInput'
import DecimalInput from '@/components/ui/DecimalInput'
import PendingButton from '@/components/ui/PendingButton'
import { todayIso } from '@/lib/dates'
import { fmt, fmtPct } from '@/lib/formatters'
import type { Profit } from '@/lib/profit'
import { editOf, legUnits, moveEverything, planSale, priceFor, receivedFor, saleImpact, type SaleContext, type SaleEdit } from '@/lib/saleEdit'
import { DebtDialog, Field } from './debtShared'
import { AffectsProgressControl } from './goalDetailShared'
import LoadError from './LoadError'

interface Loaded {
  sale: SaleContext
  now: { netWorth: number; profit: Profit; goals: { goalId: string; name: string; value: number; target: number | null }[] }
}

const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v))}`
const tone = (v: number) => (v === 0 ? undefined : v > 0 ? 'var(--c-pos)' : 'var(--c-neg)')
const text = (v: number | null) => (v == null ? '' : String(v))
const card: CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10, padding: 12, borderRadius: 12, border: '1px solid var(--c-line)', background: 'var(--c-card-2)' }
const small: CSSProperties = { margin: 0, fontSize: 12, lineHeight: 1.45, color: 'var(--c-muted)' }
const pair: CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10, alignItems: 'start' }

interface Props {
  /** The sale, or a purchase its money paid for. */
  saleId: string | null
  desktop: boolean
  onClose: () => void
  onSaved: () => void
}

// Its state lives only while it is open, so each opening reads afresh.
export default function EditSaleSheet({ saleId, ...rest }: Props) {
  return saleId ? <Sheet key={saleId} saleId={saleId} {...rest} /> : null
}

function Sheet({ saleId, desktop, onClose, onSaved }: Props & { saleId: string }) {
  const t = useTranslations('saleEdit')
  const tc = useTranslations('common')
  const isVi = useLocale() === 'vi'
  const [got, setGot] = useState<{ data: Loaded | null } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [typed, setTyped] = useState(false)
  const [asking, setAsking] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let stale = false
    fetch(`/api/v1/investment-transactions/${saleId}/sale`)
      .then(async (r) => { if (!r.ok) throw new Error('load'); return await r.json() as Loaded })
      .then((data) => { if (!stale) setGot({ data }) })
      .catch(() => { if (!stale) setGot({ data: null }) })
    return () => { stale = true }
  }, [saleId, attempt])

  const leave = () => { if (typed && !asking) setAsking(true); else onClose() }
  const legs = got?.data?.sale.legs.length ?? 0

  return (
    <DebtDialog desktop={desktop} titleId="edit-sale-title" title={t(legs > 0 ? 'titleMove' : 'title')} closeLabel={tc('close')} onClose={leave} dismissOnClickAway={!saving} gap={14}>
      {asking && (
        <div role="alertdialog" aria-labelledby="edit-sale-discard" data-testid="sale-discard" style={{ ...card, position: 'sticky', top: 0, zIndex: 2, background: 'var(--c-card)' }}>
          <p id="edit-sale-discard" style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{t('discardTitle')}</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={onClose} className="cn-btn" style={{ flex: 1, justifyContent: 'center', minHeight: 44, color: 'var(--c-neg)' }}>{t('discard')}</button>
            <button type="button" autoFocus onClick={() => setAsking(false)} className="cn-btn primary" style={{ flex: 2, justifyContent: 'center', minHeight: 44 }}>{t('keepEditing')}</button>
          </div>
        </div>
      )}
      {!got ? <p role="status" style={small}>{tc('loading')}</p>
        : !got.data ? <LoadError isVI={isVi} onRetry={() => { setGot(null); setAttempt((n) => n + 1) }} compact />
        : (
          <div style={{ display: 'contents' }} onInput={() => setTyped(true)} onChange={() => setTyped(true)}>
            <Form {...got.data} desktop={desktop} busy={saving} setBusy={setSaving} onCancel={onClose} onSaved={onSaved} />
          </div>
        )}
    </DebtDialog>
  )
}

interface Draft {
  date: string; units: string; unitPrice: string; fee: string; tax: string; received: string; notes: string; affects: boolean
  legs: { amount: string; units: string; unitPrice: string }[]
}

const draftOf = (e: SaleEdit): Draft => ({
  date: e.date, units: text(e.units), unitPrice: text(e.unitPrice), fee: text(e.fee || null), tax: text(e.tax || null), received: text(e.received),
  notes: e.notes ?? '', affects: e.affectsProgress, legs: legsOf(e.legs),
})
const legsOf = (legs: SaleEdit['legs']) => legs.map((l) => ({ amount: text(l.amount), units: text(l.units), unitPrice: text(l.unitPrice) }))
const orNull = (v: string) => (v === '' ? null : Number(v))

function Form({ sale: ctx, now, desktop, busy, setBusy, onCancel, onSaved }: Loaded & { desktop: boolean; busy: boolean; setBusy: (v: boolean) => void; onCancel: () => void; onSaved: () => void }) {
  const t = useTranslations('saleEdit')
  const ta = useTranslations('addTx')
  const tc = useTranslations('common')
  const isVi = useLocale() === 'vi'
  const uid = useId()
  const today = todayIso()
  const recorded = editOf(ctx)
  const wasWhole = ctx.legs.length > 0 && recorded.difference === null
  const [d, setD] = useState(() => draftOf(recorded))
  const [choice, setChoice] = useState<'all' | 'keep' | null>(null)
  // The answer holds for the very difference it was given for.
  const [explained, setExplained] = useState<number | null>(recorded.difference ? recorded.received - ctx.legs.reduce((s, l) => s + l.amount, 0) : null)
  const [error, setError] = useState('')

  const read = (x: Draft, difference: SaleEdit['difference'] = null): SaleEdit => ({
    date: x.date, units: ctx.type === 'bank' ? null : Number(x.units), unitPrice: ctx.type === 'bank' ? null : Number(x.unitPrice),
    fee: Number(x.fee), tax: Number(x.tax), received: Number(x.received), notes: x.notes || null, affectsProgress: x.affects,
    legs: x.legs.map((l) => ({ amount: Number(l.amount), units: orNull(l.units), unitPrice: orNull(l.unitPrice) })), difference,
  })
  const follow = (x: Draft): Draft => ({ ...x, legs: legsOf(moveEverything(ctx, read(x))) })
  const change = (next: Draft) => { setError(''); setD(choice === 'all' ? follow(next) : next) }
  // Quantity, price and costs give the total; the total gives the price.
  const setPart = (part: Partial<Pick<Draft, 'units' | 'unitPrice' | 'fee' | 'tax'>>) => {
    const next = { ...d, ...part }
    change({ ...next, received: String(Math.max(0, receivedFor(Number(next.units), Number(next.unitPrice), Number(next.fee), Number(next.tax)))) })
  }
  const setReceived = (received: string) => change({ ...d, received, ...(ctx.type === 'bank' ? {} : { unitPrice: text(priceFor(Number(received), Number(d.units), Number(d.fee), Number(d.tax))) }) })
  const setLeg = (i: number, part: Partial<Draft['legs'][number]>) => {
    const leg = ctx.legs[i]
    const next = { ...d.legs[i], ...part }
    if (leg.type !== 'bank') {
      if (part.units !== undefined) next.unitPrice = Number(part.units) > 0 ? text(priceFor(Number(next.amount), Number(part.units), -leg.fee, 0)) : next.unitPrice
      else next.units = text(legUnits(leg, Number(next.amount), orNull(next.unitPrice)))
    }
    setError('')
    // Typed by hand, it no longer follows the sale.
    if (choice === 'all') setChoice('keep')
    setD({ ...d, legs: d.legs.map((l, n) => (n === i ? next : l)) })
  }

  const moved = d.legs.reduce((s, l) => s + Number(l.amount), 0)
  const difference = ctx.legs.length > 0 ? Number(d.received) - moved : 0
  const edit = read(d, difference !== 0 && explained === difference ? (difference > 0 ? 'withdrawn' : 'added') : null)
  const plan = planSale(ctx, edit, today)
  const legsUntouched = d.legs.every((l, i) => l.amount === String(ctx.legs[i].amount))
  const mustChoose = wasWhole && choice === null && difference !== 0 && legsUntouched
  const asksChoice = wasWhole && Number(d.received) !== ctx.sale.received && Number(d.received) > 0
  const allLocked = ctx.legs.length > 0 && ctx.legs.every((l) => l.locked)
  const problem = mustChoose ? t('chooseFirst') : plan.error ? t(`err_${plan.error}`) : ''
  const figuresOk = plan.error === null || plan.error === 'unexplainedLeft' || plan.error === 'unexplainedExtra'
  const impact = figuresOk && !mustChoose ? saleImpact(ctx, edit, today) : null
  const label = (type: SaleContext['type'], name: string) => name || t(`asset_${type}`)
  const goalName = (name: string | null) => name ?? t('noGoal')
  const moveWord = t(`moved_${ctx.type}`)

  async function save() {
    if (problem || busy) { setError(problem); return }
    setBusy(true)
    setError('')
    try {
      const res = await fetch(`/api/v1/investment-transactions/${ctx.sale.id}/sale`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: edit.date, units: edit.units, unit_price: edit.unitPrice, fee_vnd: edit.fee, tax_vnd: edit.tax, received_vnd: edit.received,
          notes: edit.notes, affects_progress: edit.affectsProgress, difference: edit.difference,
          legs: edit.legs.map((l, i) => ({ purchase_id: ctx.legs[i].purchaseId, amount_vnd: l.amount, units: l.units, unit_price: l.unitPrice })),
        }),
      })
      if (!res.ok) {
        const { code } = await res.json().catch(() => ({})) as { code?: string }
        setError(t.has(`err_${code}`) ? t(`err_${code}`) : t('err_failed'))
        return
      }
      toast.success(t(ctx.legs.length > 0 ? 'savedMove' : 'saved'))
      onSaved()
    } catch {
      setError(t('err_failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <section style={card}>
        <h4 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>{t('source')}: {label(ctx.type, ctx.name)}</h4>
        <p style={small}>{t('sourceGoal')}: {goalName(ctx.goalName)}</p>
        {ctx.type !== 'bank' && (
          <>
            <div style={pair}>
              <Field id={`${uid}-u`} label={t(`units_${ctx.type}`)}><DecimalInput id={`${uid}-u`} data-testid="sale-units" className="cn-input tabular" value={d.units} onChange={(units) => setPart({ units })} /></Field>
              <Field id={`${uid}-p`} label={t(`price_${ctx.type}`)}><DecimalInput id={`${uid}-p`} data-testid="sale-price" className="cn-input tabular" value={d.unitPrice} onChange={(unitPrice) => setPart({ unitPrice })} /></Field>
            </div>
            <div style={pair}>
              <Field id={`${uid}-f`} label={t('fee')}><AmountInput id={`${uid}-f`} data-testid="sale-fee" className="cn-input tabular" value={d.fee} placeholder="0" onChange={(fee) => setPart({ fee })} /></Field>
              <Field id={`${uid}-x`} label={t('tax')}><AmountInput id={`${uid}-x`} data-testid="sale-tax" className="cn-input tabular" value={d.tax} placeholder="0" onChange={(tax) => setPart({ tax })} /></Field>
            </div>
          </>
        )}
        <Field id={`${uid}-r`} label={t('received')} hint={ctx.type === 'bank' ? t('principalStays', { amount: fmt(ctx.sale.principal) }) : t('receivedHint')}>
          <AmountInput id={`${uid}-r`} data-testid="sale-received" className="cn-input tabular" value={d.received} onChange={setReceived} />
        </Field>
        <p style={small}>{t('costSold')}: <b className="tabular">{fmt(plan.principal)}</b></p>
      </section>

      {asksChoice && (
        <div role="radiogroup" aria-label={t('chooseTitle')} data-testid="sale-choice" style={{ display: 'grid', gap: 6 }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>{t('chooseTitle')}</div>
          {(['all', 'keep'] as const).map((c) => (
            <label key={c} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, padding: '8px 12px', borderRadius: 10, border: `1px solid ${choice === c ? 'var(--c-navy)' : 'var(--c-line)'}`, cursor: 'pointer', opacity: c === 'all' && allLocked ? 0.55 : 1 }}>
              <input type="radio" name={`${uid}-c`} checked={choice === c} disabled={c === 'all' && allLocked} style={{ accentColor: 'var(--c-navy)', flexShrink: 0 }}
                onChange={() => { setError(''); setChoice(c); setD(c === 'all' ? follow(d) : { ...d, legs: legsOf(recorded.legs) }) }} />
              <span>
                <span style={{ display: 'block', fontSize: 13, fontWeight: 600 }}>{t(`choice_${c}`)}</span>
                <span style={{ ...small, display: 'block' }}>{t(`choice_${c}_hint`)}</span>
              </span>
            </label>
          ))}
        </div>
      )}

      {ctx.legs.map((leg, i) => (
        <section key={leg.purchaseId} style={card} data-testid="sale-leg">
          <h4 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>{t('destination')}: {label(leg.type, leg.name)}</h4>
          <p style={small}>{t('destinationGoal')}: {goalName(leg.goalName)}</p>
          <Field id={`${uid}-a${i}`} label={t('movedAmount')}>
            <AmountInput id={`${uid}-a${i}`} data-testid="leg-amount" className="cn-input tabular" value={d.legs[i].amount} disabled={!!leg.locked} onChange={(amount) => setLeg(i, { amount })} />
          </Field>
          {leg.type !== 'bank' && (
            <div style={pair}>
              <Field id={`${uid}-lp${i}`} label={t(`price_${leg.type}`)}><DecimalInput id={`${uid}-lp${i}`} data-testid="leg-price" className="cn-input tabular" value={d.legs[i].unitPrice} disabled={!!leg.locked} onChange={(unitPrice) => setLeg(i, { unitPrice })} /></Field>
              <Field id={`${uid}-lu${i}`} label={t(`units_${leg.type}`)}><DecimalInput id={`${uid}-lu${i}`} data-testid="leg-units" className="cn-input tabular" value={d.legs[i].units} disabled={!!leg.locked} onChange={(units) => setLeg(i, { units })} /></Field>
            </div>
          )}
          {leg.locked && <p style={small}>{t(`locked_${leg.locked}`)}</p>}
        </section>
      ))}

      {ctx.legs.length > 0 && (
        <section style={card} data-testid="sale-difference">
          <Row label={t('received')} value={fmt(Number(d.received))} />
          <Row label={t('movedTotal')} value={fmt(moved)} />
          <Row label={t('difference')} value={difference === 0 ? '0 ₫' : signed(difference)} strong color={tone(difference)} />
          {difference !== 0 && !mustChoose && (
            <>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minHeight: 44, fontSize: 13, lineHeight: 1.45, cursor: 'pointer' }}>
                <input type="checkbox" data-testid="sale-explain" checked={explained === difference} onChange={(e) => { setError(''); setExplained(e.target.checked ? difference : null) }} style={{ marginTop: 3, accentColor: 'var(--c-navy)', flexShrink: 0 }} />
                {t(difference > 0 ? 'explainLeft' : 'explainExtra', { amount: fmt(Math.abs(difference)) })}
              </label>
              {!legsUntouched && moved > 0 && choice !== 'all' && (
                <button type="button" className="cn-btn" style={{ justifyContent: 'center', minHeight: 44 }} onClick={() => setReceived(String(moved))}>{t('matchSource', { action: moveWord, amount: fmt(moved) })}</button>
              )}
            </>
          )}
        </section>
      )}

      <Field id={`${uid}-d`} label={ta('date')}><DateInput id={`${uid}-d`} type="date" className="cn-input tabular" value={d.date} max={today} onChange={(e) => change({ ...d, date: e.target.value })} /></Field>
      <Field id={`${uid}-n`} label={tc('notes')}><textarea id={`${uid}-n`} rows={2} className="cn-input" style={{ resize: 'none' }} value={d.notes} onChange={(e) => change({ ...d, notes: e.target.value })} /></Field>
      {ctx.legs.length === 0 && ctx.goalId && <AffectsProgressControl checked={d.affects} onChange={(affects) => change({ ...d, affects })} isVi={isVi} progressValue={0} targetAmount={null} />}

      {impact && (
        <section style={{ ...card, background: 'var(--c-card)' }} data-testid="sale-impact" aria-label={t('impact')}>
          <h4 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>{t('impact')}</h4>
          {([
            ['source', t('impactSource', { name: label(ctx.type, ctx.name) }), null, impact.source],
            ...(ctx.legs.length > 0 ? [['destination', t('impactDestination', { name: ctx.legs.map((l) => label(l.type, l.name)).join(', ') }), null, impact.destination] as const] : []),
            ['realized', t('impactRealized'), now.profit.realized, impact.realized],
            ['unrealized', t('impactUnrealized'), now.profit.unrealized, impact.unrealized],
            ['total', t('impactTotal'), now.profit.total, impact.total],
            ['netWorth', t('impactNetWorth'), now.netWorth, impact.netWorth],
            ['contributed', t('impactContributed'), now.profit.contributed, impact.contributed],
          ] as const).map(([id, name, before, delta]) => (
            <Row key={id} testId={`impact-${id}`} label={name} strong={id === 'netWorth'} value={delta === 0 ? t('unchanged') : <Change before={before} delta={delta} money={id === 'realized' || id === 'unrealized' || id === 'total' ? signed : fmt} />} />
          ))}
          {impact.goals.flatMap((g) => {
            const goal = now.goals.find((n) => n.goalId === g.goalId)
            if (!goal) return []
            const at = (v: number) => (goal.target ? fmtPct((v / goal.target) * 100, isVi).replace(/^\+/, '') : fmt(v))
            return [<Row key={g.goalId} testId="impact-goal" label={t('impactGoal', { name: goal.name })} value={`${at(goal.value)} → ${at(goal.value + g.value)} (${signed(g.value)})`} />]
          })}
          {impact.goals.length === 0 && <Row label={t('impactGoals')} value={t('unchanged')} />}
        </section>
      )}

      {/* Down to the very edge, over the padding of the scrolling body. */}
      <div style={{ display: 'grid', gap: 8, position: 'sticky', bottom: desktop ? -18 : -32, marginBottom: desktop ? -18 : -32, background: 'var(--c-card)', padding: `10px 0 ${desktop ? '16px' : 'calc(12px + env(safe-area-inset-bottom, 0px))'}`, borderTop: '1px solid var(--c-line)' }}>
        {(error || problem) && <p role={error ? 'alert' : undefined} data-testid="sale-problem" style={{ ...small, fontSize: 13, color: error ? 'var(--c-neg)' : 'var(--c-muted)' }}>{error || problem}</p>}
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" onClick={onCancel} className="cn-btn" style={{ flex: 1, justifyContent: 'center', minHeight: 44 }}>{tc('cancel')}</button>
          <PendingButton data-testid="sale-save" pending={busy} pendingLabel={tc('saving')} aria-disabled={!!problem || undefined} onClick={save} className="cn-btn primary" style={{ flex: 2, justifyContent: 'center', minHeight: 44, opacity: problem ? 0.55 : 1 }}>{t('save')}</PendingButton>
        </div>
      </div>
    </>
  )
}

function Row({ label, value, strong, color, testId }: { label: string; value: ReactNode; strong?: boolean; color?: string; testId?: string }) {
  return (
    <div data-testid={testId} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '2px 12px', fontSize: 13, lineHeight: 1.45, fontWeight: strong ? 600 : undefined }}>
      <span style={{ color: strong ? undefined : 'var(--c-muted)', minWidth: 0, overflowWrap: 'anywhere' }}>{label}</span>
      <span className="tabular" style={{ marginLeft: 'auto', textAlign: 'right', color }}>{value}</span>
    </div>
  )
}

function Change({ before, delta, money }: { before: number | null; delta: number; money: (v: number) => string }) {
  return <>{before != null && <>{money(before)} → {money(before + delta)} </>}<span style={{ color: tone(delta) }}>{before != null ? `(${signed(delta)})` : signed(delta)}</span></>
}
