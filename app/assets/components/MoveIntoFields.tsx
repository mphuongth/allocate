'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Building2, Coins, TrendingUp } from 'lucide-react'
import DateInput from '@/components/ui/DateInput'
import { fmt, fmtNav } from '@/lib/formatters'
import AssetPicker from './AssetPicker'
import { useFormField } from './formFieldError'
import { fundTitle } from './holdings'
import type { DestState, DestView } from './saleModel'
import { GoldAmountFields, GoldKindFields, Hint, NumberField, Pair, Segmented, inputStyle, labelStyle } from './tradeUi'
import { fundUnitRule, unitsInputText } from '@/lib/fundUnits'

interface Lists {
  funds: { id: string; name: string; code: string | null; nav: number; fund_type?: string }[]
  goals: { goal_id: string; goal_name: string }[]
  banks: { code: string; name: string }[]
}

/** The purchase the money of a sale pays for, short: only what it cannot be saved without. */
export default function MoveIntoFields({ value: d, view, received, onChange, sourceFundId }: {
  value: DestState
  view: DestView
  received: number
  onChange: (p: Partial<DestState>) => void
  sourceFundId?: string
}) {
  const rule = fundUnitRule(d.fund)
  const t = useTranslations('addTx')
  const tc = useTranslations('common')
  const typeField = useFormField('destType')
  const bankField = useFormField('bank')
  const maturityField = useFormField('maturity')
  const [lists, setLists] = useState<Lists | null>(null)
  // It opens at the foot of the form, where the footer would hide that it did.
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.scrollIntoView?.({ block: 'nearest' }) }, [])

  useEffect(() => {
    let live = true
    const get = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    Promise.all([get('/api/funds'), get('/api/v1/savings-goals'), get('/api/v1/banks')]).then(([f, g, b]) => {
      if (!live) return
      const goals: Lists['goals'] = g?.goals ?? []
      setLists({ funds: f?.funds ?? [], goals, banks: Array.isArray(b) ? b : [] })
      // The goal it came from may be finished, and a finished goal takes no money.
      if (d.goalId && !goals.some((x) => x.goal_id === d.goalId)) onChange({ goalId: '' })
    })
    return () => { live = false }
  // Once, when the money is said to go somewhere.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Money cannot go back into the very fund it came out of as one move.
  const funds = (lists?.funds ?? []).filter((f) => f.id !== sourceFundId)
  const goals = lists?.goals ?? []
  const amount = (
    <NumberField field="amount" label={t('destAmount')} value={d.amount !== '' ? d.amount : received > 0 ? String(received) : ''} onChange={(v) => onChange({ amount: v })} origin={d.amount === '' ? 'calculated' : 'entered'} testId="dest-amount-input" />
  )
  return (
    <div ref={box} data-testid="move-into" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14, padding: 12, border: '1px solid var(--c-line)', borderRadius: 12 }}>
      <div id={typeField.id} tabIndex={-1} style={{ outline: 'none' }}>
        <Segmented
          label={t('destAsset')} value={d.type}
          options={[
            { v: 'fund', label: t('destTypeFund'), Icon: TrendingUp, color: 'var(--c-accent-fund)', bg: 'color-mix(in srgb, var(--c-accent-fund) 9%, var(--c-card))' },
            { v: 'bank', label: t('destTypeBank'), Icon: Building2, color: 'var(--c-accent-bank)', bg: 'color-mix(in srgb, var(--c-accent-bank) 9%, var(--c-card))' },
            { v: 'gold', label: t('destTypeGold'), Icon: Coins, color: 'var(--c-fund-gold)', bg: 'var(--c-fund-gold-bg)' },
          ]}
          onChange={(type) => onChange({ type, amount: '' })}
        />
        {typeField.error}
      </div>

      {d.type === 'fund' && (
        <>
          <AssetPicker
            field="fund" label={t('destFund')} testId="dest-fund" value={d.fundId}
            onChange={(id) => {
              const picked = funds.find((f) => f.id === id)
              onChange({ fundId: id, nav: '', units: '', fund: { code: picked?.code, type: picked?.fund_type } })
            }}
            options={funds.map((f) => ({ key: f.id, name: fundTitle(f.code, f.name), goal: null, held: t('pickNavLine', { nav: fmtNav(f.nav) }) }))}
            state={lists ? undefined : <p role="status" style={{ margin: 0, fontSize: 13, color: 'var(--c-muted)' }}>{tc('loading')}</p>}
          />
          {amount}
          <Pair>
            <NumberField field="nav" label={t(rule.decimals === 0 ? 'buyPrice' : 'buyNav')} decimal value={d.nav} onChange={(v) => onChange({ nav: v })} testId="dest-nav-input" />
            <NumberField field="units" label={t('unitsReceived')} decimal value={d.units !== '' ? d.units : view.units ? unitsInputText(view.units, rule) : ''} onChange={(v) => onChange({ units: v })} origin={d.units !== '' ? 'entered' : view.units ? 'calculated' : undefined} placeholder="0,00" testId="dest-units-input" />
          </Pair>
          <Hint>{t('destNavHint')}</Hint>
        </>
      )}

      {d.type === 'gold' && (
        <>
          <GoldKindFields provider={d.goldProvider} setProvider={(v) => onChange({ goldProvider: v })} kind={d.goldKind} setKind={(v) => onChange({ goldKind: v })} />
          <GoldAmountFields value={d} onChange={onChange} testPrefix="dest-gold" />
        </>
      )}

      {d.type === 'bank' && (
        <>
          <div>
            <label htmlFor={bankField.id} style={labelStyle}>{t('bank')}</label>
            <select {...bankField.input} data-testid="dest-bank-select" value={d.bankCode} onChange={(e) => onChange({ bankCode: e.target.value, bankName: lists?.banks.find((b) => b.code === e.target.value)?.name ?? '' })} style={inputStyle}>
              <option value="">{t('bankNone')}</option>
              {(lists?.banks ?? []).map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
            </select>
            {bankField.error}
          </div>
          {amount}
          <Pair>
            <NumberField field="rate" label={t('rate')} decimal="rate" value={d.rate} onChange={(v) => onChange({ rate: v })} placeholder="5,5" testId="dest-rate-input" />
            <div>
              <label htmlFor={maturityField.id} style={labelStyle}>{t('maturity')}</label>
              <DateInput {...maturityField.input} type="date" value={d.maturity} onChange={(e) => onChange({ maturity: e.target.value })} style={inputStyle} />
              {maturityField.error}
            </div>
          </Pair>
        </>
      )}

      {d.type !== '' && (
        <div>
          <label style={labelStyle}>{t('destGoal')}</label>
          <select aria-label={t('destGoal')} data-testid="dest-goal-select" value={goals.some((g) => g.goal_id === d.goalId) ? d.goalId : ''} onChange={(e) => onChange({ goalId: e.target.value })} style={inputStyle}>
            <option value="">{t('noGoal')}</option>
            {goals.map((g) => <option key={g.goal_id} value={g.goal_id}>{g.goal_name}</option>)}
          </select>
        </div>
      )}
      {!view.problem && view.left > 0 && <Hint testId="dest-left">{t('destLeft', { amount: fmt(view.left) })}</Hint>}
    </div>
  )
}
