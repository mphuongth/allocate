'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { ChevronRight, Gift, Plus } from 'lucide-react'
import type { DebtData } from '@/features/dashboard/contracts'
import type { LedgerTransaction } from '@/features/dashboard/transactionUtils'
import { bustPlanCaches } from '@/features/planning/planCache'
import { bonusBalance, bonusYears, flowYear, yearOf, yearStat, type BonusData } from '@/lib/bonuses'
import { todayIso } from '@/lib/dates'
import { fmt, fmtCompact, fmtCompactNumber, heroSize } from '@/lib/formatters'
import { settledYear, type TaxSettlement } from '@/lib/taxSettlements'
import AddTransactionSheet from './AddTransactionSheet'
import BonusDetail, { YearChange, type BonusSheet, type BonusTab } from './BonusDetail'
import BonusFormDialog from './BonusFormDialog'
import BonusUseDialog, { LinkedUseForm, OwnUseForm, rowButton } from './BonusUseDialog'
import { BonusTrackingDialog, BonusYearTotalDialog } from './BonusYearDialogs'
import DebtDetailDialog from './DebtDetailDialog'
import LoadError from './LoadError'
import TaxSettlementDialog from './TaxSettlementDialog'
import TransactionLedgerSheet from './TransactionLedgerSheet'

type Loaded = BonusData & { settlements: TaxSettlement[] }
const muted: CSSProperties = { margin: 0, fontSize: 13, color: 'var(--c-muted)', lineHeight: 1.45 }
const line: CSSProperties = { borderTop: '1px solid var(--c-line)' }
const openRow: CSSProperties = { ...rowButton, ...line, justifyContent: 'space-between' }

/** What is left to use, and how much of it went. */
function Balance({ data, onUse }: { data: Loaded; onUse: () => void }) {
  const t = useTranslations('bonuses')
  const locale = useLocale()
  const { left, used, sources, pct } = bonusBalance(data)
  const total = fmt(left)
  const note = sources > 0 && left === 0 ? t('allUsed')
    : flowYear(data, yearOf(todayIso())).received === 0 ? t('noneThisYear')
    : used === 0 ? t('noneUsed') : null
  const shown = pct === null ? 0 : Math.round(pct)
  return (
    <div data-testid="bonus-balance" style={{ padding: 14, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
      <div>
        <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--c-muted)' }}>{t('leftTitle')}</div>
        <div className="tabular" style={{ marginTop: 2, fontSize: heroSize(total, 26), fontWeight: 700, letterSpacing: '-0.01em', overflowWrap: 'anywhere' }}>{total}</div>
      </div>
      {pct !== null && used > 0 && (
        <div style={{ display: 'grid', gap: 5, fontSize: 13 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}><span style={{ color: 'var(--c-muted)' }}>{t('used')}</span><strong className="tabular">{shown}%</strong></div>
          <div role="progressbar" aria-label={t('used')} aria-valuenow={shown} aria-valuemin={0} aria-valuemax={100} style={{ height: 8, borderRadius: 999, overflow: 'hidden', background: 'var(--c-track-soft)' }}>
            <div style={{ height: '100%', width: `${pct}%`, borderRadius: 999, background: 'var(--c-progress)' }} />
          </div>
          <span className="tabular" style={{ fontSize: 12, color: 'var(--c-muted)' }}>{fmtCompactNumber(used, locale)} / {fmtCompact(sources, locale)}</span>
        </div>
      )}
      {note && <p style={muted}>{note}</p>}
      {left > 0 && <button type="button" onClick={onUse} className="cn-btn" style={{ minHeight: 44, justifyContent: 'center' }}><Plus size={14} strokeWidth={2.2} aria-hidden />{t('useAction')}</button>}
    </div>
  )
}

/** The years written down, while no balance is followed: never shown as money to use. */
function History({ data, onStart }: { data: Loaded; onStart: () => void }) {
  const t = useTranslations('bonuses')
  return (
    <div data-testid="bonus-history" style={{ padding: 14, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10 }}>
      {bonusYears(data).slice(0, 3).map((year) => (
        <div key={year} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '2px 12px', fontSize: 13 }}>
          <span>{t('yearTotal', { year })}</span><strong className="tabular" style={{ marginLeft: 'auto' }}>{fmt(yearStat(data, year).total)}</strong>
        </div>
      ))}
      <p style={muted}>{t('historyOnlyState')}</p>
      <button type="button" onClick={onStart} className="cn-btn" style={{ minHeight: 44, justifyContent: 'center' }}>{t('trackingStart')}</button>
    </div>
  )
}

function YearRow({ data }: { data: Loaded }) {
  const t = useTranslations('bonuses')
  const locale = useLocale()
  const years = bonusYears(data), thisYear = yearOf(todayIso())
  if (years.length === 0) return null
  const year = years.includes(thisYear) ? thisYear : years[0]
  return (
    <div data-testid="bonus-year" style={{ ...line, padding: '12px 14px', display: 'grid', gap: 3 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '2px 12px', fontSize: 13 }}>
        <span>{t('yearTotal', { year })}</span><strong className="tabular" style={{ marginLeft: 'auto' }}>{fmtCompact(yearStat(data, year).total, locale)}</strong>
      </div>
      <YearChange data={data} year={year} />
    </div>
  )
}

function TaxRow({ settlements, onOpen }: { settlements: TaxSettlement[]; onOpen: () => void }) {
  const t = useTranslations('bonuses')
  const locale = useLocale()
  if (settlements.length === 0) return null
  const { year, net } = settledYear(settlements, Math.max(...settlements.map((s) => s.taxYear)))
  const waiting = settlements.find((s) => s.incomeStatus === 'pending')
  return (
    <button type="button" data-testid="bonus-tax" onClick={onOpen} style={openRow}>
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block' }}>{t('taxThroughPay')}</span>{' '}
        <span style={{ display: 'block', fontSize: 12, color: 'var(--c-muted)' }}>{net === 0 ? t('taxEven', { year }) : t(net < 0 ? 'taxTook' : 'taxGave', { year, amount: fmtCompactNumber(Math.abs(net), locale) })}</span>{' '}
        {waiting && <span style={{ display: 'block', fontSize: 12, color: 'var(--c-warn)' }}>{t('taxWaiting')}</span>}
      </span>
      <ChevronRight size={16} aria-hidden style={{ flexShrink: 0, color: 'var(--c-muted)' }} />
    </button>
  )
}

/**
 * The dashboard's bonuses section: money of its own, beside the assets. It reads its
 * own route, not the overview; a bonus reaches net worth only through the purchase or
 * the debt payment it is used for, which Cairn's own forms record.
 */
export default function BonusesSection({ desktop, debts, onChanged, onIncomeChanged, onOpenDebt, refreshKey }: {
  desktop: boolean
  debts: DebtData[]
  /** An asset or a debt changed: the figures on the page are wrong until read again. */
  onChanged: () => void
  /** Only a month's income did, which no figure of the overview is made of. */
  onIncomeChanged: () => void
  onOpenDebt: (debtId: string) => void
  refreshKey?: number
}) {
  const t = useTranslations('bonuses')
  const locale = useLocale()
  const [data, setData] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)
  const [tab, setTab] = useState<BonusTab | null>(null)
  const [sheet, setSheet] = useState<BonusSheet | null>(null)
  const [taxYear, setTaxYear] = useState<number>()
  const [buying, setBuying] = useState<'bank' | 'fund' | 'gold' | null>(null)
  const [payingId, setPayingId] = useState<string | null>(null)
  const [tx, setTx] = useState<LedgerTransaction | null>(null)
  const asked = useRef(0)
  // The first bonus received this year is money to follow: the start is offered right after it, once.
  const offerStart = useRef(false)

  const load = useCallback(async () => {
    const seq = ++asked.current
    const next = await fetch('/api/v1/bonuses', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    if (seq !== asked.current) return
    setFailed(!next)
    if (next) setData({ bonuses: next.bonuses ?? [], yearTotals: next.yearTotals ?? [], tracking: next.tracking ?? null, uses: next.uses ?? [], settlements: next.settlements ?? [] })
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the await
  useEffect(() => { load() }, [load, refreshKey])

  const close = () => setSheet(null)
  const open = (s: BonusSheet, year?: number) => { setTaxYear(year); setSheet(s) }
  const elsewhere = () => { load(); onChanged() }
  const use = sheet?.kind === 'useDetail' ? data?.uses.find((u) => u.id === sheet.id) : undefined
  const paying = debts.find((d) => d.debtId === payingId)
  const isEmpty = !!data && data.bonuses.length + data.yearTotals.length + data.settlements.length === 0 && !data.tracking

  async function showSource() {
    if (!use?.source) return
    if (use.source.debtId) { close(); setTab(null); onOpenDebt(use.source.debtId); return }
    const found = await fetch(`/api/v1/investment-transactions?ids=${use.source.id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    if (!found?.transactions?.[0]) { toast.error(t('loadFailed')); return }
    close()
    setTx(found.transactions[0])
  }

  return (
    <section data-testid="bonuses-section">
      <div style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>{t('section')}</h2>
          {data && !isEmpty && (
            <button type="button" onClick={() => open({ kind: 'bonus' })} className="cn-btn ghost hit-44" style={{ fontSize: 12, padding: '4px 8px', gap: 4, flexShrink: 0 }}>
              <Plus size={12} strokeWidth={2.4} aria-hidden />{t('add')}
            </button>
          )}
        </div>
        {!isEmpty && <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--c-muted)', lineHeight: 1.4 }}>{t('trackOnly')}</p>}
      </div>

      {failed && !data ? <LoadError isVI={locale === 'vi'} onRetry={load} compact /> : isEmpty ? (
        <div data-testid="bonus-empty" style={{ padding: 16, display: 'grid', justifyItems: 'center', gap: 4, textAlign: 'center', background: 'var(--c-card)', border: '1px dashed var(--c-line)', borderRadius: 'var(--r-card)' }}>
          <Gift size={20} strokeWidth={1.8} aria-hidden style={{ color: 'var(--c-muted)' }} />
          <p style={{ ...muted, maxWidth: 360 }}>{t('empty')}</p>
          <button type="button" onClick={() => open({ kind: 'bonus' })} className="cn-btn" style={{ minHeight: 44, marginTop: 8 }}><Plus size={14} strokeWidth={2.2} aria-hidden />{t('addFirst')}</button>
          <button type="button" onClick={() => open({ kind: 'total' })} className="cn-btn ghost" style={{ minHeight: 44, color: 'var(--c-navy)', whiteSpace: 'normal' }}>{t('addHistory')}</button>
        </div>
      ) : data && (
        <div style={{ background: 'var(--c-card)', border: '1px solid var(--c-line)', borderRadius: 'var(--r-card)', boxShadow: 'var(--shadow-card)', overflow: 'hidden' }}>
          {data.tracking ? <>
            <Balance data={data} onUse={() => open({ kind: 'use' })} />
            <YearRow data={data} />
          </> : <History data={data} onStart={() => open({ kind: 'tracking' })} />}
          <TaxRow settlements={data.settlements} onOpen={() => setTab('tax')} />
          <button type="button" onClick={() => setTab('overview')} style={{ ...openRow, color: 'var(--c-navy)', fontWeight: 500 }}>
            {t('seeAll')}<ChevronRight size={16} aria-hidden style={{ flexShrink: 0 }} />
          </button>
        </div>
      )}

      {data && tab && <BonusDetail data={data} desktop={desktop} tab={tab} onTab={setTab} onOpen={open} onClose={() => setTab(null)} />}

      {data && sheet?.kind === 'bonus' && (
        <BonusFormDialog data={data} bonus={data.bonuses.find((b) => b.id === sheet.id)} desktop={desktop}
          onClose={() => { setSheet(offerStart.current ? { kind: 'tracking' } : null); offerStart.current = false }}
          onSaved={(received) => { offerStart.current = !sheet.id && !data.tracking && yearOf(received) === yearOf(todayIso()); return load() }}
          onShowFlow={() => { close(); setTab('flow') }} />
      )}
      {data && sheet?.kind === 'total' && <BonusYearTotalDialog data={data} year={sheet.year} desktop={desktop} onClose={close} onSaved={load} />}
      {data && sheet?.kind === 'tracking' && <BonusTrackingDialog data={data} desktop={desktop} onClose={close} onSaved={load} />}
      {data && sheet?.kind === 'use' && (
        <BonusUseDialog data={data} debts={debts} desktop={desktop} onClose={close} onSaved={load}
          onBuy={(asset) => { close(); setBuying(asset) }} onPay={(id) => { close(); setPayingId(id) }} />
      )}
      {data && use && (use.source
        ? <LinkedUseForm data={data} use={use} desktop={desktop} onShow={showSource} onClose={close} onSaved={load} />
        : <OwnUseForm data={data} use={use} category={use.category as 'spending' | 'gift' | 'other'} desktop={desktop} onClose={close} onSaved={load} />)}
      {data && sheet?.kind === 'settlement' && (
        <TaxSettlementDialog settlement={data.settlements.find((s) => s.id === sheet.id)} defaultYear={taxYear} desktop={desktop} onClose={close}
          // The month's income may have moved, on every screen that shows it.
          onSaved={async () => { bustPlanCaches(); await load(); onIncomeChanged() }} />
      )}

      {/* Cairn's own forms, with the bonus as the source of the money. */}
      <AddTransactionSheet open={buying !== null} desktop={desktop} prefill={buying ? PREFILL[buying] : null} depositOnly fromBonus onClose={() => setBuying(null)} onSaved={elsewhere} />
      {paying && <DebtDetailDialog debt={paying} desktop={desktop} payFromBonus onClose={() => setPayingId(null)} onEdit={() => {}} onChanged={elsewhere} />}
      {tx && <TransactionLedgerSheet open={false} desktop={desktop} locale={locale} detail={tx} onClose={() => setTx(null)} onDetailClose={() => setTx(null)} onChanged={elsewhere} />}
    </section>
  )
}

// One object each, so the form is not filled in again on every render.
const PREFILL = { bank: { asset_type: 'bank' }, fund: { asset_type: 'fund' }, gold: { asset_type: 'gold' } }
