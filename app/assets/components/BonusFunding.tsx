'use client'

import { useEffect, useId, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { availableOn, bonusShortfall, type BonusData, type BonusUse } from '@/lib/bonuses'
import { fmt } from '@/lib/formatters'
import AmountInput from '@/components/ui/AmountInput'
import { Field } from './debtShared'
import { FieldError, hintText } from './bonusForm'
import { FigureRow } from './saleFigures'

// The bonus part of a purchase or a debt payment, inside the forms that record those.
// The bonus balance is read when the form opens; the database has the last word.

/** Undefined while it is read, null when it could not be. `key` names what it is for, null for nothing. */
function useBonusData(key: string | null): BonusData | null | undefined {
  const [data, setData] = useState<BonusData | null>()
  useEffect(() => {
    if (key === null) return
    let live = true
    fetch('/api/v1/bonuses', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((d) => { if (live) setData(Array.isArray(d?.uses) ? d : null) })
    return () => { live = false; setData(undefined) }
  }, [key])
  return key === null ? undefined : data
}
const usesOf = (data: BonusData | null | undefined, ...ids: string[]): BonusUse[] => data?.uses.filter((u) => u.source && ids.includes(u.source.id)) ?? []
const sum = (uses: BonusUse[]) => uses.reduce((s, u) => s + u.amount, 0)

/** Under the question of a delete: what goes back to the bonus balance with it. */
export function BonusRefundNote({ sourceIds }: { sourceIds: string[] }) {
  const t = useTranslations('bonuses')
  const back = sum(usesOf(useBonusData(sourceIds.join() || null), ...sourceIds))
  return back > 0 ? <p data-testid="bonus-refund" style={{ margin: 0, padding: '8px 10px', borderRadius: 8, background: 'var(--c-navy-tint)', fontSize: 12, lineHeight: 1.5 }}>{t('refundNote', { amount: fmt(back) })}</p> : null
}

interface Funding {
  /** The block for the form; null when no bonus has to do with it. */
  view: ReactNode
  /** What stops the save, in words; '' while it cannot be told yet. */
  problem: string | null
  /** What to send as `bonus_vnd`; undefined when nothing has to be said. */
  part: number | undefined
}

/**
 * `fromBonus`: a new purchase or payment opened from the bonus section. `sourceId`: one
 * already recorded, which a bonus may have paid for.
 */
export function useBonusFunding({ fromBonus = false, sourceId, amount, date }: { fromBonus?: boolean; sourceId?: string; amount: number; date: string }): Funding {
  const t = useTranslations('bonuses')
  const uid = useId()
  const about = sourceId ?? (fromBonus ? 'new' : null)
  const data = useBonusData(about)
  const [only, setOnly] = useState(false)
  const [typed, setTyped] = useState('')
  // The form can outlive one purchase; what was typed for it must not.
  useEffect(() => () => { setOnly(false); setTyped('') }, [about])
  const none = { view: null, problem: null, part: undefined }
  if (about === null) return none

  const box = (rows: ReactNode, problem: string | null) => (
    <section data-testid="bonus-funding" aria-label={t('source')} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, padding: '10px 12px', borderRadius: 10, background: 'var(--c-navy-tint)' }}>
      {rows}
      {problem && <FieldError>{problem}</FieldError>}
    </section>
  )
  const partField = (label: string) => (
    <Field id={`${uid}-part`} label={label}><AmountInput id={`${uid}-part`} className="cn-input" placeholder="0" value={typed} onChange={setTyped} /></Field>
  )

  if (sourceId) {
    const uses = usesOf(data, sourceId)
    if (!data || uses.length === 0) return none
    const used = sum(uses), was = uses[0].source!.amount
    // All of it was bonus money: what is no longer paid goes back. Otherwise only the
    // user knows which of the two sources a smaller amount came from.
    const asks = amount > 0 && amount < used && used < was && uses.length === 1
    const part = asks ? Number(typed) : amount > 0 ? Math.min(used, amount) : used
    const short = !asks && date && uses.length === 1 ? bonusShortfall({ ...data, uses: data.uses.map((u) => (u === uses[0] ? { ...u, date, amount: part } : u)) }) : null
    const problem = uses.length > 1 && amount > 0 && amount < used ? t('partMany')
      : asks && !(part > 0) ? t('partAgain') : asks && part > amount ? t('partTooBig')
      : short ? t('notEnough', { amount: fmt(availableOn({ ...data, uses: data.uses.filter((u) => u !== uses[0]) }, date)) }) : null
    return {
      problem, part: part !== used ? part : undefined,
      view: box(<>
        <FigureRow strong label={t('partUsed')} value={part !== used && part > 0 ? `${fmt(used)} → ${fmt(part)}` : fmt(used)} />
        {part < used && part > 0 && <span style={hintText}>{t('partBack', { amount: fmt(used - part) })}</span>}
        {amount > was && <span style={hintText}>{t('partMore', { amount: fmt(amount - was) })}</span>}
        {asks && partField(t('partLeft'))}
      </>, problem),
    }
  }

  const available = data ? availableOn(data, date) : 0
  const part = only ? Number(typed) : amount
  const problem = data === undefined ? '' : data === null ? t('loadFailed')
    : only && !(part > 0) ? t('partRequired') : part > amount && amount > 0 ? t('partTooBig')
    : part > available ? t('notEnough', { amount: fmt(available) }) : null
  return {
    problem, part,
    view: box(<>
      <FigureRow strong label={t('source')} value={t('section')} />
      {data && <FigureRow label={t('available')} value={fmt(available)} />}
      <details open={only || undefined}>
        <summary style={{ cursor: 'pointer', padding: '11px 0', lineHeight: '22px', fontSize: 13, color: 'var(--c-navy)' }}>{t('partly')}</summary>
        <div style={{ display: 'grid', gap: 6 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, fontSize: 13, cursor: 'pointer' }}>
            <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} style={{ margin: 0 }} />{t('partlyOn')}
          </label>
          {only && partField(t('partOf'))}
          {only && part > 0 && part < amount && <span style={hintText}>{t('partRest', { amount: fmt(amount - part) })}</span>}
        </div>
      </details>
    </>, only && typed === '' ? null : problem || null),
  }
}
