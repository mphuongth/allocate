'use client'

// Recording a sale or a withdrawal: the same fields, figures and rules wherever
// it is opened from. The math is saleModel's; this holds the state and draws it.

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Shield } from 'lucide-react'
import { fmt, fmtHoldingUnits, fmtNav } from '@/lib/formatters'
import { fmtFundUnits, fundUnitRule, unitsInputText } from '@/lib/fundUnits'
import { formatBusinessDate, todayIso } from '@/lib/dates'
import { shareOfUnits, unitsForGross } from '@/lib/trade'
import { displayIsoDate } from './addTransactionModel'
import { FormErrorProvider } from './formFieldError'
import MoveIntoFields from './MoveIntoFields'
import { EMPTY_DEST, buildSale, isBankLike, principalOf, readDest, readSale, startSale, type DestState, type SaleItem, type SaleState, type SaleView, type TxProblem } from './saleModel'
import UnitsCheck from './UnitsCheck'
import { GoldAmountFields, Hint, LinkButton, NumberField, Pair, type Summary } from './tradeUi'

type T = (key: string, values?: Record<string, string>) => string

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}`
const toneOf = (n: number) => (n > 0 ? 'pos' as const : n < 0 ? 'neg' as const : undefined)
/** The day a price was last set, as read in Vietnam. */
const priceDay = (instant: string) => formatBusinessDate('vi-VN', undefined, new Date(instant))

/** The state of a sale being recorded, and everything read from it. */
export function useSale(item: SaleItem | null, date: string, payout?: number | null) {
  const [state, setState] = useState<SaleState>(() => startSale(item, payout))
  const [moving, setMoving] = useState(false)
  const [dest, setDest] = useState<DestState>(EMPTY_DEST)
  const view = item ? readSale(item, state, date, todayIso()) : null
  const into = item && view && moving && !item.depositGroupId ? readDest(dest, { received: view.net, date }) : null
  // Until something was sold there is no money to place.
  const problem: TxProblem | null = view?.problem ?? into?.problem ?? null
  return {
    item, state, view, moving, dest, into, problem,
    patch: (p: Partial<SaleState>) => setState((s) => ({ ...s, ...p })),
    patchDest: (p: Partial<DestState>) => setDest((d) => ({ ...d, ...p })),
    move: (on: boolean, goalId: string | null) => { setMoving(on); if (on) setDest((d) => (d.type ? d : { ...d, goalId: goalId ?? '' })) },
    start: (next: SaleItem | null, paid?: number | null) => { setState(startSale(next, paid)); setMoving(false); setDest(EMPTY_DEST) },
    request: (ctx: { note: string; goalId: string | null; affectsProgress: boolean }) =>
      buildSale(item!, state, view!, { ...ctx, date, affectsProgress: into ? true : ctx.affectsProgress, moveInto: into?.payload }),
  }
}
export type Sale = ReturnType<typeof useSale>

/** A refusal in words, with the limit it ran into. */
export function saleMessage(p: TxProblem, item: SaleItem | null, t: T, isVi: boolean): string {
  const max = !item ? '' : isBankLike(item) ? fmt(principalOf(item)) : fmtHoldingUnits(item.units ?? 0, item.type, isVi, { code: item.fundCode, type: item.fundType })
  return t(p.key, { max })
}

function FundSaleFields({ item, sale, view }: { item: SaleItem; sale: Sale; view: SaleView }) {
  const t = useTranslations('addTx')
  const { state: s, patch } = sale
  const held = item.units ?? 0
  const fund = { code: item.fundCode, type: item.fundType }
  const rule = fundUnitRule(fund)
  const whole = rule.decimals === 0
  const nav = s.nav === '' ? item.navPerUnit ?? 0 : Number(s.nav)
  const some = view.units > 0
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
        <Pair>
          <NumberField
            field="sellUnits" label={t('sellUnits')} decimal value={s.units} testId="sell-units-input" placeholder="0,00"
            origin={!s.units ? undefined : s.gross === '' ? 'entered' : 'calculated'}
            onChange={(v) => patch({ units: v, gross: '' })}
          />
          <NumberField
            field="sellAmount" label={t('sellGross')} value={s.gross !== '' ? s.gross : some ? String(view.gross) : ''} testId="sell-amount-input"
            origin={!some ? undefined : s.gross !== '' ? 'entered' : 'calculated'} hint={t('sellGrossHint')}
            onChange={(v) => patch({ gross: v, units: v ? unitsInputText(unitsForGross(Number(v), nav, held, rule), rule) : '' })}
          />
        </Pair>
        <div role="group" aria-label={t('sellUnits')} style={{ display: 'flex', gap: 6 }}>
          {[25, 50, 75, 100].map((pct) => (
            <button
              key={pct} type="button" data-testid={pct === 100 ? 'sell-all-btn' : `sell-share-${pct}`}
              onClick={() => patch({ units: unitsInputText(shareOfUnits(held, pct, rule), rule), gross: '' })}
              style={{ flex: pct === 100 ? 1.6 : 1, minHeight: 40, padding: '0 4px', background: 'var(--c-navy-tint)', color: 'var(--c-navy)', border: '1px solid var(--c-navy-tint)', borderRadius: 9, fontSize: 13, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}
            >{pct === 100 ? t('all') : `${pct}%`}</button>
          ))}
        </div>
        {whole && <Hint>{t('unitsWhole')}</Hint>}
        <UnitsCheck units={held} fund={fund} />
      </div>
      <NavField
        label={t(whole ? 'sellPrice' : 'sellNav')} value={s.nav} current={item.navPerUnit} updatedAt={item.navUpdatedAt} confirmed={s.navConfirmed} testId="sell-nav-input"
        onChange={(nav, navConfirmed) => patch({ nav, navConfirmed, gross: nav === s.nav ? s.gross : '' })}
      />
      <Pair>
        <NumberField field="fee" label={t('sellFee')} value={s.fee} onChange={(v) => patch({ fee: v })} testId="sell-fee-input" />
        <NumberField
          field="tax" label={t('sellTax')} value={s.tax !== '' ? s.tax : some ? String(view.tax) : ''} testId="sell-tax-input"
          // Emptied is "none", not "work it out again": that is the link's job.
          onChange={(v) => patch({ tax: v === '' ? '0' : v })}
          hint={s.tax === '' ? t('taxAuto') : <LinkButton testId="sell-tax-auto" onClick={() => patch({ tax: '' })}>{t('taxReset')}</LinkButton>}
        />
      </Pair>
    </>
  )
}

/** The price of a trade. The fund's own price stands in until the user has the matched one, and says so. */
export function NavField({ label, value, current, updatedAt, confirmed, onChange, testId }: {
  label: string
  /** '' stands for the current price. */
  value: string
  current: number | null | undefined
  updatedAt?: string | null
  confirmed: boolean
  onChange: (nav: string, confirmed: boolean) => void
  testId: string
}) {
  const t = useTranslations('addTx')
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 4 }}>
      <NumberField
        field="nav" label={label} decimal testId={testId}
        value={value !== '' ? value : current ? String(current) : ''}
        onChange={(v) => onChange(v, v !== '')}
        hint={confirmed ? t('navMatched') : updatedAt ? t('navReference', { date: priceDay(updatedAt) }) : t('navReferenceUndated')}
      />
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 36, fontSize: 13, color: 'var(--c-ink)', cursor: 'pointer' }}>
        <input type="checkbox" data-testid={`${testId}-confirmed`} checked={confirmed} onChange={(e) => onChange(value !== '' ? value : current ? String(current) : '', e.target.checked)} />
        {t('navConfirm')}
      </label>
    </div>
  )
}

function GoldSaleFields({ item, sale }: { item: SaleItem; sale: Sale }) {
  const t = useTranslations('addTx')
  const { state: s, patch } = sale
  const all = s.goldUnit === 'luong' ? Math.round((item.units ?? 0) * 1e6) / 1e7 : item.units ?? 0
  return (
    <GoldAmountFields
      value={s} onChange={patch} testPrefix="sell-gold" qtyLabel={t('quantityToSell')} priceLabel={t('salePricePerUnit')}
      priceHint={item.navPerUnit ? t('goldPriceRef', { price: fmt(item.navPerUnit) }) : undefined}
    >
      <button
        type="button" data-testid="sell-all-btn" onClick={() => patch({ goldQty: String(all) })}
        style={{ justifySelf: 'end', marginTop: -8, minHeight: 40, padding: '0 16px', background: 'var(--c-navy-tint)', color: 'var(--c-navy)', border: '1px solid var(--c-navy-tint)', borderRadius: 9, fontSize: 13, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}
      >{t('all')}</button>
    </GoldAmountFields>
  )
}

function DepositFields({ item, sale, view }: { item: SaleItem; sale: Sale; view: SaleView }) {
  const t = useTranslations('addTx')
  const { state: s, patch } = sale
  const principal = Number(s.principal) || 0
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 8, alignItems: 'start' }}>
        <NumberField field="sellAmount" label={t('withdrawPrincipal')} value={s.principal} onChange={(v) => patch({ principal: v })} testId="sell-amount-input" />
        <button
          type="button" data-testid="sell-all-btn" onClick={() => patch({ principal: String(principalOf(item)) })}
          style={{ marginTop: 20, minHeight: 44, padding: '0 14px', background: 'var(--c-navy-tint)', color: 'var(--c-navy)', border: '1px solid var(--c-navy-tint)', borderRadius: 10, fontSize: 13, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}
        >{t('all')}</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 4 }}>
        <Pair>
          <NumberField field="interest" label={t('withdrawInterest')} signed value={s.interest} onChange={(v) => patch({ interest: v })} testId="sell-interest-input" />
          <NumberField
            field="received" label={t('withdrawTotal')} value={s.interest === '' ? '' : String(view.net)} testId="sell-received-input"
            origin={s.interest === '' ? undefined : 'calculated'} disabled={!principal}
            // The slip may give only the total: the interest is what is above the principal.
            onChange={(v) => patch({ interest: v === '' ? '' : String(Number(v) - principal) })}
          />
        </Pair>
        <Hint>{t('interestHint')}</Hint>
        {principal > 0 && view.expectedInterest > 0 && (
          <Hint testId="sell-interest-projected">
            {t('interestProjected', { amount: fmt(view.expectedInterest) })} · <LinkButton testId="sell-interest-use" onClick={() => patch({ interest: String(view.expectedInterest) })}>{t('interestUse')}</LinkButton>
          </Hint>
        )}
      </div>
      {view.early && item.expiryDate && (
        <div data-testid="sell-bank-warning" style={{ display: 'flex', gap: 10, padding: '10px 12px', background: 'var(--c-warn-tint)', borderRadius: 10, border: '1px solid color-mix(in srgb, var(--c-warn) 22%, transparent)' }}>
          <Shield size={16} color="var(--c-warn)" style={{ flexShrink: 0, marginTop: 1 }} />
          <p style={{ margin: 0, fontSize: 12, color: 'var(--c-warn)', lineHeight: 1.5 }}>{t('earlyWithdraw', { date: displayIsoDate(item.expiryDate) })}</p>
        </div>
      )}
    </>
  )
}

/** The amounts of a sale, in the shape its asset has. */
export function SaleFields({ sale }: { sale: Sale }) {
  const { item, view } = sale
  if (!item || !view) return null
  return item.type === 'fund' ? <FundSaleFields item={item} sale={sale} view={view} />
    : item.type === 'gold' ? <GoldSaleFields item={item} sale={sale} />
      : <DepositFields item={item} sale={sale} view={view} />
}

/** Whether the money leaves what Cairn tracks or buys something else in it. */
export function MoneyDestination({ sale, goalId, idPrefix, error, children }: {
  sale: Sale
  goalId: string | null
  idPrefix: string
  /** The refused save's complaint, when it is about the receiving asset. */
  error: { field: TxProblem['field']; message: string } | null
  children?: ReactNode
}) {
  const t = useTranslations('addTx')
  const { item, view, moving, into } = sale
  if (!item || !view) return null
  const isBook = !!item.depositGroupId
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12, borderTop: '1px solid var(--c-line)', paddingTop: 14 }}>
      <fieldset style={{ margin: 0, padding: 0, border: 'none', display: 'grid', gap: 4, minWidth: 0 }}>
        <legend style={{ padding: 0, marginBottom: 4, fontSize: 13, fontWeight: 600 }}>{t('destTitle')}</legend>
        {([[false, 'destOut'], [true, 'destIn']] as const).map(([on, key]) => (
          <label key={key} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', minHeight: 44, padding: '6px 0', cursor: on && isBook ? 'not-allowed' : 'pointer', opacity: on && isBook ? 0.6 : 1 }}>
            <input type="radio" name={`${idPrefix}-money`} data-testid={`sale-${key}`} checked={moving === on} disabled={on && isBook} onChange={() => sale.move(on, goalId)} style={{ marginTop: 3 }} />
            <span style={{ display: 'grid', gap: 2 }}>
              <span style={{ fontSize: 14, fontWeight: 500 }}>{t(key)}</span>
              <span style={{ fontSize: 12, lineHeight: 1.45, color: 'var(--c-muted)' }}>{t(!on ? 'cashNotTracked' : isBook ? 'destBook' : 'destInHint')}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {into && (
        <FormErrorProvider value={{ idPrefix: `${idPrefix}-dest`, field: error?.field ?? null, message: error?.message ?? '' }}>
          <MoveIntoFields value={sale.dest} view={into} received={view.net} onChange={sale.patchDest} sourceFundId={item.fundId} />
        </FormErrorProvider>
      )}
      {!into && children}
    </div>
  )
}

/** The result of the sale for the footer, or null while there is none. */
export function saleSummary(sale: Sale, t: T, isVi: boolean): Summary | null {
  const { item, view: v, state: s, into } = sale
  if (!item || !v) return null
  // More than is held is no sale at all: its figures would only mislead.
  if (v.problem?.key.startsWith('exceeds')) return null
  const money = (label: string, n: number, testId?: string) => ({ label: t(label), value: fmt(n), testId })
  const moved = into?.payload ? [money('sumMoveTo', into.amount)] : []
  if (isBankLike(item)) {
    if (!((v.principal ?? 0) > 0)) return null
    const known = v.gain != null
    return {
      label: t('sumWithdrawTotal'), value: known ? fmt(v.net) : '—',
      facts: [{ text: t('factPrincipal', { amount: fmt(v.principal ?? 0) }) }, { text: t('factInterest', { amount: known ? signed(v.gain!) : '—' }), tone: known ? toneOf(v.gain!) : undefined }],
      rows: [
        money('sumPrincipal', v.principal ?? 0, 'sell-bank-principal'),
        { label: t('sumInterest'), value: known ? signed(v.gain!) : '—', tone: known ? toneOf(v.gain!) : undefined, testId: 'sell-bank-gain' },
        money('sumRemainingPrincipal', v.remainingUnits, 'sell-bank-remaining'), ...moved,
      ],
    }
  }
  if (!(v.units > 0)) return null
  const isFund = item.type === 'fund'
  const fund = { code: item.fundCode, type: item.fundType }
  const left = fmtHoldingUnits(v.remainingUnits, item.type, isVi, fund)
  const nav = s.nav === '' ? item.navPerUnit ?? 0 : Number(s.nav)
  return {
    label: t('sumNet'), value: fmt(v.net), estimate: isFund && !s.navConfirmed,
    facts: [
      ...(v.gain != null ? [{ text: t('factGain', { amount: signed(v.gain) }), tone: toneOf(v.gain) }] : []),
      { text: t('factRemaining', { units: left }) },
    ],
    rows: [
      ...(isFund ? [
        { label: s.gross !== '' && !s.navConfirmed ? `${t('sumUnits')} (${t('unitStateEstimate')})` : t('sumUnits'), value: fmtFundUnits(v.units, fundUnitRule(fund)) },
        { label: `${t('sumNav')} (${t(s.navConfirmed ? 'navStateMatched' : 'navStateReference')})`, value: fmtNav(nav) },
        money('sumGross', v.gross), money('sumFee', -v.fee), money('sumTax', -v.tax),
      ] : [{ label: t('sumQty'), value: fmtHoldingUnits(v.units, item.type, isVi) }]),
      money('sumNet', v.net),
      ...(v.principal != null ? [money('sumCost', v.principal)] : []),
      ...(v.gain != null ? [{ label: t(isFund ? 'sumGain' : 'sumGainGold'), value: signed(v.gain), tone: toneOf(v.gain) }] : []),
      { label: t('sumRemaining'), value: left },
      ...(v.remainingValue != null ? [money(isFund ? 'sumRemainingValue' : 'sumRemainingValueGold', v.remainingValue)] : []),
      ...moved,
    ],
  }
}
