'use client'

import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { fmt } from '@/lib/formatters'
import { incomeBefore, monthIncome, settlementEffect, type TaxAnswers, type TaxSettlement } from '@/lib/taxSettlements'
import type { MonthlyPlan } from '@/features/planning/contracts'
import { FigureRow, signedVnd } from '@/app/assets/components/saleFigures'
import { saveIncome } from '../planActions'

// The yearly tax settlement inside a month's income. The plan shows it only in the
// month it came through the pay, and never decides by itself whether the typed income
// already holds it.

const settlementsOf = (plan: MonthlyPlan | null) => (plan?.tax_settlements ?? []).filter((s) => s.incomeStatus !== 'history')
const withAnswers = (settlements: TaxSettlement[], answers: TaxAnswers) => settlements.map((s) => ({ ...s, incomeStatus: answers[s.id] ?? ('pending' as const) }))

/** What is known now; a settlement still waiting has no answer. */
export const answersOf = (plan: MonthlyPlan | null): TaxAnswers =>
  Object.fromEntries(settlementsOf(plan).flatMap((s) => (s.incomeStatus === 'adjusted' || s.incomeStatus === 'included' ? [[s.id, s.incomeStatus]] : [])))

export function answersProblem(plan: MonthlyPlan | null, salary: number, answers: TaxAnswers, isVI: boolean): string | null {
  const settlements = settlementsOf(plan)
  if (settlements.some((s) => !answers[s.id])) return isVI ? 'Hãy cho biết thu nhập này đã bao gồm khoản quyết toán thuế chưa.' : 'Say whether this income already includes the tax settlement.'
  if (monthIncome(salary, withAnswers(settlements, answers)).available < 0) return isVI ? 'Khoản thuế bị trừ đang lớn hơn thu nhập này.' : 'The tax taken is more than this income.'
  return null
}

/**
 * The figure that goes with these answers: the month stays as it is when only the way a
 * settlement is counted changes. Null when that takes an income only the user knows, the
 * one before a settlement it holds; `hint` is then what it was if nothing else changed.
 */
function incomeFor(plan: MonthlyPlan, answers: TaxAnswers) {
  let salary = plan.salary_vnd, known = true
  for (const s of settlementsOf(plan)) {
    if (s.incomeStatus === 'adjusted' && answers[s.id] === 'included') salary += settlementEffect(s)
    if (s.incomeStatus === 'included' && answers[s.id] === 'adjusted') { salary -= settlementEffect(s); known = known && incomeBefore(s, plan.salary_vnd).known }
  }
  return { salary: known ? salary : null, hint: salary }
}

/** What the figure typed stands for, once there is a settlement to tell it apart from. */
export function incomeFieldLabel(answers: TaxAnswers, isVI: boolean): string | null {
  const all = Object.values(answers)
  if (all.length === 0) return null
  return all.includes('adjusted')
    ? (isVI ? 'Thu nhập cơ sở, chưa tính quyết toán thuế (VND)' : 'Base income, before the tax settlement (VND)')
    : (isVI ? 'Thu nhập thực nhận, đã gồm quyết toán thuế (VND)' : 'Income received, tax settlement included (VND)')
}

const settlementName = (s: TaxSettlement, isVI: boolean) => (isVI ? `Quyết toán thuế ${s.taxYear}` : `${s.taxYear} tax settlement`)

export function IncomeDetails({ plan, isVI }: { plan: MonthlyPlan; isVI: boolean }) {
  const settlements = settlementsOf(plan).filter((s) => s.incomeStatus !== 'pending')
  if (settlements.length === 0) return null
  const { base, adjustment, available } = monthIncome(plan.salary_vnd, settlements)
  const adjusted = settlements.some((s) => s.incomeStatus === 'adjusted')
  return (
    <details data-testid="income-details" style={{ fontSize: 13 }}>
      <summary style={{ cursor: 'pointer', padding: '11px 0', lineHeight: '22px', color: 'var(--c-navy)', fontWeight: 500 }}>{isVI ? 'Chi tiết thu nhập' : 'Income details'}</summary>
      <div style={{ display: 'grid', gap: 6, paddingBottom: 4 }}>
        <FigureRow label={adjusted ? (isVI ? 'Thu nhập cơ sở' : 'Base income') : (isVI ? 'Thu nhập thực nhận' : 'Income received')} value={fmt(base)} />
        {settlements.map((s) => <FigureRow key={s.id} label={settlementName(s, isVI)} value={s.incomeStatus === 'included' ? (isVI ? 'Đã bao gồm' : 'Included') : signedVnd(settlementEffect(s))} />)}
        {adjustment !== 0 && <div style={{ borderTop: '1px solid var(--c-line)', paddingTop: 6 }}><FigureRow strong label={isVI ? 'Thu nhập khả dụng' : 'Income available'} value={fmt(available)} /></div>}
      </div>
    </details>
  )
}

/** Settlements recorded before this month had an income: each is asked about once. */
export function PendingTax({ plan, isVI, onSaved }: { plan: MonthlyPlan; isVI: boolean; onSaved: (salaryVnd: number, answers: TaxAnswers) => void }) {
  const waiting = settlementsOf(plan).filter((s) => s.incomeStatus === 'pending')
  const sending = useRef(false)
  const [busy, setBusy] = useState(false)
  if (waiting.length === 0) return null
  const now = monthIncome(plan.salary_vnd, settlementsOf(plan)).available

  async function answer(id: string, status: TaxAnswers[string]) {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    const r = await saveIncome({ planId: plan.id, month: plan.month, year: plan.year, salaryVnd: plan.salary_vnd, taxStatuses: { [id]: status } })
    if (r.ok) onSaved(plan.salary_vnd, { [id]: status })
    else toast.error(isVI ? 'Chưa lưu được. Hãy thử lại.' : 'Could not save. Try again.')
    sending.current = false
    setBusy(false)
  }

  const choice = { width: '100%', minHeight: 44, height: 'auto', padding: '9px 12px', display: 'grid', gap: 2, justifyItems: 'start', textAlign: 'left', whiteSpace: 'normal' } as const
  return (
    <div data-testid="pending-tax" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14, padding: '12px 14px', borderRadius: 12, background: 'var(--c-navy-tint)', fontSize: 13, lineHeight: 1.5 }}>
      {waiting.map((s) => {
        const after = now + settlementEffect(s)
        return (
          <div key={s.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
            <p style={{ margin: 0, fontWeight: 600 }}>
              {s.kind === 'deduction'
                ? (isVI ? `Bạn có khoản quyết toán thuế ${fmt(s.amount)} bị trừ trong kỳ lương này.` : `A tax settlement of ${fmt(s.amount)} is taken from this month's pay.`)
                : (isVI ? `Bạn có khoản quyết toán thuế ${fmt(s.amount)} được hoàn trong kỳ lương này.` : `A tax refund of ${fmt(s.amount)} comes with this month's pay.`)}
            </p>
            <button type="button" className="cn-btn" disabled={busy} style={choice} onClick={() => answer(s.id, 'included')}>
              <span>{isVI ? 'Thu nhập vừa nhập đã bao gồm khoản thuế' : 'The income entered already includes it'}</span>
              <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--c-muted)' }}>{isVI ? `Giữ nguyên ${fmt(now)}` : `Stays ${fmt(now)}`}</span>
            </button>
            <button type="button" className="cn-btn" disabled={busy || after < 0} style={choice} onClick={() => answer(s.id, 'adjusted')}>
              <span>{isVI ? 'Thu nhập vừa nhập chưa bao gồm khoản thuế' : 'The income entered does not include it'}</span>
              <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--c-muted)' }}>
                {after < 0 ? (isVI ? 'Khoản thuế bị trừ đang lớn hơn thu nhập này.' : 'The tax taken is more than this income.')
                  : isVI ? `${s.kind === 'deduction' ? 'Trừ' : 'Cộng'} ${fmt(s.amount)}, còn ${fmt(after)}` : `${s.kind === 'deduction' ? 'Take off' : 'Add'} ${fmt(s.amount)}, leaving ${fmt(after)}`}
              </span>
            </button>
          </div>
        )
      })}
    </div>
  )
}

/** In the income form: what the figure being typed holds, and what the month will have. */
export function IncomeTaxAnswers({ plan, salary, answers, onChange, onSalary, isVI }: {
  plan: MonthlyPlan | null
  salary: number
  answers: TaxAnswers
  onChange: (a: TaxAnswers) => void
  /** The figure being typed, as digits: an answer changed is a figure for something else. */
  onSalary: (digits: string) => void
  isVI: boolean
}) {
  const name = useId()
  const settlements = settlementsOf(plan)
  if (settlements.length === 0) return null
  const { available } = monthIncome(salary, withAnswers(settlements, answers))
  const wanted = incomeFor(plan!, answers)
  // Only a figure filled in from here follows the answers. One the user typed is theirs.
  const typed = salary > 0 && salary !== wanted.hint
  function choose(s: TaxSettlement, v: TaxAnswers[string]) {
    const next = { ...answers, [s.id]: v }
    onChange(next)
    // A settlement that waited says nothing about the figure: it stays as it is.
    if (!typed && s.incomeStatus !== 'pending') onSalary(String(incomeFor(plan!, next).salary ?? ''))
  }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10 }}>
      {settlements.map((s) => {
        const what = isVI ? `khoản ${s.kind === 'deduction' ? 'bị trừ' : 'được hoàn'} ${fmt(s.amount)}` : `the ${s.kind === 'deduction' ? 'deduction' : 'refund'} of ${fmt(s.amount)}`
        return (
          <fieldset key={s.id} style={{ margin: 0, padding: 0, border: 'none', minWidth: 0, display: 'grid', gap: 6 }}>
            <legend style={{ padding: 0, marginBottom: 6, fontSize: 13, color: 'var(--c-muted)' }}>{settlementName(s, isVI)}</legend>
            {(['included', 'adjusted'] as const).map((v) => (
              <label key={v} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, padding: '8px 12px', fontSize: 13, lineHeight: 1.4, cursor: 'pointer', borderRadius: 10, border: `1px solid ${answers[s.id] === v ? 'var(--c-navy)' : 'var(--c-field-line)'}`, background: answers[s.id] === v ? 'var(--c-navy-tint)' : 'var(--c-field)' }}>
                <input type="radio" name={`${name}-${s.id}`} checked={answers[s.id] === v} onChange={() => choose(s, v)} style={{ margin: 0, flexShrink: 0 }} />
                {v === 'included' ? (isVI ? `Đã bao gồm ${what}` : `Already includes ${what}`) : (isVI ? `Chưa bao gồm ${what}` : `Does not include ${what}`)}
              </label>
            ))}
          </fieldset>
        )
      })}
      {wanted.salary === null && !salary && (
        <div data-testid="income-base-ask" style={{ display: 'grid', gap: 8, padding: '10px 12px', borderRadius: 10, background: 'var(--c-navy-tint)', fontSize: 13, lineHeight: 1.5 }}>
          <span>{isVI ? `Thu nhập hiện tại ${fmt(plan!.salary_vnd)} đã gồm khoản quyết toán này. Hãy nhập thu nhập trước quyết toán, để khoản này không bị tính hai lần.` : `The income of ${fmt(plan!.salary_vnd)} already holds this settlement. Enter the income from before it, so it is not counted twice.`}</span>
          <button type="button" className="cn-btn" onClick={() => onSalary(String(wanted.hint))} style={{ minHeight: 44, justifySelf: 'start' }}>{isVI ? `Dùng ${fmt(wanted.hint)}` : `Use ${fmt(wanted.hint)}`}</button>
        </div>
      )}
      <div data-testid="income-after" style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--c-card-2)' }}>
        <FigureRow strong label={isVI ? 'Thu nhập khả dụng' : 'Income available'} value={!salary ? '—' : available < 0 ? signedVnd(available) : fmt(available)} />
      </div>
    </div>
  )
}
