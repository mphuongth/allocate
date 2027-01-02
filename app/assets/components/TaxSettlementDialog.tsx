'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { yearOf, type Bonus } from '@/lib/bonuses'
import { todayIso } from '@/lib/dates'
import { fmt } from '@/lib/formatters'
import { bonusNet, incomeBefore, monthIncome, settlementEffect, settlementsOf, SETTLEMENT_KINDS, type IncomeStatus, type TaxSettlement } from '@/lib/taxSettlements'
import AmountInput from '@/components/ui/AmountInput'
import { Choice, EntryDialog, hintText, noteBox, yearOptions } from './bonusForm'
import { Field, fmtIsoDate } from './debtShared'
import { FigureChange, FigureRow, signedVnd, tone } from './saleFigures'

/** The month's income without the settlement in hand; null when the month has no plan. */
type Income = number | null
/** `salary`: what was typed for the month, before any settlement is taken off it. */
interface Read { income: Income; salary: number }

async function readIncome(ym: string, except?: string): Promise<Read | null> {
  const r = await fetch(`/api/v1/monthly-plans?month=${Number(ym.slice(5))}&year=${ym.slice(0, 4)}`, { cache: 'no-store' }).catch(() => null)
  if (r?.status === 404) return { income: null, salary: 0 }
  const plan = r?.ok ? await r.json().catch(() => null) : null
  return plan ? { salary: Number(plan.salary_vnd), income: monthIncome(Number(plan.salary_vnd), (plan.tax_settlements ?? []).filter((s: TaxSettlement) => s.id !== except)).available } : null
}

/** From next December back three years, newest first. */
function payMonths(today: string, ...more: (string | null)[]): string[] {
  const last = (yearOf(today) + 1) * 12 + 11
  const list = Array.from({ length: 48 }, (_, i) => last - i).map((n) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`)
  return [...new Set([...list, ...more.filter((m): m is string => !!m)])].sort().reverse()
}

/**
 * A yearly tax settlement that came through a salary: first what it was, then how the
 * month's income takes it in. That second answer is always the user's.
 */
export default function TaxSettlementDialog({ settlement: given, data: opened, defaultYear, desktop, onClose, onSaved }: {
  settlement?: TaxSettlement; data: { bonuses: Bonus[]; settlements: TaxSettlement[] }; defaultYear?: number; desktop: boolean; onClose: () => void
  /** What was stored, and whether under a year it was not in before; null after a delete. */
  onSaved: (stored: { taxYear: number; moved: boolean } | null) => Promise<void>
}) {
  const t = useTranslations('bonuses')
  const [old] = useState(given)
  const [data] = useState(opened)
  const [bonusId, setBonusId] = useState(old?.bonusId ?? '')
  const today = todayIso()
  const thisMonth = today.slice(0, 7)
  const [taxYear, setTaxYear] = useState(old?.taxYear ?? defaultYear ?? yearOf(today) - 1)
  const [kind, setKind] = useState(old?.kind ?? 'deduction')
  const [amount, setAmount] = useState(old ? String(old.amount) : '')
  const [payYm, setPayYm] = useState(old ? old.payYm ?? '' : thisMonth)
  const [note, setNote] = useState(old?.note ?? '')
  const [step, setStep] = useState<Read | null>(null)
  const [status, setStatus] = useState<IncomeStatus | null>(null)
  // The pay of the month as the user says it was, when an applied settlement was in it all along.
  const [actual, setActual] = useState('')
  // And what it was before one the income holds already, when that is to be taken off after all.
  const [before, setBefore] = useState('')
  // What the stored one did to its month, which a move or a delete undoes.
  const undoes = old?.incomeStatus === 'adjusted' && old.payYm ? old.payYm : null
  const [oldIncome, setOldIncome] = useState<Income>(null)
  const loadOld = useCallback(async () => { if (undoes) setOldIncome((await readIncome(undoes, old!.id))?.income ?? null) }, [undoes, old])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- set after the await
  useEffect(() => { loadOld() }, [loadOld])

  const value = Number(amount)
  const effect = settlementEffect({ kind, amount: value })
  const month = payYm && fmtIsoDate(payYm)
  const moved = !!old && old.payYm !== payYm
  // What the bonus it belongs to comes to with it, and the one it is taken from without it.
  const withIt = (id: string): TaxSettlement[] => [
    ...settlementsOf(data.settlements, id).filter((s) => s.id !== old?.id),
    ...(id === bonusId && value > 0 ? [{ id: old?.id ?? 'new', taxYear, kind, amount: value, payYm: payYm || null, incomeStatus: 'history' as const, bonusId: id, note: null }] : []),
  ]
  const nets = [...new Set([bonusId, old?.bonusId])].flatMap((id) => data.bonuses.filter((b) => b.id === id)).map((b) => ({ bonus: b, ...bonusNet(b.amount, withIt(b.id), today) }))
  // What its month lives on today, and what it has without it.
  const undo = undoes && oldIncome !== null ? { now: oldIncome + settlementEffect(old!), after: oldIncome } : null
  // A refund may be what covers the tax of the month it leaves (20270110000001).
  const needed = undo && old!.kind === 'refund' && undo.after < 0 ? t('taxStillNeeded', { month: fmtIsoDate(undoes!), short: fmt(-undo.after) }) : null
  // Still taken into the same month: an edit replaces its effect there, and adds none.
  const replaces = !!undoes && !moved
  // In the month's income already: taken off as it stands, it would go twice.
  const held = old?.incomeStatus === 'included' && !moved
  // The month it moves to, looked up as soon as it is picked.
  const [target, setTarget] = useState<{ ym: string; income: Income } | null>(null)
  const goesTo = undoes && moved ? payYm : ''
  useEffect(() => {
    let current = true
    if (goesTo) readIncome(goesTo, old!.id).then((r) => { if (current) setTarget(r && { ym: goesTo, income: r.income }) })
    return () => { current = false }
  }, [goesTo, old])
  const there = goesTo && target?.ym === goesTo ? target.income : null

  async function next() {
    const read = await readIncome(payYm, old?.id)
    if (!read) return false
    setStep(read)
    // Known already for the same month and direction; for anything else it is asked.
    const same = old && !moved && (old.kind === kind || replaces) ? old.incomeStatus : null
    if (replaces && read.income !== null) setActual(String(read.income + settlementEffect(old!)))
    if (held && read.income !== null) {
      const was = incomeBefore(old!, read.salary)
      setBefore(was.known ? String(was.amount + read.income - read.salary) : '')
    }
    setStatus(read.income === null ? (payYm >= thisMonth ? 'pending' : same === 'history' || same === 'pending' ? same : null) : same === 'adjusted' || same === 'included' ? same : null)
    return true
  }

  const income = step?.income ?? null
  const ask = income !== null || (!!step && payYm < thisMonth)
  const incomeNow = income === null ? 0 : replaces ? income + settlementEffect(old!) : income
  const corrects = replaces && income !== null && status === 'included'
  const rebases = held && income !== null && status === 'adjusted'
  const rebased = Number(before) + effect

  type Row = [label: string, value: ReactNode]
  const figures = (rows: Row[]) => (
    <span style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 4 }}>{rows.map(([label, v]) => <FigureRow key={label} label={label} value={v} />)}</span>
  )
  /** What a month has before and after the save: the result first to the eye, then the change. */
  const outcome = (now: number, after: number, label = t('incomeSaved')): Row[] => [
    [label, <strong key="after" style={{ fontSize: 16 }}>{fmt(after)}</strong>],
    [t('incomeChange'), <strong key="change" style={{ color: tone(after - now) }}>{signedVnd(after - now)}</strong>],
  ]
  const monthChange = (label: string, ym: string, now: number, after: number) => <>
    <span>{label}</span>
    <FigureRow strong label={t('incomeOf', { month: fmtIsoDate(ym) })} value={<FigureChange before={now} delta={after - now} money={fmt} />} />
  </>
  const undoBox = undo && <div data-testid="tax-undo" style={{ ...noteBox, display: 'grid', gap: 4 }}>{monthChange(t('taxUndo', { month: fmtIsoDate(undoes!) }), undoes!, undo.now, undo.after)}</div>

  const common = {
    desktop, title: t(old ? 'taxEdit' : 'taxTitle'), editing: !!old, url: `/api/v1/tax-settlements${old ? `/${old.id}` : ''}`, onClose,
    onSaved: (method: string) => onSaved(method === 'DELETE' ? null : { taxYear, moved: old?.taxYear !== taxYear }),
    body: () => ({ tax_year: taxYear, kind, amount_vnd: value, pay_ym: payYm || null, income_status: payYm ? status : 'history', note: note.trim() || null, bonus_id: bonusId || null, ...((corrects || rebases) && { plan_income_vnd: corrects ? Number(actual) : rebased }) }),
  }
  const text = {
    save: t(step || !payYm ? (old ? 'saveChanges' : 'taxSave') : 'next'), saved: t(old ? 'taxUpdated' : 'taxSaved', { year: taxYear }),
    deleteAsk: old && <>
      <span>{t('taxDeleteAsk', { year: old.taxYear, amount: fmt(old.amount) })}</span>
      {undoes ? undo && <><strong>{t('taxImpact', { month: fmtIsoDate(undoes) })}</strong>{figures([[t('incomeNow'), fmt(undo.now)], ...outcome(undo.now, undo.after, t('incomeDeleted'))])}</> : <span style={hintText}>{t('taxDeleteNoChange')}</span>}
      {data.bonuses.filter((b) => b.id === old.bonusId).map((b) => (
        <FigureRow key={b.id} label={t('netOf', { name: b.name })} value={<FigureChange before={b.net} delta={bonusNet(b.amount, settlementsOf(data.settlements, b.id).filter((s) => s.id !== old.id), today).net - b.net} money={fmt} />} />
      ))}
    </>,
    deleteConfirm: t('taxDelete'), deleted: t('taxDeleted'),
  }
  return (
    <EntryDialog {...common} text={text} next={step || !payYm ? undefined : next} onBack={step ? () => setStep(null) : undefined} deleteBlocked={needed ?? undefined}
      wrong={{
        amount: value > 0 ? null : t('amountPositive'),
        month: moved ? needed : null,
        bonus: nets.some((n) => n.lowest < 0) ? t('refused_bonus_net') : null,
        actual: corrects && !(Number(actual) > 0) ? t('amountPositive') : null,
        before: !rebases ? null : !(Number(before) > 0) ? t('beforeNeeded') : rebased <= 0 ? t('refused_tax_income_negative') : null,
        status: step && ask && !status ? t('taxAnswer') : status === 'adjusted' && !held && income !== null && income + effect < 0 ? t('refused_tax_income_negative') : null,
      }}>
      {(f) => !step ? <>
        <Field id={f.id('year')} label={t('taxYear')}>
          <select id={f.id('year')} className="cn-input" value={taxYear} onChange={(e) => setTaxYear(Number(e.target.value))}>
            {yearOptions(yearOf(today), taxYear).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </Field>
        <Choice label={t('taxKind')} value={kind} onChange={setKind} options={SETTLEMENT_KINDS.map((v) => ({ value: v, label: t(`taxKind_${v}`) }))} />
        <Field id={f.id('amount')} label={t('amountShort')}>
          <AmountInput {...f.input('amount')} autoFocus={!old} placeholder="0" value={amount} onChange={(v) => { setAmount(v); f.touch('amount') }} />
          {f.error('amount')}
        </Field>
        <Field id={f.id('month')} label={t('payMonth')} hint={payYm ? undefined : t('payMonthHint')}>
          <select {...f.input('month')} value={payYm} onChange={(e) => { setPayYm(e.target.value); f.touch('month') }}>
            {payMonths(today, old?.payYm ?? null).map((m) => <option key={m} value={m}>{t('monthN', { month: fmtIsoDate(m) })}</option>)}
            <option value="">{t('payMonthNone')}</option>
          </select>
          {f.error('month')}
        </Field>
        {data.bonuses.length > 0 && (
          <Field id={f.id('bonus')} label={t('taxOfBonus')} hint={t('taxOfBonusHint')}>
            <select {...f.input('bonus')} value={bonusId} onChange={(e) => { setBonusId(e.target.value); f.touch('bonus') }}>
              <option value="">{t('taxOfNone')}</option>
              {data.bonuses.map((b) => <option key={b.id} value={b.id}>{`${b.name} · ${fmt(b.amount)} · ${fmtIsoDate(b.receivedDate)}`}</option>)}
            </select>
            {f.error('bonus')}
          </Field>
        )}
        {nets.some((n) => n.net !== n.bonus.net) && nets.every((n) => n.lowest >= 0) && (
          <div data-testid="tax-net" style={{ ...noteBox, display: 'grid', gap: 4 }}>
            {nets.map((n) => <FigureRow key={n.bonus.id} label={t('netOf', { name: n.bonus.name })} value={<FigureChange before={n.bonus.net} delta={n.net - n.bonus.net} money={fmt} />} />)}
          </div>
        )}
        <Field id={f.id('note')} label={t('note')}>
          <textarea id={f.id('note')} className="cn-input" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} style={{ resize: 'vertical' }} />
        </Field>
        {undo && !replaces && undoBox}
        {there !== null && value > 0 && there + effect >= 0 && (
          <div data-testid="tax-there" style={{ ...noteBox, display: 'grid', gap: 4 }}>{monthChange(t('taxThere', { month }), goesTo, there, there + effect)}</div>
        )}
        {undo && replaces && value > 0 && undo.after + effect >= 0 && (
          <div data-testid="tax-impact" style={{ ...noteBox, display: 'grid', gap: 4 }}>
            <strong>{t('taxImpact', { month })}</strong>
            {figures([[t('incomeNow'), fmt(undo.now)], ...outcome(undo.now, undo.after + effect)])}
          </div>
        )}
        <p style={hintText}>{t('taxHint')}</p>
      </> : <>
        <div style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--c-muted)' }}>{t('taxSummary', { year: taxYear })} · {t('monthN', { month })} · <strong className="tabular" style={{ color: 'var(--c-ink)' }}>{signedVnd(effect)}</strong></div>
        {moved && undoBox}
        {income !== null ? (
          <Choice stacked firstId={f.id('status')} label={t(kind === 'deduction' ? 'taxAskDeduction' : 'taxAskRefund', { month })} value={status} onChange={setStatus}
            options={[
              { value: 'adjusted' as IncomeStatus, label: t('taxApply'), disabled: !held && income + effect < 0, details: held ? <span style={hintText}>{t('beforeFirst')}</span> : income + effect < 0 ? <span style={hintText}>{t('refused_tax_income_negative')}</span> : <>
                {figures([[t('incomeNow'), fmt(incomeNow)], ...(replaces ? [[t('taxNow'), signedVnd(settlementEffect(old!))], [t('taxThen'), signedVnd(effect)]] as Row[] : []), ...outcome(incomeNow, income + effect)])}
                {replaces && <span style={hintText}>{t('incomeBefore', { amount: fmt(income) })}</span>}
              </> },
              { value: 'included' as IncomeStatus, label: t('taxIncluded'), details: <>{figures([[t('incomeNow'), fmt(incomeNow)], ...outcome(incomeNow, replaces ? Number(actual) : income)])}<span style={hintText}>{t('taxIncludedHint')}</span></> },
            ]} />
        ) : ask ? (
          <Choice stacked firstId={f.id('status')} label={t('taxNoPlanPast', { month })} value={status} onChange={setStatus}
            options={[{ value: 'history' as IncomeStatus, label: t('taxKeepHistory') }, { value: 'pending' as IncomeStatus, label: t('taxKeepPending') }]} />
        ) : (
          <div style={{ ...noteBox, display: 'grid', gap: 4 }}><strong>{t('taxPending', { month })}</strong><span>{t('taxPendingHint')}</span></div>
        )}
        {corrects && (
          <Field id={f.id('actual')} label={t('incomeActual', { month })} hint={t('incomeActualHint')}>
            <AmountInput {...f.input('actual')} value={actual} onChange={(v) => { setActual(v); f.touch('actual') }} />
            {f.error('actual')}
          </Field>
        )}
        {rebases && (
          <div data-testid="tax-rebase" style={{ ...noteBox, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
            <strong>{t('beforeTitle')}</strong>
            <span>{t('beforeText')}</span>
            <Field id={f.id('before')} label={t('before')} hint={income !== step!.salary ? t('beforeOthers') : undefined}>
              <AmountInput {...f.input('before')} placeholder="0" value={before} onChange={(v) => { setBefore(v); f.touch('before') }} />
              {f.error('before')}
            </Field>
            {before === '' && <button type="button" className="cn-btn" onClick={() => setBefore(String(income - settlementEffect(old!)))} style={{ minHeight: 44, height: 'auto', justifySelf: 'start', whiteSpace: 'normal', textAlign: 'left' }}>{t('beforeUse', { amount: fmt(income - settlementEffect(old!)) })}</button>}
            {figures([[t('incomeNow'), fmt(income)], [t('taxHeading'), signedVnd(effect)], ...(Number(before) > 0 && rebased > 0 ? outcome(income, rebased) : [])])}
          </div>
        )}
        {f.error('status')}
        <p style={hintText}>{t('taxNoBalance')}</p>
      </>}
    </EntryDialog>
  )
}
