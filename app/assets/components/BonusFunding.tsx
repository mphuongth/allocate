'use client'

import { useEffect, useId, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { availableOn, bonusShortfall, type BonusData, type BonusUse } from '@/lib/bonuses'
import { fmt } from '@/lib/formatters'
import AmountInput from '@/components/ui/AmountInput'
import { Field } from './debtShared'
import { Choice, FieldError, hintText } from './bonusForm'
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
  /** Takes the user to what is wrong here, and says it even if nothing was typed. */
  reveal: () => void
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
  const [mixed, setMixed] = useState(false)
  // Null until typed: an edit then starts from what was used.
  const [typed, setTyped] = useState<string | null>(null)
  const [tried, setTried] = useState(false)
  // The form can outlive one purchase; what was typed for it must not.
  useEffect(() => () => { setMixed(false); setTyped(null); setTried(false) }, [about])
  const reveal = () => {
    setTried(true)
    const el = document.getElementById(`${uid}-part`) ?? document.getElementById(`${uid}-fix`) ?? document.getElementById(`${uid}-box`)
    el?.scrollIntoView?.({ block: 'center' })
    el?.focus({ preventScroll: true })
  }
  const none = { view: null, problem: null, part: undefined, reveal }
  if (about === null) return none

  const box = (rows: ReactNode) => (
    <section id={`${uid}-box`} tabIndex={-1} data-testid="bonus-funding" aria-label={t('source')} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, padding: '10px 12px', borderRadius: 10, background: 'var(--c-navy-tint)' }}>{rows}</section>
  )
  /** What is wrong, and the most that would fit, to be taken only by pressing it. */
  const trouble = (problem: string | null, most: number, label: string, take: () => void) => problem && <>
    <FieldError id={`${uid}-error`}>{problem}</FieldError>
    {most > 0 && <button id={`${uid}-fix`} type="button" className="cn-btn" onClick={take} style={{ justifySelf: 'start', minHeight: 44, height: 'auto', whiteSpace: 'normal', textAlign: 'left' }}>{label}</button>}
  </>
  const partField = (value: string, problem: string | null) => (
    <Field id={`${uid}-part`} label={t('partOf')}>
      <AmountInput id={`${uid}-part`} className="cn-input" placeholder="0" value={value} onChange={setTyped} {...(problem && { 'aria-invalid': true, 'aria-describedby': `${uid}-error` })} />
    </Field>
  )
  /** Where the money of the whole purchase comes from, and what that leaves. */
  const split = (part: number, available: number) => <>
    {part < amount && <FigureRow label={t('dealTotal')} value={fmt(amount)} />}
    <FigureRow label={t('fromBonus')} value={fmt(part)} />
    {part < amount && <FigureRow label={t('fromOther')} value={fmt(amount - part)} />}
    <FigureRow strong label={t('leftTitle')} value={fmt(available - part)} />
  </>

  if (sourceId) {
    const uses = usesOf(data, sourceId)
    if (!data || uses.length === 0) return none
    const used = sum(uses), was = uses[0].source!.amount
    // All of it was bonus money: what is no longer paid goes back. Otherwise only the
    // user knows which of the two sources a smaller amount came from.
    const asks = amount > 0 && amount < used && used < was && uses.length === 1
    const value = typed ?? String(used)
    const part = asks ? Number(value) : amount > 0 ? Math.min(used, amount) : used
    const available = availableOn({ ...data, uses: data.uses.filter((u) => !uses.includes(u)) }, date)
    const short = !asks && date && uses.length === 1 ? bonusShortfall({ ...data, uses: data.uses.map((u) => (u === uses[0] ? { ...u, date, amount: part } : u)) }) : null
    const problem = uses.length > 1 && amount > 0 && amount < used ? t('partMany')
      : asks && !(part > 0) ? t('partRequired') : asks && part > amount ? t('partOver', { amount: fmt(amount) })
      : short ? t('partShort', { amount: fmt(available) }) : null
    return {
      problem, reveal, part: part !== used ? part : undefined,
      view: box(<>
        <FigureRow strong label={t('partUsed')} value={part !== used && part > 0 && !problem ? `${fmt(used)} → ${fmt(part)}` : fmt(used)} />
        {asks && <FigureRow label={t('availableHere')} value={fmt(available)} />}
        {asks && partField(value, problem)}
        {trouble(problem, asks ? Math.min(amount, available) : 0, t('partSet', { amount: fmt(Math.min(amount, available)) }), () => setTyped(String(Math.min(amount, available))))}
        {asks && !problem && split(part, available)}
        {part < used && part > 0 && !problem && <span style={hintText}>{t('partBack', { amount: fmt(used - part) })}</span>}
        {amount > was && <span style={hintText}>{t('partMore', { amount: fmt(amount - was) })}</span>}
      </>),
    }
  }

  const available = data ? availableOn(data, date) : 0
  const most = Math.min(available, amount)
  const value = typed ?? ''
  const part = mixed ? Number(value) : amount
  const problem = data === undefined ? '' : data === null ? t('loadFailed')
    : mixed && !(part > 0) ? t('partRequired') : mixed && amount > 0 && part > amount && amount <= available ? t('partOver', { amount: fmt(amount) })
    : part > available ? t('partShort', { amount: fmt(available) }) : part > amount && amount > 0 ? t('partOver', { amount: fmt(amount) }) : null
  const said = mixed && !(part > 0) && !tried && data ? null : problem || null
  return {
    problem, part, reveal,
    view: box(<>
      <Choice label={t('source')} value={mixed ? 'mixed' : 'all'} onChange={(v) => setMixed(v === 'mixed')} options={[{ value: 'all', label: t('sourceAll') }, { value: 'mixed', label: t('sourceMixed') }]} />
      {data && <FigureRow label={t('available')} value={fmt(available)} />}
      {mixed && partField(value, said)}
      {trouble(said, data ? most : 0, mixed && amount <= available ? t('partSet', { amount: fmt(most) }) : t('partMost', { amount: fmt(most) }), () => { setMixed(true); setTyped(String(most)) })}
      {problem === null && amount > 0 && split(part, available)}
    </>),
  }
}
