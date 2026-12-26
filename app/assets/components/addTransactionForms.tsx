'use client'

// The per-asset BUY form field sections for AddTransactionSheet (#467). Split out
// so each asset's inputs live in a focused component; the sheet keeps the
// orchestration (state, effects, dir/assetType gating, submit) and passes the
// relevant state down. Business math stays in addTransactionModel.ts.
import { useRef } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { X, Wallet, TrendingUp, Building2, Coins, ArrowDownToLine, Shield } from 'lucide-react'
import DecimalInput from '@/components/ui/DecimalInput'
import { TermHints } from '@/components/ui/TermHint'
import { fmt, fmtRate } from '@/lib/formatters'
import { formatIntVN, parseIntVN, formatDecimalVN } from '@/lib/numberFormat'
import { fundReceivedPrefill } from '@/lib/fundWithdrawal'
import { TYPE_META } from '@/features/funds/fundListModel'
import type { FundType } from '@/features/funds/contracts'
import LoadError from './LoadError'
import { useFormField } from './formFieldError'
import type { Fund, Bank, Holding } from './AddTransactionSheet'
import type { SellPreview, AssetType, TopUpBook } from './addTransactionModel'
import { bankReceivedPrefill, convertGold, displayIsoDate, type GoldEntry } from './addTransactionModel'
import DateInput from '@/components/ui/DateInput'

/** The fund select's value for "a fund I have not added yet". */
export const NEW_FUND_ID = 'new'

const GOLD_PROVIDERS = ['PNJ', 'DOJI', 'SJC', 'Bảo Tín']

export function BuyFundFields({
  funds, selectedFund, fundId, setFundId, amount, setAmount, units, setUnits,
  setNav, displayNav, navIsCurrent, autoUnits, navNum, compact = false, inputStyle, labelStyle, newFundFields,
}: {
  funds: Fund[]
  selectedFund: Fund | undefined
  fundId: string
  setFundId: (v: string) => void
  amount: string
  setAmount: (v: string) => void
  units: string
  setUnits: (v: string) => void
  setNav: (v: string) => void
  displayNav: string
  navIsCurrent: boolean
  autoUnits: string
  navNum: number
  /** Phone width: the amount gets a row of its own (#908). */
  compact?: boolean
  inputStyle: React.CSSProperties
  labelStyle: React.CSSProperties
  /** Given when a fund may be added here; shown while the choice is NEW_FUND_ID (#843). */
  newFundFields?: React.ReactNode
}) {
  const t = useTranslations('addTx')
  const adding = newFundFields != null && fundId === NEW_FUND_ID
  const navField = useFormField('nav')
  const fundField = useFormField('fund')
  const amountField = useFormField('amount')
  const isVI = useLocale() === 'vi'
  return (
    <>
      {/* With no fund to choose from, the new fund is the only question. */}
      {!(adding && funds.length === 0) && <div>
        <label htmlFor={fundField.id} style={labelStyle}>{t('fund')}</label>
        <select
          {...fundField.input}
          value={selectedFund || adding ? fundId : ''}
          onChange={(e) => {
            setFundId(e.target.value)
            // Another fund has another price. Naming the fund of a transaction that
            // lost its own keeps the units and price it was recorded with (#820).
            if (selectedFund || adding) { setUnits(''); setNav('') }
          }}
          style={{ ...inputStyle }}
        >
          {/* Without this the browser shows the first fund as if it were chosen. */}
          {funds.length > 0 && !selectedFund && !adding && <option value="">{t('fundNone')}</option>}
          {funds.map(f => (
            <option key={f.id} value={f.id}>
              {f.code ? `${f.code} — ` : ''}{f.name}
            </option>
          ))}
          {funds.length === 0 && <option value="">{t('noFunds')}</option>}
          {newFundFields != null && <option value={NEW_FUND_ID}>{t('fundAdd')}</option>}
        </select>
        {fundField.error}
        {selectedFund && !adding && (
          <div style={{ display: 'flex', gap: 12, margin: '5px 0 0', fontSize: 11, color: 'var(--c-muted)' }}>
            <span>NAV <strong style={{ color: 'var(--c-ink)', fontVariantNumeric: 'tabular-nums' }}>{selectedFund.nav.toLocaleString('vi-VN')}{'\u00a0₫'}</strong></span>
            {selectedFund.fund_type && <span style={{ textTransform: 'capitalize', color: 'var(--c-muted-2, var(--c-muted))' }}>{isVI ? (TYPE_META[selectedFund.fund_type as FundType]?.labelVi ?? selectedFund.fund_type) : selectedFund.fund_type}</span>}
          </div>
        )}
      </div>}
      {adding && newFundFields}
      <div style={{ display: 'grid', gridTemplateColumns: compact ? 'minmax(0, 1fr) minmax(0, 1fr)' : '1.3fr 1fr 1fr', gap: 10 }}>
        <div style={compact ? { gridColumn: '1 / -1' } : undefined}>
          <label htmlFor={amountField.id} style={labelStyle}>{t('amount')}</label>
          <input
            {...amountField.input}
            type="text"
            inputMode="numeric"
            value={formatIntVN(amount)}
            onChange={(e) => { setAmount(parseIntVN(e.target.value)); setUnits('') }}
            placeholder="5.000.000"
            style={inputStyle}
          />
          {amountField.error}
        </div>
        <div>
          <label htmlFor={navField.id} style={labelStyle}>{t('nav')}</label>
          <DecimalInput
            {...navField.input}
            data-testid="buy-fund-nav-input"
            value={displayNav}
            onChange={(v) => { setNav(v); setUnits('') }}
            placeholder={selectedFund ? formatDecimalVN(String(selectedFund.nav)) : '0'}
            style={inputStyle}
          />
          {navIsCurrent && <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 4 }}>{t('navCurrent')}</div>}
          {navField.error}
        </div>
        <div>
          <label style={labelStyle}>{t('units')}</label>
          <DecimalInput aria-label={t('units')}
            value={units || autoUnits || ''}
            onChange={(v) => { setUnits(v); setAmount(navNum > 0 && v ? String(Math.round(Number(v) * navNum)) : amount) }}
            placeholder={t('unitsAuto')}
            style={inputStyle}
          />
        </div>
      </div>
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
  joining = false, lockType = false, inputStyle, labelStyle,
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
  /** Editing a book: the savings type and its lock window are fixed — the PUT
   *  has no way to group or ungroup a deposit, so offering the switch would
   *  promise a change that silently never happens. */
  lockType?: boolean
  inputStyle: React.CSSProperties
  labelStyle: React.CSSProperties
}) {
  const t = useTranslations('addTx')
  const bankField = useFormField('bank')
  const amountField = useFormField('amount')
  const rateField = useFormField('rate')
  const maturityField = useFormField('maturity')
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
      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 10 }}>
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
        <div>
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
        </div>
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

export function BuyGoldFields({
  goldProvider, setGoldProvider, goldUnit, setGoldUnit,
  goldQty, setGoldQty, goldPrice, setGoldPrice, inputStyle, labelStyle,
}: {
  goldProvider: string
  setGoldProvider: (v: string) => void
  goldUnit: 'chi' | 'luong'
  setGoldUnit: (v: 'chi' | 'luong') => void
  goldQty: string
  setGoldQty: (v: string) => void
  goldPrice: string
  setGoldPrice: (v: string) => void
  inputStyle: React.CSSProperties
  labelStyle: React.CSSProperties
}) {
  const t = useTranslations('addTx')
  const qtyField = useFormField('goldQty')
  const priceField = useFormField('goldPrice')
  const switched = useRef<{ from: GoldEntry; to: GoldEntry } | null>(null)
  return (
    <>
      <div>
        <label style={labelStyle}>{t('provider')}</label>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {GOLD_PROVIDERS.map(p => {
            const active = goldProvider === p
            return (
              <button
                key={p}
                type="button"
                onClick={() => setGoldProvider(p)}
                style={{
                  fontSize: 11, padding: '4px 9px', borderRadius: 999,
                  background: active ? 'rgba(180,83,9,0.08)' : 'var(--c-card-2)',
                  color: active ? '#b45309' : 'var(--c-muted)',
                  border: `1.5px solid ${active ? '#b45309' : 'transparent'}`,
                  cursor: 'pointer', fontFamily: 'inherit', fontWeight: 600,
                }}
              >
                {p}
              </button>
            )
          })}
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div>
          <label style={labelStyle}>{t('unit')}</label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            {(['chi', 'luong'] as const).map((u) => {
              const active = goldUnit === u
              return (
                <button
                  key={u}
                  type="button"
                  onClick={() => {
                    if (goldUnit === u) return
                    // Back to the unit the figures were typed in, untouched since:
                    // put those very figures back, so a price per lượng that does
                    // not divide by ten loses nothing on the way.
                    const now = { qty: goldQty, price: goldPrice }
                    const back = switched.current
                    const next = back && back.to.qty === now.qty && back.to.price === now.price ? back.from : convertGold(now, u)
                    switched.current = { from: now, to: next }
                    setGoldQty(next.qty)
                    setGoldPrice(next.price)
                    setGoldUnit(u)
                  }}
                  style={{
                    padding: '9px 4px', borderRadius: 8,
                    background: active ? 'rgba(180,83,9,0.10)' : 'var(--c-card-2)',
                    color: active ? '#b45309' : 'var(--c-muted)',
                    border: `1px solid ${active ? '#b45309' : 'var(--c-line)'}`,
                    cursor: 'pointer', fontFamily: 'inherit',
                    fontSize: 13, fontWeight: 600, transition: 'all 120ms',
                  }}
                >
                  {u === 'chi' ? t('unitChi') : t('unitLuong')}
                </button>
              )
            })}
          </div>
        </div>
        <div>
          <label htmlFor={qtyField.id} style={labelStyle}>{t('qty')}</label>
          <DecimalInput
            {...qtyField.input}
            value={goldQty}
            onChange={setGoldQty}
            placeholder="1"
            style={inputStyle}
          />
          {qtyField.error}
        </div>
      </div>
      <div>
        <label htmlFor={priceField.id} style={labelStyle}>{goldUnit === 'chi' ? t('pricePerChi') : t('pricePerLuong')}</label>
        <input
          {...priceField.input}
          type="text"
          inputMode="numeric"
          value={formatIntVN(goldPrice)}
          onChange={(e) => setGoldPrice(parseIntVN(e.target.value))}
          placeholder="9.200.000"
          style={inputStyle}
        />
        {priceField.error}
      </div>
      {goldQty && goldPrice && (
        <div style={{
          background: 'var(--c-card-2)', borderRadius: 10, padding: '9px 12px',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        }}>
          <span style={{ fontSize: 12, color: 'var(--c-muted)', fontWeight: 500 }}>{t('total')}</span>
          <span style={{ fontSize: 15, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
            {fmt(Number(goldQty) * Number(goldPrice.replace(/[^0-9]/g, '')))}
          </span>
        </div>
      )}
    </>
  )
}

// The sell / withdraw workflow for AddTransactionSheet (#467): a shared
// holding-picker + amount shell with per-asset inserts (fund units, bank received,
// gold qty/price) and summaries. Renders from the full SellPreview the sheet
// computes; the sheet keeps the submit + payload logic.
export function SellForm({
  sell, assetType, isVI,
  holdingsLoading, holdingsError, setHoldingsError, setHoldingsReload,
  sellHoldings, selectedHolding, setHoldingKey,
  sellAmount, setSellAmount, fundSellUnits, setFundSellUnits,
  received, setReceived, goldSellQty, setGoldSellQty, goldSellPrice, setGoldSellPrice,
  inputStyle, labelStyle,
}: {
  sell: SellPreview
  assetType: AssetType
  isVI: boolean
  holdingsLoading: boolean
  holdingsError: boolean
  setHoldingsError: (v: boolean) => void
  setHoldingsReload: (fn: (n: number) => number) => void
  sellHoldings: Holding[]
  selectedHolding: Holding | null
  setHoldingKey: (v: string) => void
  sellAmount: string
  setSellAmount: (v: string) => void
  fundSellUnits: string
  setFundSellUnits: (v: string) => void
  received: string
  setReceived: (v: string) => void
  goldSellQty: string
  setGoldSellQty: (v: string) => void
  goldSellPrice: string
  setGoldSellPrice: (v: string) => void
  inputStyle: React.CSSProperties
  labelStyle: React.CSSProperties
}) {
  const t = useTranslations('addTx')
  const tc = useTranslations('common')
  const holdingField = useFormField('holding')
  const amountField = useFormField('sellAmount')
  const receivedField = useFormField('received')
  const qtyField = useFormField('goldQty')
  const priceField = useFormField('goldPrice')
  // Over the max is said as it is typed, not only after a refused save.
  const over = (id: string) => ({ 'aria-invalid': true, 'aria-describedby': `${id}-error` })
  const {
    sellMax, numSell, sellOverMax, sellRemaining, sellNav, sellGainLoss, sellTax,
    numReceived, bankPctOfPrincipal, bankWithdrawPrincipal, bankGain,
    goldMaxUnits, numGoldSellQty, numGoldSellPrice, goldBuyUnit, goldProceeds, goldCost,
    goldProfit, goldRemUnits, isOverUnits,
  } = sell
  return (
            holdingsError ? (
              <div style={{ padding: '8px 16px', background: 'var(--c-card-2)', borderRadius: 12, border: '1px dashed var(--c-line)' }}>
                <LoadError isVI={isVI} onRetry={() => { setHoldingsError(false); setHoldingsReload((n) => n + 1) }} compact />
              </div>
            ) : holdingsLoading ? (
              <div role="status" style={{ padding: '24px 16px', textAlign: 'center', fontSize: 13, color: 'var(--c-muted)', background: 'var(--c-card-2)', borderRadius: 12, border: '1px dashed var(--c-line)' }}>
                {tc('loading')}
              </div>
            ) : sellHoldings.length === 0 ? (
              <div style={{ padding: '24px 16px', textAlign: 'center', background: 'var(--c-card-2)', borderRadius: 12, border: '1px dashed var(--c-line)' }}>
                <div style={{ width: 40, height: 40, borderRadius: 20, background: 'var(--c-card)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--c-muted)', marginBottom: 10 }}>
                  <Wallet size={18} />
                </div>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{t(assetType === 'bank' ? 'noHoldingsBank' : 'noHoldings')}</div>
                <div style={{ fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.5 }}>{t(assetType === 'bank' ? 'switchToDeposit' : 'switchToBuy')}</div>
              </div>
            ) : (
              <>
                <div>
                  <label htmlFor={holdingField.id} style={labelStyle}>{t('pickHolding')}</label>
                  <select
                    {...holdingField.input}
                    value={selectedHolding?.key ?? ''}
                    onChange={(e) => { setHoldingKey(e.target.value); setSellAmount(''); setFundSellUnits(''); setReceived('') }}
                    style={inputStyle}
                  >
                    {sellHoldings.map(h => (
                      <option key={h.key} value={h.key}>
                        {h.name} · {fmt(h.currentValue)} · {h.source}
                      </option>
                    ))}
                  </select>
                  {holdingField.error}
                </div>

                {selectedHolding && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', background: 'var(--c-card-2)', borderRadius: 12 }}>
                    <div style={{ width: 40, height: 40, borderRadius: 10, background: 'var(--c-card)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: assetType === 'fund' ? '#2563eb' : assetType === 'bank' ? '#047857' : '#b45309', border: '1px solid var(--c-line)', flexShrink: 0 }}>
                      {assetType === 'fund' ? <TrendingUp size={18} /> : assetType === 'bank' ? <Building2 size={18} /> : <Coins size={18} />}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selectedHolding.name}</div>
                      <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 2, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                        {/* Bank: what you can withdraw is the PRINCIPAL, so show
                            that as available and the value beside it — offering a
                            figure you can't enter is what made the old cap
                            misleading. */}
                        <span>{assetType === 'bank' ? t('principalAvailable') : t('available')}: <span style={{ fontWeight: 600, color: 'var(--c-ink)', fontVariantNumeric: 'tabular-nums' }}>{fmt(sellMax)}</span></span>
                        {assetType === 'bank' && <span>{t('valueShort')}: <span style={{ fontWeight: 600, color: 'var(--c-ink)', fontVariantNumeric: 'tabular-nums' }}>{fmt(selectedHolding.currentValue)}</span></span>}
                        {selectedHolding.units != null && <span style={{ fontVariantNumeric: 'tabular-nums' }}>{selectedHolding.units.toLocaleString('vi-VN')} {t(assetType === 'gold' ? 'chiShort' : 'unitsShort')}</span>}
                        {assetType === 'bank' && selectedHolding.interestRate != null && <span>{fmtRate(selectedHolding.interestRate, isVI)}</span>}
                      </div>
                    </div>
                  </div>
                )}

                {assetType !== 'gold' ? (
                  <>
                    <div>
                      {/* "Principal", explicitly: the field is the principal
                          leaving the book, not a share of its value (#578). */}
                      <label htmlFor={amountField.id} style={labelStyle}>{assetType === 'bank' ? t('principalToWithdraw') : t('amountToSell')}</label>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', background: 'var(--c-card)', border: `1.5px solid ${sellOverMax ? 'var(--c-neg)' : 'var(--c-navy)'}`, borderRadius: 10 }}>
                          <input
                            {...amountField.input}
                            {...(sellOverMax ? over(amountField.id) : null)}
                            type="text"
                            inputMode="numeric"
                            value={formatIntVN(sellAmount)}
                            onChange={(e) => {
                              const v = parseIntVN(e.target.value)
                              setSellAmount(v)
                              const n = Number(v) || 0
                              if (assetType === 'fund') setFundSellUnits(sellNav && n ? (n / sellNav).toFixed(2) : '')
                              // The amount is principal, so the prefill adds the
                              // interest accrued on that slice back on top (#578).
                              if (assetType === 'bank') setReceived(n ? String(bankReceivedPrefill(selectedHolding, n)) : '')
                              // Fund: the cash starts at the sale value less tax and
                              // is edited down to what the broker paid. Its own
                              // field, because the amount is what decides how
                              // many units go (lib/fundWithdrawal).
                              if (assetType === 'fund') setReceived(n ? String(fundReceivedPrefill(n)) : '')
                            }}
                            data-testid="sell-amount-input"
                            placeholder="0"
                            style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', fontSize: 16, fontWeight: 600, fontFamily: 'inherit', background: 'transparent', color: sellOverMax ? 'var(--c-neg)' : 'var(--c-ink)', fontVariantNumeric: 'tabular-nums' }}
                          />
                          <span style={{ fontSize: 14, color: 'var(--c-muted)' }}>₫</span>
                        </div>
                        <button type="button" onClick={() => {
                          setSellAmount(String(Math.round(sellMax)))
                          if (assetType === 'fund') setFundSellUnits(selectedHolding?.units != null ? selectedHolding.units.toFixed(2) : '')
                          if (assetType === 'bank') setReceived(String(bankReceivedPrefill(selectedHolding, sellMax)))
                          if (assetType === 'fund') setReceived(String(fundReceivedPrefill(sellMax)))
                        }} style={{ padding: '8px 12px', background: 'var(--c-navy-tint)', color: 'var(--c-navy)', border: '1px solid var(--c-navy-tint)', borderRadius: 10, fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit' }}>{t('all')}</button>
                      </div>
                      {sellOverMax ? (
                        <div id={`${amountField.id}-error`} style={{ fontSize: 11, color: 'var(--c-neg)', marginTop: 5, display: 'flex', alignItems: 'center', gap: 4 }}>
                          <X size={12} strokeWidth={2.5} /> {assetType === 'bank' ? t('exceedsPrincipal') : t('exceedsBalance')} · {t('max')} {fmt(sellMax)}
                        </div>
                      ) : amountField.error}
                    </div>

                    {/* Fund: units to sell, two-way linked with the amount above */}
                    {assetType === 'fund' && (
                      <div>
                        <label style={labelStyle}>{t('unitsToSell')}</label>
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '10px 12px', background: 'var(--c-card)', border: '1.5px solid var(--c-navy)', borderRadius: 10 }}>
                          <DecimalInput aria-label={t('unitsToSell')}
                            data-testid="sell-fund-units-input"
                            value={fundSellUnits}
                            onChange={(v) => {
                              setFundSellUnits(v)
                              const u = Number(v) || 0
                              const gross = sellNav && u ? Math.round(u * sellNav) : 0
                              setSellAmount(gross ? String(gross) : '')
                              setReceived(gross ? String(fundReceivedPrefill(gross)) : '')
                            }}
                            placeholder="0,00"
                            style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', fontSize: 16, fontWeight: 600, fontFamily: 'inherit', background: 'transparent', color: 'var(--c-ink)', fontVariantNumeric: 'tabular-nums' }}
                          />
                          <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('unitsShort')}</span>
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 4 }}>{t('navLinkHint')}</div>
                      </div>
                    )}

                    {/* Editable cash received. A bank can cut the interest on an
                        early withdrawal; a fund sale loses the brokerage fee and,
                        on a listed certificate, the 0.1% sale tax. Only the
                        confirmation knows the real figure. */}
                    {(assetType === 'bank' || assetType === 'fund') && (
                      <div>
                        <label htmlFor={receivedField.id} style={labelStyle}>{t('amountReceived')}</label>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', background: 'var(--c-card)', border: '1.5px solid var(--c-navy)', borderRadius: 10 }}>
                          <input
                            {...receivedField.input}
                            data-testid="sell-bank-received-input"
                            type="text"
                            inputMode="numeric"
                            value={formatIntVN(received)}
                            onChange={(e) => setReceived(parseIntVN(e.target.value))}
                            placeholder="0"
                            style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', fontSize: 16, fontWeight: 600, fontFamily: 'inherit', background: 'transparent', color: 'var(--c-ink)', fontVariantNumeric: 'tabular-nums' }}
                          />
                          <span style={{ fontSize: 14, color: 'var(--c-muted)' }}>₫</span>
                        </div>
                        {receivedField.error}
                        <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 4 }}>
                          {t(assetType === 'bank' ? 'receivedHint' : 'receivedFundHint')}
                        </div>
                      </div>
                    )}

                    {/* Fund summary: remaining / gain-loss / tax */}
                    {assetType === 'fund' && numSell > 0 && !sellOverMax && (
                      <div style={{ background: 'var(--c-card-2)', borderRadius: 12, overflow: 'hidden' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--c-line)' }}>
                          <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('remainingAfter')}</span>
                          <span style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(sellRemaining)}</span>
                        </div>
                        {sellGainLoss != null && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderBottom: sellTax ? '1px solid var(--c-line)' : 'none' }}>
                            <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('estGainLoss')}</span>
                            <span style={{ fontSize: 13, fontWeight: 600, color: sellGainLoss >= 0 ? 'var(--c-pos)' : 'var(--c-neg)', fontVariantNumeric: 'tabular-nums' }}>{sellGainLoss >= 0 ? '+' : ''}{fmt(sellGainLoss)}</span>
                          </div>
                        )}
                        {sellTax != null && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px' }}>
                            <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('incomeTax')}</span>
                            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--c-muted)', fontVariantNumeric: 'tabular-nums' }}>−{fmt(sellTax)}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Bank summary: principal portion / received / gain-loss / remaining */}
                    {assetType === 'bank' && numSell > 0 && !sellOverMax && numReceived > 0 && (
                      <div style={{ background: 'var(--c-card-2)', borderRadius: 12, overflow: 'hidden' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--c-line)' }}>
                          <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('principalPortion')}{bankPctOfPrincipal < 0.999 && <span> · {Math.round(bankPctOfPrincipal * 100)}%</span>}</span>
                          <span style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(bankWithdrawPrincipal)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--c-line)' }}>
                          <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('amountReceived')}</span>
                          <span style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(numReceived)}</span>
                        </div>
                        {bankGain != null && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '11px 14px', borderBottom: '1px solid var(--c-line)' }}>
                            <span style={{ fontSize: 12, fontWeight: 600 }}>{t('gainLoss')}</span>
                            <span style={{ fontSize: 15, fontWeight: 700, color: bankGain >= 0 ? 'var(--c-pos)' : 'var(--c-neg)', fontVariantNumeric: 'tabular-nums' }}>{bankGain >= 0 ? '+' : '−'}{fmt(Math.abs(bankGain))}</span>
                          </div>
                        )}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px' }}>
                          <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('remainingPrincipal')}</span>
                          <span style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(sellRemaining)}</span>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    {/* Gold: quantity (chỉ) to sell */}
                    <div>
                      <label htmlFor={qtyField.id} style={labelStyle}>{t('quantityToSell')}</label>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <div style={{ flex: 1, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '10px 12px', background: 'var(--c-card)', border: `1.5px solid ${isOverUnits ? 'var(--c-neg)' : 'var(--c-navy)'}`, borderRadius: 10 }}>
                          <DecimalInput
                            {...qtyField.input}
                            {...(isOverUnits ? over(qtyField.id) : null)}
                            value={goldSellQty}
                            onChange={setGoldSellQty}
                            placeholder="0,00"
                            style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', fontSize: 16, fontWeight: 600, fontFamily: 'inherit', background: 'transparent', color: isOverUnits ? 'var(--c-neg)' : 'var(--c-ink)', fontVariantNumeric: 'tabular-nums' }}
                          />
                          <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('chiShort')}</span>
                        </div>
                        <button type="button" onClick={() => setGoldSellQty(String(goldMaxUnits))} style={{ padding: '8px 12px', background: 'var(--c-navy-tint)', color: 'var(--c-navy)', border: '1px solid var(--c-navy-tint)', borderRadius: 10, fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit' }}>{t('all')}</button>
                      </div>
                      {isOverUnits ? (
                        <div id={`${qtyField.id}-error`} style={{ fontSize: 11, color: 'var(--c-neg)', marginTop: 5, display: 'flex', alignItems: 'center', gap: 4 }}>
                          <X size={12} strokeWidth={2.5} /> {t('exceedsQty')} · {t('max')} {goldMaxUnits} {t('chiShort')}
                        </div>
                      ) : qtyField.error}
                    </div>

                    {/* Gold: sale price per chỉ (prefilled with current price) */}
                    <div>
                      <label htmlFor={priceField.id} style={labelStyle}>{t('salePricePerChi')}</label>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 10 }}>
                        <input
                          {...priceField.input}
                          type="text"
                          inputMode="numeric"
                          value={formatIntVN(goldSellPrice)}
                          onChange={(e) => setGoldSellPrice(parseIntVN(e.target.value))}
                          placeholder="0"
                          style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', fontSize: 16, fontWeight: 600, fontFamily: 'inherit', background: 'transparent', color: 'var(--c-ink)', fontVariantNumeric: 'tabular-nums' }}
                        />
                        <span style={{ fontSize: 14, color: 'var(--c-muted)' }}>₫</span>
                        <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>/{t('chiShort')}</span>
                      </div>
                      {priceField.error}
                      <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 4 }}>{t('salePriceHint')}</div>
                    </div>

                    {/* Gold summary: proceeds / cost / P&L / remaining */}
                    {numGoldSellQty > 0 && !isOverUnits && numGoldSellPrice > 0 && (
                      <div style={{ background: 'var(--c-card-2)', borderRadius: 12, overflow: 'hidden' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--c-line)' }}>
                          <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('totalReceived')}<span> · {numGoldSellQty.toLocaleString('vi-VN')} {t('chiShort')} × {numGoldSellPrice.toLocaleString('vi-VN')}</span></span>
                          <span style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(goldProceeds)}</span>
                        </div>
                        {goldCost != null && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--c-line)' }}>
                            <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('yourCost')}{goldBuyUnit != null && <span> · {numGoldSellQty.toLocaleString('vi-VN')} {t('chiShort')} × {goldBuyUnit.toLocaleString('vi-VN')}</span>}</span>
                            <span style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(goldCost)}</span>
                          </div>
                        )}
                        {goldProfit != null && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '11px 14px', borderBottom: '1px solid var(--c-line)' }}>
                            <span style={{ fontSize: 12, fontWeight: 600 }}>{t('profitLoss')}</span>
                            <span style={{ fontSize: 15, fontWeight: 700, color: goldProfit >= 0 ? 'var(--c-pos)' : 'var(--c-neg)', fontVariantNumeric: 'tabular-nums' }}>{goldProfit >= 0 ? '+' : '−'}{fmt(Math.abs(goldProfit))}</span>
                          </div>
                        )}
                        {goldRemUnits != null && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px' }}>
                            <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('remainingAfter')}</span>
                            <span style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{Math.max(0, goldRemUnits).toLocaleString('vi-VN')} {t('chiShort')}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}

                {assetType === 'bank' && (
                  <div style={{ display: 'flex', gap: 10, padding: '10px 12px', background: 'var(--c-warn-tint)', borderRadius: 10, border: '1px solid rgba(180,83,9,0.15)' }}>
                    <Shield size={16} color="var(--c-warn)" style={{ flexShrink: 0, marginTop: 1 }} />
                    <p style={{ margin: 0, fontSize: 12, color: 'var(--c-warn)', lineHeight: 1.5 }}>{t('earlyWithdrawWarn')}</p>
                  </div>
                )}

                <div style={{ display: 'grid', gap: 6 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '9px 12px', background: 'var(--c-card-2)', borderRadius: 8 }}>
                    <Wallet size={14} color="var(--c-muted)" style={{ marginTop: 1, flexShrink: 0 }} />
                    <span style={{ fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.5 }}>{t('cashNotTracked')}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '9px 12px', background: 'var(--c-card-2)', borderRadius: 8 }}>
                    <ArrowDownToLine size={14} color="var(--c-muted)" style={{ marginTop: 1, flexShrink: 0 }} />
                    <span style={{ fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.5 }}>{assetType === 'fund' ? t('settlementFund') : assetType === 'bank' ? t('settlementBank') : t('settlementGold')}</span>
                  </div>
                </div>
              </>
            )
  )
}
