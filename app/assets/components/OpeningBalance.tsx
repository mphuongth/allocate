'use client'

import { useEffect, useId, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { fmt } from '@/lib/formatters'
import type { OpeningBalanceRow } from '@/lib/openingBalances'
import { useFormField } from './formFieldError'

/** The goal's history, where a month is taken out of the opening balance by hand. */
const openingBalanceHref = (goalId: string) => `/dashboard?goal=${encodeURIComponent(goalId)}&tab=history`

async function setRemoved(id: string, removed: boolean): Promise<boolean> {
  try {
    return (await fetch(`/api/v1/recurring-opening-balances/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ removed }),
    })).ok
  } catch { return false }
}

/**
 * Takes one month out of a goal's opening balance: it was not saved after all, or
 * it is recorded as a deposit now and would count twice. With the way back.
 */
export function RemoveOpeningBalance({ id, amount, onChanged }: { id: string; amount: number; onChanged: () => void }) {
  const t = useTranslations('openingBalance')
  const isVI = useLocale() === 'vi'
  const [busy, setBusy] = useState(false)
  async function change(removed: boolean) {
    setBusy(true)
    const ok = await setRemoved(id, removed)
    setBusy(false)
    if (!ok) { toast.error(t('failed')); return }
    if (removed) toast.success(t('removed', { amount: fmt(amount) }), { duration: 8000, action: { label: isVI ? 'Hoàn tác' : 'Undo', onClick: () => change(false) } })
    onChanged()
  }
  return (
    <button type="button" data-testid="remove-opening-balance" className="cn-btn ghost" disabled={busy} onClick={() => change(true)}
      style={{ minHeight: 32, padding: '0 8px', margin: '2px 0 0 -8px', fontSize: 12, color: 'var(--c-navy)' }}>
      {t('remove')}
    </button>
  )
}

/** What a month already counts for in this saving's opening balance; null when nothing. */
export function useOpeningBalance(savingId: string | null, ym: string, reload = 0): OpeningBalanceRow | null {
  const [found, setFound] = useState<{ key: string; row: OpeningBalanceRow | null } | null>(null)
  const key = `${savingId}:${ym}`
  useEffect(() => {
    if (!savingId || !ym) return
    let live = true
    fetch(`/api/v1/recurring-opening-balances?month=${ym}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { balances: [] }))
      .then(({ balances }: { balances: OpeningBalanceRow[] }) => {
        if (live) setFound({ key: `${savingId}:${ym}`, row: (balances ?? []).find((b) => b.saving_id === savingId) ?? null })
      })
      // Without it the deposit is recorded as new money, as before.
      .catch(() => {})
    return () => { live = false }
  }, [savingId, ym, reload])
  return found?.key === key ? found.row : null
}

/** Which money is being recorded: new, or the money the opening balance already counts. */
export type OpeningBalanceAnswer = { same: boolean | null; agreed: boolean }
export const NO_ANSWER: OpeningBalanceAnswer = { same: null, agreed: false }

/** What still stops the save, as a key of `openingBalance`. */
export function openingBalanceProblem(balance: OpeningBalanceRow, answer: OpeningBalanceAnswer, amount: number): 'needChoice' | 'tooSmall' | 'needConfirm' | null {
  if (answer.same === null) return 'needChoice'
  if (!answer.same) return null
  if (amount > 0 && amount < balance.amount_vnd) return 'tooSmall'
  return answer.agreed ? null : 'needConfirm'
}

/**
 * On the form that records a month whose money may already be counted. The user says
 * which money this is, and sees what the answer does before anything is saved.
 */
export function OpeningBalanceChoice({ balance, ym, countedYm, amount, contributed, answer, onChange, onCheck }: {
  balance: OpeningBalanceRow
  /** The balance's month. */
  ym: string
  /** The month the deposit counts for. */
  countedYm: string
  amount: number
  /** Already recorded for that month, when known. */
  contributed: number | null
  answer: OpeningBalanceAnswer
  onChange: (answer: OpeningBalanceAnswer) => void
  /** Before leaving for the goal's history; may hold the link back. */
  onCheck?: (e: React.MouseEvent, href: string) => void
}) {
  const t = useTranslations('openingBalance')
  const f = useFormField('openingBalance')
  const name = useId()
  const monthOf = (v: string) => `${v.slice(5)}/${v.slice(0, 4)}`
  const month = monthOf(ym)
  const held = fmt(balance.amount_vnd)
  const small = answer.same === true && amount > 0 && amount < balance.amount_vnd
  const added = answer.same ? amount - balance.amount_vnd : amount
  const link = (text: string) => balance.goal_id && (
    <Link href={openingBalanceHref(balance.goal_id)} onClick={(e) => onCheck?.(e, openingBalanceHref(balance.goal_id!))} data-testid="opening-balance-check"
      style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 13, fontWeight: 600, color: 'var(--c-navy)', textDecoration: 'underline' }}>{text}</Link>
  )
  const line = (label: string, value: string) => (
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0 12px' }}>
      <dt style={{ color: 'var(--c-muted)' }}>{label}</dt>
      <dd style={{ margin: '0 0 0 auto', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{value}</dd>
    </div>
  )
  const card = { background: 'var(--c-card)', borderRadius: 10, padding: '10px 12px' }
  return (
    <fieldset data-testid="opening-balance-choice" aria-describedby={f.invalid ? `${f.id}-error` : undefined}
      style={{ margin: 0, border: 'none', minWidth: 0, background: 'var(--c-warn-tint)', borderRadius: 10, padding: '10px 12px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, fontSize: 13, lineHeight: 1.5, color: 'var(--c-ink)' }}>
      <legend style={{ float: 'left', padding: 0 }}>{t('explain', { month, amount: held })}</legend>
      {([false, true] as const).map((same, i) => {
        const on = answer.same === same
        return (
          <label key={String(same)} style={{ ...card, display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, cursor: 'pointer', border: `1.5px solid ${on ? 'var(--c-navy)' : 'transparent'}` }}>
            <input type="radio" name={name} id={i === 0 ? f.id : undefined} checked={on} onChange={() => onChange({ same, agreed: false })} style={{ margin: 0, flexShrink: 0 }} />
            <span>{t(same ? 'isSame' : 'isNew')}</span>
          </label>
        )
      })}
      {answer.same === null && link(t('unsure'))}
      {small ? (
        <div role="alert" data-testid="opening-balance-small" style={card}>
          {t('tooSmall', { amount: held })}
          <div>{link(t('openHistory'))}</div>
        </div>
      ) : answer.same !== null && amount > 0 && (
        <div data-testid="opening-balance-effect" style={{ ...card, display: 'grid', gap: 6 }}>
          <dl style={{ margin: 0, display: 'grid', gap: 4 }}>
            {line(t('changeOpening', { month }), answer.same ? `${held} → ${fmt(0)}` : held)}
            {line(t('changeMonth', { month: monthOf(countedYm) }), contributed === null ? `+${fmt(amount)}` : `${fmt(contributed)} → ${fmt(contributed + amount)}`)}
            {line(t('changeAssets'), added > 0 ? `+${fmt(added)}` : t('addNone'))}
          </dl>
          {answer.same && <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('interestNote')}</span>}
        </div>
      )}
      {answer.same && !small && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, cursor: 'pointer', fontWeight: 600 }}>
          <input type="checkbox" data-testid="opening-balance-agree" checked={answer.agreed} onChange={(e) => onChange({ same: true, agreed: e.target.checked })} style={{ margin: 0, flexShrink: 0 }} />
          <span>{t('confirmSame', { amount: held })}</span>
        </label>
      )}
      {!small && f.error}
      <details style={{ fontSize: 12 }}>
        <summary style={{ minHeight: 32, display: 'list-item', alignContent: 'center', cursor: 'pointer', fontWeight: 600, color: 'var(--c-navy)' }}>{t('termsTitle')}</summary>
        <dl style={{ margin: 0, display: 'grid', gap: 6 }}>
          {(['termOpening', 'termPlanned', 'termNew'] as const).map((k) => (
            <div key={k}>
              <dt style={{ display: 'inline', fontWeight: 600 }}>{t(k)}: </dt>
              <dd style={{ display: 'inline', margin: 0 }}>{t(`${k}Desc`)}</dd>
            </div>
          ))}
        </dl>
      </details>
    </fieldset>
  )
}
