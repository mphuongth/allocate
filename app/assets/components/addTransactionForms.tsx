'use client'

// The per-asset BUY form field sections for AddTransactionSheet (#467). Split out
// so each asset's inputs live in a focused component; the sheet keeps the
// orchestration (state, effects, dir/assetType gating, submit) and passes the
// relevant state down. Business math stays in addTransactionModel.ts.
import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import DecimalInput from '@/components/ui/DecimalInput'
import { TermHints } from '@/components/ui/TermHint'
import { fmt, fmtNav, fmtRate } from '@/lib/formatters'
import { fmtFundUnits, unitsInputText, type UnitRule } from '@/lib/fundUnits'
import { formatIntVN, parseIntVN } from '@/lib/numberFormat'
import { unitsMismatch, type FundPurchase } from '@/lib/trade'
import { useFormField } from './formFieldError'
import type { Fund, Bank } from './AddTransactionSheet'
import { depositTerm, displayIsoDate, type AssetType, type TopUpBook } from './addTransactionModel'
import { NavField } from './SaleForm'
import { Hint, LinkButton, NumberField, Pair, Segmented, type Summary } from './tradeUi'
import DateInput from '@/components/ui/DateInput'

/** The fund picker's key for "a fund I have not added yet". */
export const NEW_FUND_ID = 'new'

/** What was paid and what it bought. A figure typed stays as typed; one left empty is worked out. */
export function BuyFundFields({
  fund, amount, setAmount, units, setUnits, nav, navConfirmed, setNav, fee, setFee, feeIncluded, setFeeIncluded, purchase, rule,
}: {
  /** The fund chosen, for its current price. */
  fund: Pick<Fund, 'nav' | 'nav_updated_at'> | undefined
  amount: string
  setAmount: (v: string) => void
  units: string
  setUnits: (v: string) => void
  nav: string
  navConfirmed: boolean
  setNav: (nav: string, confirmed: boolean) => void
  fee: string
  setFee: (v: string) => void
  feeIncluded: boolean
  setFeeIncluded: (v: boolean) => void
  purchase: FundPurchase
  rule: UnitRule
}) {
  const t = useTranslations('addTx')
  const whole = rule.decimals === 0
  const navNum = Number(nav) || fund?.nav || 0
  const numFee = Number(fee) || 0
  const differs = amount && units
    ? unitsMismatch({ money: Number(amount) - (feeIncluded ? numFee : 0), nav: navNum, units: Number(units), rule })
    : null
  return (
    <>
      <NumberField
        field="amount" label={t('purchaseAmount')} testId="buy-amount-input" placeholder="5.000.000"
        value={amount !== '' ? amount : purchase.amountIsCalculated ? String(purchase.amount) : ''} onChange={setAmount}
        origin={amount !== '' ? 'entered' : purchase.amountIsCalculated ? 'calculated' : undefined}
      />
      <NavField label={t(whole ? 'buyPrice' : 'buyNav')} value={nav} current={fund?.nav} updatedAt={fund?.nav_updated_at} confirmed={navConfirmed} onChange={setNav} testId="buy-fund-nav-input" />
      <Pair>
        <NumberField
          field="units" label={t('unitsReceived')} decimal testId="buy-units-input" placeholder="0,00"
          value={units !== '' ? units : purchase.units ? unitsInputText(purchase.units, rule) : ''} onChange={setUnits}
          origin={units !== '' ? 'entered' : purchase.units ? 'calculated' : undefined}
          hint={units !== '' && amount !== '' ? <LinkButton testId="buy-units-auto" onClick={() => setUnits('')}>{t('recalculate')}</LinkButton> : undefined}
        />
        <NumberField field="fee" label={t('purchaseFee')} value={fee} onChange={setFee} testId="buy-fee-input" />
      </Pair>
      {differs != null && !whole && <Hint testId="buy-units-differ">{t('unitsDiffer', { units: fmtFundUnits(differs, rule) })}</Hint>}
      {whole && <Hint>{t('unitsWhole')}</Hint>}
      {!whole && fund && units === '' && !!purchase.units && <Hint testId="buy-units-rule">{t(`unitsRule_${rule.source as 'fund' | 'manager' | 'regulation'}`, { count: rule.decimals })}</Hint>}
      {numFee > 0 && (
        <Segmented
          label={t('feePlacement')} value={feeIncluded ? 'in' : 'extra'} onChange={(v) => setFeeIncluded(v === 'in')}
          options={[{ v: 'extra', label: t('feeExtra') }, { v: 'in', label: t('feeInside') }]}
        />
      )}
      <TermHints terms={['nav', 'ccq']} />
    </>
  )
}

// "Deposit into": which of the goal's books this money goes to, or a new one —
// asked before anything about the kind of deposit, because that is the question
// the user arrives with (#782). A book the bank will not take money into today is
// listed, disabled, with the reason and its way out (a successor book), rather
// than left to vanish. A failed load says so and offers nothing to pick: falling
// back to "new book" would quietly open a duplicate of a book that exists.
export function DepositTargetPicker({
  books, choice, setChoice, loading, error, onRetry, onSuccessor, labelStyle,
}: {
  books: TopUpBook[]
  choice: string
  setChoice: (v: string) => void
  loading: boolean
  error: boolean
  onRetry: () => void
  onSuccessor: (book: TopUpBook) => void
  labelStyle: React.CSSProperties
}) {
  const t = useTranslations('addTx')
  const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 14, color: 'var(--c-ink)' }
  return (
    <div role="radiogroup" aria-labelledby="deposit-target-label">
      <div id="deposit-target-label" style={labelStyle}>{t('depositInto')}</div>
      {loading ? (
        <div data-testid="books-loading" style={{ fontSize: 13, color: 'var(--c-muted)', minHeight: 44, display: 'flex', alignItems: 'center' }}>{t('loadingBooks')}</div>
      ) : error ? (
        <div data-testid="books-load-error" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 44, fontSize: 13, color: 'var(--c-neg)' }}>
          {t('booksLoadError')}
          <button type="button" data-testid="books-load-retry" onClick={onRetry}
            style={{ minHeight: 44, padding: '0 12px', border: '1px solid var(--c-line)', borderRadius: 8, background: 'var(--c-card)', color: 'var(--c-navy)', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
            {t('retry')}
          </button>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 2 }}>
          {books.map((b) => {
            const open = b.status === 'open'
            return (
              <div key={b.id}>
                <label style={{ ...row, opacity: open ? 1 : 0.55, cursor: open ? 'pointer' : 'not-allowed' }}>
                  <input type="radio" name="deposit-target" value={b.id} checked={choice === b.id} disabled={!open} onChange={() => setChoice(b.id)} />
                  <span>{(b.name || t('topUpBookUnnamed')) + (b.expiryDate ? ` · ${t('bookMaturity', { date: displayIsoDate(b.expiryDate) })}` : '')}</span>
                </label>
                {!open && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingLeft: 26, fontSize: 12, color: 'var(--c-muted)' }}>
                    <span data-testid={`book-reason-${b.id}`}>
                      {b.status === 'locked' ? t('bookLocked', { days: b.daysRemaining ?? 0 }) : t('bookMatured')}
                    </span>
                    <button type="button" data-testid={`book-successor-${b.id}`} onClick={() => onSuccessor(b)}
                      style={{ minHeight: 44, padding: '0 4px', border: 'none', background: 'none', color: 'var(--c-navy)', fontWeight: 600, fontSize: 12, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'underline' }}>
                      {t('openSuccessor')}
                    </button>
                  </div>
                )}
              </div>
            )
          })}
          <label style={{ ...row, cursor: 'pointer' }}>
            <input type="radio" name="deposit-target" value="new" checked={choice === 'new'} onChange={() => setChoice('new')} />
            <span>{t('newBook')}</span>
          </label>
        </div>
      )}
    </div>
  )
}

export function BuyBankFields({
  banks, bankCode, setBankCode, depositType, setDepositType,
  bankAmount, setBankAmount, rate, setRate, maturity, setMaturity, topUpLockDays, setTopUpLockDays, date,
  funds = [], targetFundId = '', setTargetFundId,
  joining = false, bookRate = null, lockType = false, inputStyle, labelStyle,
}: {
  banks: Bank[]
  bankCode: string
  setBankCode: (v: string) => void
  depositType: 'term' | 'flex' | 'accumulating'
  setDepositType: (v: 'term' | 'flex' | 'accumulating') => void
  bankAmount: string
  setBankAmount: (v: string) => void
  rate: string
  setRate: (v: string) => void
  maturity: string
  setMaturity: (v: string) => void
  topUpLockDays: string
  setTopUpLockDays: (v: string) => void
  date: string
  /** Term deposit only: the fund its money moves to when it is not renewed. */
  funds?: Fund[]
  targetFundId?: string
  setTargetFundId?: (v: string) => void
  /** Paying into an existing book: its bank, type, maturity and lock window are
   *  the book's, so only the amount and the tranche's rate are asked. */
  joining?: boolean
  /** The rate of the book paid into: used as it is until the user says this deposit has another. */
  bookRate?: number | null
  /** Editing a book: the savings type and its lock window are fixed — the PUT
   *  has no way to group or ungroup a deposit, so offering the switch would
   *  promise a change that silently never happens. */
  lockType?: boolean
  inputStyle: React.CSSProperties
  labelStyle: React.CSSProperties
}) {
  const t = useTranslations('addTx')
  const isVI = useLocale() === 'vi'
  const [ownRate, setOwnRate] = useState(false)
  const usesBookRate = joining && bookRate != null && !ownRate && Number(rate) === bookRate
  const bankField = useFormField('bank')
  const amountField = useFormField('amount')
  const rateField = useFormField('rate')
  const maturityField = useFormField('maturity')
  const term = depositTerm(date, maturity)
  return (
    <>
      {/* Structured bank (FK) — the deposit points at a real bank, and the
          chosen bank's name is the deposit's name (no separate name field).
          A general "note" further down covers any extra memo. */}
      {!joining && (
      <div>
        <label htmlFor={bankField.id} style={labelStyle}>{t('bank')}</label>
        <select
          {...bankField.input}
          data-testid="bank-select"
          value={bankCode}
          onChange={(e) => setBankCode(e.target.value)}
          style={inputStyle}
        >
          <option value="">{t('bankNone')}</option>
          {banks.map((b) => (
            <option key={b.code} value={b.code}>{b.name}</option>
          ))}
        </select>
        {bankField.error}
      </div>
      )}
      {!joining && (
      <div>
        <label style={labelStyle}>{t('depositType')}</label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
          {(['term', 'accumulating', 'flex'] as const).map(opt => {
            const active = depositType === opt
            return (
              <button
                key={opt}
                type="button"
                data-testid={`deposit-type-${opt}`}
                aria-pressed={active}
                disabled={lockType && !active}
                onClick={() => setDepositType(opt)}
                style={{
                  padding: '9px 6px', borderRadius: 10,
                  background: active ? 'var(--c-navy-tint)' : 'var(--c-card-2)',
                  color: active ? 'var(--c-navy)' : 'var(--c-muted)',
                  border: `1px solid ${active ? 'var(--c-navy)' : 'var(--c-line)'}`,
                  opacity: lockType && !active ? 0.5 : 1,
                  cursor: lockType && !active ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
                  fontSize: 12, fontWeight: 500, transition: 'all 120ms',
                }}
              >
                {opt === 'term' ? t('termDeposit') : opt === 'accumulating' ? t('accumulatingDeposit') : t('flexDeposit')}
              </button>
            )
          })}
        </div>
      </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: usesBookRate ? '1fr' : '1.2fr 1fr', gap: 10 }}>
        <div>
          <label htmlFor={amountField.id} style={labelStyle}>{t('principal')}</label>
          <input
            {...amountField.input}
            type="text"
            inputMode="numeric"
            value={formatIntVN(bankAmount)}
            onChange={(e) => setBankAmount(parseIntVN(e.target.value))}
            placeholder="10.000.000"
            style={inputStyle}
          />
          {amountField.error}
        </div>
        {usesBookRate ? (
          <div data-testid="book-rate" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, fontSize: 13, color: 'var(--c-muted)' }}>
            {t('bookRateUsed', { rate: fmtRate(bookRate, isVI) })}
            <LinkButton onClick={() => setOwnRate(true)}>{t('changeRate')}</LinkButton>
          </div>
        ) : <div>
          <label htmlFor={rateField.id} style={labelStyle}>{t('rate')}</label>
          <DecimalInput
            {...rateField.input}
            rate
            value={rate}
            onChange={setRate}
            placeholder="5,5"
            style={inputStyle}
          />
          {rateField.error}
        </div>}
      </div>
      {depositType === 'flex' && !joining && (
        <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: -10 }}>{t('flexRateHint')}</div>
      )}
      {depositType !== 'flex' && !joining && (
        <div>
          <label htmlFor={maturityField.id} style={labelStyle}>{t('maturity')}</label>
          <DateInput
            {...maturityField.input}
            type="date"
            value={maturity}
            onChange={(e) => setMaturity(e.target.value)}
            style={inputStyle}
          />
          {maturityField.error}
          {term && <div data-testid="actual-term" style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 4 }}>{t('actualTerm', { term: t(term.unit === 'months' ? 'termMonths' : 'termDays', { n: term.n }) })}</div>}
        </div>
      )}
      {depositType === 'term' && !joining && setTargetFundId && (
        <div>
          <label htmlFor="target-fund" style={labelStyle}>{t('targetFund')}</label>
          <select
            id="target-fund"
            data-testid="target-fund-select"
            value={targetFundId}
            onChange={(e) => setTargetFundId(e.target.value)}
            style={inputStyle}
          >
            <option value="">{t('targetFundNone')}</option>
            {funds.map((f) => (
              <option key={f.id} value={f.id}>{f.code ? `${f.code} — ${f.name}` : f.name}</option>
            ))}
          </select>
          <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 4 }}>{t('targetFundHint')}</div>
        </div>
      )}
      {depositType === 'accumulating' && !joining && (
        <div>
          <label style={labelStyle}>{t('topUpLockDays')}</label>
          <input aria-label={t('topUpLockDays')} type="number" min="0" step="1" value={topUpLockDays} onChange={(e) => setTopUpLockDays(e.target.value)} disabled={lockType} placeholder="30" style={{ ...inputStyle, ...(lockType ? { opacity: 0.6 } : null) }} />
          <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 4 }}>{t('topUpLockHint')}</div>
        </div>
      )}
      {depositType !== 'flex' && !joining && Number(bankAmount) > 0 && Number(rate) > 0 && maturity && (() => {
        // Interest the user actually receives by maturity, prorated over
        // the term (deposit date → maturity) — not the full-year figure.
        const termDays = (Date.parse(maturity) - Date.parse(date)) / 86_400_000
        if (!(termDays > 0)) return null
        const interest = Math.round((Number(bankAmount) * Number(rate) / 100) * termDays / 365)
        return (
          <div style={{
            background: 'var(--c-pos-tint)', borderRadius: 10, padding: '9px 14px',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          }}>
            <span style={{ fontSize: 12, color: 'var(--c-pos)', fontWeight: 500 }}>{t('estInterestReceivable')}</span>
            <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--c-pos)', fontVariantNumeric: 'tabular-nums' }}>
              +{fmt(interest)}
            </span>
          </div>
        )
      })()}
    </>
  )
}

/** What a purchase or deposit comes to, for the footer; null while there is nothing to add up. */
export function buySummary(d: {
  assetType: AssetType
  purchase: FundPurchase
  fee: number
  nav: number
  navConfirmed: boolean
  unitsTyped: boolean
  unitRule: UnitRule
  goldUnit: 'chi' | 'luong'
  goldQty: string
  goldPrice: string
  bankAmount: number
  rate: string
  maturity: string
}, t: (key: string, values?: Record<string, string>) => string, isVI: boolean): Summary | null {
  if (d.assetType === 'fund') {
    const { total, units, amount } = d.purchase
    if (!total) return null
    const navRow = { label: `${t('sumNav')} (${t(d.navConfirmed ? 'navStateMatched' : 'navStateReference')})`, value: fmtNav(d.nav) }
    const unitText = units ? `${fmtFundUnits(units, d.unitRule)} ${isVI ? 'CCQ' : 'units'}` : '—'
    // Worked out from the money, or the figure the user read off the confirmation.
    const unitState = t(d.unitsTyped ? 'unitStateEntered' : d.navConfirmed ? 'unitStateMatched' : 'unitStateEstimate')
    return {
      label: t('totalPaid'), value: fmt(total),
      facts: [{ text: `${unitText}${units && !d.navConfirmed && !d.unitsTyped ? ` (${t('sumEstimate')})` : ''}` }, { text: `NAV ${fmtNav(d.nav)}` }],
      rows: [
        { label: t('sumAmount'), value: fmt(amount! - (total === amount ? d.fee : 0)) }, { label: t('sumFee'), value: fmt(d.fee) },
        { label: t('totalPaid'), value: fmt(total) }, navRow, { label: `${t('sumUnits')} (${unitState})`, value: unitText },
      ],
    }
  }
  if (d.assetType === 'gold') {
    const total = Math.round((Number(d.goldQty) || 0) * (Number(d.goldPrice) || 0))
    if (!total) return null
    const per = t(d.goldUnit === 'chi' ? 'unitChi' : 'unitLuong').toLowerCase()
    const qty = { label: t('sumQty'), value: `${Number(d.goldQty).toLocaleString(isVI ? 'vi-VN' : 'en-US', { maximumFractionDigits: 6 })} ${per}` }
    const price = { label: t('sumPrice'), value: `${fmt(Number(d.goldPrice))} / ${per}` }
    return { label: t('totalPaid'), value: fmt(total), facts: [{ text: `${qty.value} × ${fmt(Number(d.goldPrice))}` }], rows: [qty, price, { label: t('totalPaid'), value: fmt(total) }] }
  }
  if (!d.bankAmount) return null
  const terms = [
    ...(d.rate ? [{ label: t('rate'), value: fmtRate(Number(d.rate), isVI) }] : []),
    ...(d.maturity ? [{ label: t('maturity'), value: displayIsoDate(d.maturity) }] : []),
  ]
  return { label: t('totalDeposit'), value: fmt(d.bankAmount), facts: terms.map((r) => ({ text: `${r.label} ${r.value}` })), rows: [{ label: t('totalDeposit'), value: fmt(d.bankAmount) }, ...terms] }
}
