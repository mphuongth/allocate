'use client'

// A deposit recorded over the opening balance, when it is corrected or deleted. What
// it stands for goes back and forth between the two, so both are shown before saving.

import { useEffect, useId, useState, type CSSProperties } from 'react'
import { useTranslations } from 'next-intl'
import { fmt } from '@/lib/formatters'
import { displayYm } from '@/lib/planPeriod'
import { canTakeMore, partAt, recordedImpact, recordedProblem, type DepositFigures, type RecordedBalance } from '@/lib/openingBalances'
import { fmtIsoDate } from './debtShared'
import { FigureRow, figureCard, signedVnd } from './saleFigures'
import { useFormField } from './formFieldError'

const text: CSSProperties = { margin: 0, fontSize: 13, lineHeight: 1.5 }
const change = (before: number, after: number) => `${fmt(before)} → ${fmt(after)}`

/** Undefined until known, null when the deposit stands for no opening balance. */
export function useRecordedBalance(txId: string | null, reload = 0): RecordedBalance | null | undefined {
  const [found, setFound] = useState<{ txId: string; recorded: RecordedBalance | null } | null>(null)
  useEffect(() => {
    if (!txId) return
    let live = true
    loadRecordedBalance(txId)
      .then((recorded) => { if (live) setFound({ txId, recorded }) })
      // The save asks the server again, and is refused there with nothing written.
      .catch(() => { if (live) setFound({ txId, recorded: null }) })
    // Opened again, it is asked again: the last edit may have changed it.
    return () => { live = false; setFound(null) }
  }, [txId, reload])
  return found && found.txId === txId ? found.recorded : undefined
}

export async function loadRecordedBalance(txId: string, signal?: AbortSignal): Promise<RecordedBalance | null> {
  const res = await fetch(`/api/v1/investment-transactions/${txId}/opening-balance`, { cache: 'no-store', signal })
  if (!res.ok) throw new Error('load failed')
  return (await res.json()).recorded ?? null
}

/** `more`: the amount above what is already recorded comes out of the opening balance too. */
export interface RecordedAnswer { more: boolean | null; agreed: boolean }
export const NO_RECORDED_ANSWER: RecordedAnswer = { more: null, agreed: false }

/** What still stops the save, as a key of `openingBalance`. */
export function recordedAnswerProblem(rec: RecordedBalance, next: DepositFigures, answer: RecordedAnswer): 'editWithdrawn' | 'editDated' | 'needMore' | 'needEditConfirm' | null {
  const blocked = recordedProblem(rec, next)
  if (blocked === 'withdrawn') return 'editWithdrawn'
  if (blocked === 'dated') return 'editDated'
  if (next.amount === rec.deposit.amount) return null
  if (canTakeMore(rec, next.amount) && answer.more === null) return 'needMore'
  return answer.agreed ? null : 'needEditConfirm'
}

/** Above the form: what this deposit stands for, and what cannot be changed here. */
export function RecordedBalanceNote({ recorded: r }: { recorded: RecordedBalance }) {
  const t = useTranslations('openingBalance')
  const fresh = r.deposit.amount - r.part
  return (
    <section data-testid="recorded-balance" style={{ display: 'grid', gap: 10, marginBottom: 16, background: 'var(--c-navy-tint)', borderRadius: 10, padding: '10px 12px' }}>
      <p style={text}>{t('editNote')}</p>
      <div style={{ ...figureCard, gap: 4, background: 'var(--c-card)' }}>
        <FigureRow label={t('editAmount')} value={fmt(r.deposit.amount)} strong />
        <FigureRow label={t('editPart', { month: displayYm(r.month) })} value={fmt(r.part)} />
        {fresh > 0 && <FigureRow label={t('editNew')} value={fmt(fresh)} />}
      </div>
      <p style={{ ...text, fontSize: 12, color: 'var(--c-muted)' }}>{t(r.fixed ? `editFixed_${r.fixed}` : 'editLocked', { month: displayYm(r.countedYm) })}</p>
    </section>
  )
}

function Dependents({ recorded }: { recorded: RecordedBalance }) {
  const t = useTranslations('openingBalance')
  return (
    <ul data-testid="recorded-dependents" style={{ ...figureCard, listStyle: 'none', margin: 0 }}>
      {recorded.dependents.map((d, i) => <li key={i}><FigureRow label={`${t(`dependent_${d.kind}`)} · ${fmtIsoDate(d.date)}`} value={fmt(d.amount)} /></li>)}
    </ul>
  )
}

function Impact({ recorded: r, next, part }: { recorded: RecordedBalance; next: DepositFigures | null; part: number }) {
  const t = useTranslations('openingBalance')
  const to = recordedImpact(r, next, part)
  return (
    <div data-testid="recorded-impact" style={{ display: 'grid', gap: 4 }}>
      {next && next.amount !== r.deposit.amount && <FigureRow label={t('impactDeposit')} value={change(r.deposit.amount, next.amount)} />}
      <FigureRow label={t('changeOpening', { month: displayYm(r.month) })} value={to.left === r.left ? fmt(r.left) : change(r.left, to.left)} />
      <FigureRow label={t('changeMonth', { month: displayYm(r.countedYm) })} value={to.contributed === r.contributed ? fmt(r.contributed) : change(r.contributed, to.contributed)} />
      <FigureRow label={t('impactCapital')} value={signedVnd(to.capital)} />
      {to.interest !== 0 && <FigureRow label={t('impactInterest')} value={signedVnd(to.interest)} />}
      <FigureRow label={t('impactNetWorth')} value={signedVnd(to.netWorth)} strong />
      {(to.capital !== 0 || to.interest !== 0) && (
        <p data-testid="recorded-why" style={{ ...text, fontSize: 12, color: 'var(--c-muted)' }}>
          {[to.capital !== 0 && t(to.capital > 0 ? 'whyAdded' : 'whyDropped', { amount: fmt(Math.abs(to.capital)) }), to.interest !== 0 && t('whyInterest')].filter(Boolean).join(' ')}
        </p>
      )}
    </div>
  )
}

/** One answer to where the rest of the amount comes from, with what it does to the money. */
function SourceCard({ recorded: r, next, more, name, id, on, onPick }: {
  recorded: RecordedBalance
  next: DepositFigures
  more: boolean
  name: string
  id?: string
  on: boolean
  onPick: () => void
}) {
  const t = useTranslations('openingBalance')
  const key = `${name}-${more ? 'same' : 'new'}`
  const part = partAt(r, next.amount, more)
  const taken = part - partAt(r, next.amount, false)
  const to = recordedImpact(r, next, part)
  const row = (label: string, value: string) => (
    <span style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0 12px' }}>
      <span style={{ color: 'var(--c-muted)' }}>{label}</span>
      <span className="tabular" style={{ marginLeft: 'auto', textAlign: 'right' }}>{value}</span>
    </span>
  )
  return (
    <label data-testid={`recorded-option-${more ? 'same' : 'new'}`} style={{ background: 'var(--c-card)', borderRadius: 10, padding: '12px', display: 'flex', alignItems: 'flex-start', gap: 10, minHeight: 44, cursor: 'pointer', border: `1.5px solid ${on ? 'var(--c-navy)' : 'var(--c-line)'}` }}>
      <input type="radio" name={name} id={id} checked={on} onChange={onPick} aria-labelledby={`${key}-title`} aria-describedby={`${key}-effect`} style={{ margin: '3px 0 0', flexShrink: 0 }} />
      <span style={{ flex: 1, minWidth: 0, display: 'grid', gap: 4 }}>
        <span id={`${key}-title`} style={{ fontWeight: 600 }}>{t(more ? 'sourceSame' : 'sourceNew')}</span>
        <span id={`${key}-effect`} style={{ display: 'grid', gap: 2 }}>
          {more && row(t('sourceTaken'), fmt(taken))}
          {row(t(r.part === r.deposit.amount ? 'sourceAdded' : 'editNew'), fmt(next.amount - part))}
          {row(t('sourceLeft'), more ? fmt(to.left) : t('sourceKept', { amount: fmt(to.left) }))}
          {row(t('impactCapital'), signedVnd(to.capital))}
          {to.interest !== 0 && row(t('impactInterest'), signedVnd(to.interest))}
          {row(t('impactNetWorth'), signedVnd(to.netWorth))}
          {to.capital === 0 && <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t(to.interest === 0 ? 'sourceNothing' : 'sourceOnlyInterest')}</span>}
        </span>
      </span>
    </label>
  )
}

/** Under the fields once something changed: which money it now is, and what saving does. */
export function RecordedBalanceEdit({ recorded: r, next, answer, onChange }: {
  recorded: RecordedBalance
  next: DepositFigures
  answer: RecordedAnswer
  onChange: (answer: RecordedAnswer) => void
}) {
  const t = useTranslations('openingBalance')
  const f = useFormField('openingBalance')
  const name = useId()
  const d = r.deposit
  if (next.amount <= 0 || (next.amount === d.amount && next.rate === d.rate && next.date === d.date && next.expiry === d.expiry)) return null
  const blocked = recordedProblem(r, next)
  const asks = canTakeMore(r, next.amount)
  const part = partAt(r, next.amount, asks && answer.more === true)
  const resplit = next.amount !== d.amount
  const card = { background: 'var(--c-card)', borderRadius: 10, padding: '10px 12px' }
  return (
    <fieldset data-testid="recorded-balance-edit" aria-describedby={f.invalid ? `${f.id}-error` : undefined}
      style={{ margin: 0, border: 'none', minWidth: 0, background: 'var(--c-warn-tint)', borderRadius: 10, padding: '10px 12px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, fontSize: 13, lineHeight: 1.5, color: 'var(--c-ink)' }}>
      <legend id={`${name}-ask`} style={{ float: 'left', padding: 0, fontWeight: 600 }}>
        {asks && !blocked ? t(r.part === d.amount ? 'moreAsk' : 'moreAskMixed', { amount: fmt(next.amount - partAt(r, next.amount, false)) }) : t(blocked ? 'editBlocked' : 'impactTitle')}
      </legend>
      {blocked ? <><p role="alert" style={text}>{t(blocked === 'dated' ? 'editDated' : 'editWithdrawn')}</p><Dependents recorded={r} /></> : <>
        {asks && (
          <div role="radiogroup" aria-labelledby={`${name}-ask`} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
            {([false, true] as const).map((more, i) => (
              <SourceCard key={String(more)} recorded={r} next={next} more={more} name={name} id={i === 0 ? f.id : undefined} on={answer.more === more} onPick={() => onChange({ more, agreed: false })} />
            ))}
          </div>
        )}
        {asks && answer.more !== null && <p style={{ ...text, fontWeight: 600 }}>{t('impactTitle')}</p>}
        {(!asks || answer.more !== null) && <div style={card}><Impact recorded={r} next={next} part={part} /></div>}
        {resplit && (!asks || answer.more !== null) && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, cursor: 'pointer', fontWeight: 600 }}>
            <input type="checkbox" id={asks ? undefined : f.id} data-testid="recorded-balance-agree" checked={answer.agreed} onChange={(e) => onChange({ ...answer, agreed: e.target.checked })} style={{ margin: 0, flexShrink: 0 }} />
            <span>{part === next.amount ? t('agreeAll', { amount: fmt(part) }) : t('agreeSplit', { part: fmt(part), fresh: fmt(next.amount - part) })}</span>
          </label>
        )}
        {part < r.part && <p style={{ ...text, fontSize: 12, color: 'var(--c-muted)' }}>{t('reallyLess')}</p>}
        {f.error}
      </>}
    </fieldset>
  )
}

/** In the question before it is deleted: what comes back, or what has to go first. */
export function RecordedBalanceDelete({ recorded }: { recorded: RecordedBalance }) {
  const t = useTranslations('openingBalance')
  return recordedProblem(recorded, null) ? (
    <div data-testid="recorded-delete-blocked" style={{ display: 'grid', gap: 10 }}>
      <p style={text}>{t('deleteBlocked')}</p>
      <Dependents recorded={recorded} />
    </div>
  ) : (
    <div data-testid="recorded-delete" style={figureCard}>
      <p style={text}>{t('deleteRestores', { amount: fmt(recorded.part) })}</p>
      <Impact recorded={recorded} next={null} part={0} />
    </div>
  )
}
