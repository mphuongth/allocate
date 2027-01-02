'use client'

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronRight, Coins, CreditCard, Gift, Heart, MoreHorizontal, PiggyBank, ShoppingBag, TrendingUp, Wallet, type LucideIcon } from 'lucide-react'
import type { DebtData } from '@/features/dashboard/contracts'
import { availableOn, OWN_CATEGORIES, USE_CATEGORIES, type BonusData, type BonusUse, type UseCategory } from '@/lib/bonuses'
import { todayIso } from '@/lib/dates'
import { fmt } from '@/lib/formatters'
import AmountInput from '@/components/ui/AmountInput'
import DateInput from '@/components/ui/DateInput'
import { Choice, EntryDialog, hintText, noteBox } from './bonusForm'
import { DebtDialog, Field, fmtIsoDate } from './debtShared'
import LoadError from './LoadError'
import { FigureRow, figureCard } from './saleFigures'

export const ENTRY_ICON: Record<UseCategory | 'received' | 'opening', LucideIcon> = {
  received: Gift, opening: Wallet, savings: PiggyBank, fund: TrendingUp, gold: Coins, debt: CreditCard, spending: ShoppingBag, gift: Heart, other: MoreHorizontal,
}
export const rowButton: CSSProperties = {
  width: '100%', minHeight: 44, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', border: 'none',
  background: 'transparent', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, lineHeight: 1.4, color: 'inherit', outlineOffset: -3,
}
export const rowsCard: CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', border: '1px solid var(--c-line)', borderRadius: 12, overflow: 'hidden', background: 'var(--c-card)' }

/** One thing to open: an icon, what it is, and a figure. */
export function PickRow({ Icon, title, sub, value, first, saved, onClick }: { Icon?: LucideIcon; title: ReactNode; sub?: ReactNode; value?: ReactNode; first?: boolean; /** Just stored: brought into view, and tinted for a moment. */ saved?: boolean; onClick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (saved) ref.current?.scrollIntoView?.({ block: 'nearest' }) }, [saved])
  return (
    <button ref={ref} type="button" onClick={onClick} {...(saved && { className: 'row-saved', 'data-testid': 'row-saved' })} style={{ ...rowButton, borderTop: first ? undefined : '1px solid var(--c-line)' }}>
      {Icon && <Icon size={17} strokeWidth={1.9} aria-hidden style={{ flexShrink: 0, color: 'var(--c-muted)' }} />}
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontWeight: 500, overflowWrap: 'anywhere' }}>{title}</span>{' '}
        {sub && <span style={{ display: 'block', fontSize: 11, color: 'var(--c-muted)', marginTop: 2, overflowWrap: 'anywhere' }}>{sub}</span>}
      </span>
      {value && <span className="tabular" style={{ fontWeight: 600, textAlign: 'right', flexShrink: 0, maxWidth: '55%', overflowWrap: 'anywhere' }}>{value}</span>}
      <ChevronRight size={16} aria-hidden style={{ flexShrink: 0, color: 'var(--c-muted)' }} />
    </button>
  )
}

type Linked = Exclude<UseCategory, (typeof OWN_CATEGORIES)[number]>
const isOwn = (c: UseCategory): c is (typeof OWN_CATEGORIES)[number] => (OWN_CATEGORIES as readonly string[]).includes(c)
interface Source { id: string; kind: 'transaction' | 'payment'; date: string; amount: number; free: number; category: UseCategory; name: string | null }

/** What was the bonus money used for? An asset or a debt goes on in Cairn's own form for it. */
export default function BonusUseDialog({ data, debts, desktop, onClose, onSaved, onBuy, onPay }: {
  data: BonusData; debts: DebtData[]; desktop: boolean; onClose: () => void; onSaved: () => Promise<void>
  onBuy: (asset: 'bank' | 'fund' | 'gold') => void
  onPay: (debtId: string) => void
}) {
  const t = useTranslations('bonuses')
  const uid = useId()
  const [category, setCategory] = useState<UseCategory | null>(null)
  const [step, setStep] = useState<'how' | 'link' | 'debt'>('how')
  const [source, setSource] = useState<Source | null>(null)
  const available = availableOn(data, todayIso())

  if (category && isOwn(category)) return <OwnUseForm data={data} category={category} desktop={desktop} onBack={() => setCategory(null)} onClose={onClose} onSaved={onSaved} />
  if (source) return <LinkForm data={data} source={source} desktop={desktop} onBack={() => setSource(null)} onClose={onClose} onSaved={onSaved} />

  const create = (c: Linked) => (c === 'debt' ? setStep('debt') : onBuy(c === 'savings' ? 'bank' : c))
  const open = debts.filter((d) => d.status !== 'paid_off')
  return (
    <DebtDialog desktop={desktop} titleId={`${uid}-title`} title={category ? t(`use_${category}`) : t('useTitle')} closeLabel={t('close')} onClose={onClose} dismissOnClickAway gap={14}>
      <div>
        <div style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t('available')}</div>
        <div className="tabular" style={{ fontSize: 20, fontWeight: 700, overflowWrap: 'anywhere' }}>{fmt(available)}</div>
      </div>
      {!category ? (
        <div style={rowsCard}>
          {USE_CATEGORIES.map((c, i) => <PickRow key={c} first={i === 0} Icon={ENTRY_ICON[c]} title={t(`use_${c}`)} onClick={() => { setCategory(c); setStep('how') }} />)}
        </div>
      ) : step === 'how' ? (
        <div style={rowsCard}>
          <PickRow first title={t('createNew')} sub={t(category === 'debt' ? 'createDebtSub' : 'createNewSub')} onClick={() => create(category as Linked)} />
          <PickRow title={t('linkExisting')} sub={t('linkExistingSub')} onClick={() => setStep('link')} />
        </div>
      ) : step === 'debt' ? (open.length === 0 ? <p style={noteBox}>{t('noDebts')}</p> : (
        <div style={rowsCard}>
          {open.map((d, i) => <PickRow key={d.debtId} first={i === 0} Icon={CreditCard} title={d.debtName} sub={t('owed', { amount: fmt(d.outstanding) })} onClick={() => onPay(d.debtId)} />)}
        </div>
      )) : <LinkList category={category} onPick={setSource} />}
      {category && <button type="button" className="cn-btn ghost" style={{ justifySelf: 'start', minHeight: 44, border: '1px solid var(--c-line)' }} onClick={() => (step === 'how' ? setCategory(null) : setStep('how'))}>{t('back')}</button>}
    </DebtDialog>
  )
}

function LinkList({ category, onPick }: { category: UseCategory; onPick: (s: Source) => void }) {
  const t = useTranslations('bonuses')
  const isVI = useLocale() === 'vi'
  const [sources, setSources] = useState<Source[] | null>()
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let live = true
    fetch('/api/v1/bonuses/uses').then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => { if (live) setSources(d?.sources ?? null) })
    return () => { live = false }
  }, [tries])
  if (sources === undefined) return <p role="status" style={hintText}>{t('loading')}</p>
  if (sources === null) return <LoadError isVI={isVI} compact onRetry={() => { setSources(undefined); setTries((n) => n + 1) }} />
  const own = sources.filter((s) => s.category === category)
  if (own.length === 0) return <p style={noteBox}>{t('noneToLink')}</p>
  return (
    <div style={rowsCard}>
      {own.map((s, i) => (
        <PickRow key={s.id} first={i === 0} Icon={ENTRY_ICON[s.category]} title={s.name ?? t(`use_${s.category}`)} value={fmt(s.amount)}
          sub={`${fmtIsoDate(s.date)}${s.free < s.amount ? ` · ${t('freeLeft', { amount: fmt(s.free) })}` : ''}`} onClick={() => onPick(s)} />
      ))}
    </div>
  )
}

function LinkForm({ data, source, desktop, onBack, onClose, onSaved }: { data: BonusData; source: Source; desktop: boolean; onBack: () => void; onClose: () => void; onSaved: () => Promise<void> }) {
  const t = useTranslations('bonuses')
  const available = availableOn(data, source.date)
  const [amount, setAmount] = useState(String(Math.min(source.free, available) || source.free))
  const value = Number(amount)
  return (
    <EntryDialog desktop={desktop} title={t('linkTitle')} editing={false} url="/api/v1/bonuses/uses" onBack={onBack}
      wrong={{ amount: !(value > 0) ? t('amountPositive') : value > source.free ? t('linkTooBig', { amount: fmt(source.free) }) : value > available ? t('notEnough', { amount: fmt(available) }) : null }}
      body={() => ({ source_id: source.id, amount_vnd: value })}
      text={{ save: t('linkSave'), saved: t('linkSaved') }} onClose={onClose} onSaved={onSaved}>
      {(f) => <>
        <div style={figureCard}>
          <FigureRow strong label={source.name ?? t(`use_${source.category}`)} value={fmt(source.amount)} />
          <FigureRow label={t('useDate')} value={fmtIsoDate(source.date)} />
          <FigureRow label={t('availableThen')} value={fmt(available)} />
        </div>
        <Field id={f.id('amount')} label={t('partOf')}>
          <AmountInput {...f.input('amount')} value={amount} onChange={(v) => { setAmount(v); f.touch('amount') }} />
          {f.error('amount')}
        </Field>
        <p style={hintText}>{t('linkHint')}</p>
      </>}
    </EntryDialog>
  )
}

/** Spending, a gift, anything else: the bonus balance is all it changes. */
export function OwnUseForm({ data, use, category: opened, desktop, onBack, onClose, onSaved }: {
  data: BonusData; use?: BonusUse; category: (typeof OWN_CATEGORIES)[number]; desktop: boolean; onBack?: () => void; onClose: () => void; onSaved: () => Promise<void>
}) {
  const t = useTranslations('bonuses')
  const [others] = useState({ ...data, uses: data.uses.filter((u) => u.id !== use?.id) })
  const [label, setLabel] = useState(use?.label ?? '')
  const [category, setCategory] = useState(opened)
  const [amount, setAmount] = useState(use ? String(use.amount) : '')
  const [date, setDate] = useState(() => use?.date ?? todayIso())
  const [note, setNote] = useState(use?.note ?? '')
  const today = todayIso()
  const available = date ? availableOn(others, date) : 0
  const value = Number(amount)
  return (
    <EntryDialog desktop={desktop} title={t(use ? 'useEdit' : 'useOwnTitle')} editing={!!use} url={`/api/v1/bonuses/uses${use ? `/${use.id}` : ''}`} onBack={onBack}
      wrong={{
        label: label.trim() ? null : t('useLabelRequired'),
        amount: !(value > 0) ? t('amountPositive') : date && date <= today && value > available ? t('notEnough', { amount: fmt(available) }) : null,
        date: !date ? t('useDateRequired') : date > today ? t('useDateFuture') : null,
      }}
      body={() => ({ label: label.trim(), category, amount_vnd: value, used_date: date, note: note.trim() || null })}
      text={{
        save: t(use ? 'saveChanges' : 'useSave'), saved: t('useSaved'),
        deleteAsk: use && t('useDeleteAsk', { name: use.label ?? '', amount: fmt(use.amount) }), deleteConfirm: t('useDelete'), deleted: t('useDeleted'),
      }}
      onClose={onClose} onSaved={onSaved}>
      {(f) => <>
        <Field id={f.id('label')} label={t('useLabel')}>
          <input {...f.input('label')} autoFocus={!use} value={label} maxLength={200} placeholder={t(`useExample_${category}`)} onChange={(e) => { setLabel(e.target.value); f.touch('label') }} />
          {f.error('label')}
        </Field>
        <Choice label={t('useCategory')} value={category} onChange={setCategory} options={OWN_CATEGORIES.map((v) => ({ value: v, label: t(`use_${v}`) }))} />
        <Field id={f.id('amount')} label={t('useAmount')} hint={t('availableHint', { amount: fmt(available) })}>
          <AmountInput {...f.input('amount')} placeholder="0" value={amount} onChange={(v) => { setAmount(v); f.touch('amount') }} />
          {f.error('amount')}
        </Field>
        <Field id={f.id('date')} label={t('useDate')}>
          <DateInput type="date" {...f.input('date')} value={date} max={today} onChange={(e) => { setDate(e.target.value); f.touch('date') }} />
          {f.error('date')}
        </Field>
        <Field id={f.id('note')} label={t('note')}>
          <textarea id={f.id('note')} className="cn-input" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} style={{ resize: 'vertical' }} />
        </Field>
        <p style={hintText}>{t('useOwnHint')}</p>
      </>}
    </EntryDialog>
  )
}

/** The part a bonus paid of something recorded elsewhere: change it, or say it was other money. */
export function LinkedUseForm({ data, use: given, desktop, onShow, onClose, onSaved }: {
  data: BonusData; use: BonusUse; desktop: boolean; onShow: () => void; onClose: () => void; onSaved: () => Promise<void>
}) {
  const t = useTranslations('bonuses')
  const [use] = useState(given)
  const [others] = useState({ ...data, uses: data.uses.filter((u) => u.id !== use.id) })
  const [amount, setAmount] = useState(String(use.amount))
  const value = Number(amount), available = availableOn(others, use.date), paid = use.source!.amount
  const free = paid - others.uses.filter((u) => u.source?.id === use.source!.id).reduce((s, u) => s + u.amount, 0)
  const name = use.source!.name ?? t(`use_${use.category}`)
  return (
    <EntryDialog desktop={desktop} title={t(`use_${use.category}`)} editing url={`/api/v1/bonuses/uses/${use.id}`}
      wrong={{ amount: !(value > 0) ? t('amountPositive') : value > free ? t('linkTooBig', { amount: fmt(free) }) : value > available ? t('notEnough', { amount: fmt(available) }) : null }}
      body={() => ({ source_id: use.source!.id, amount_vnd: value })}
      text={{
        save: t('saveChanges'), saved: t('changed'), delete: t('unlink'), deleteConfirm: t('unlink'), deleted: t('unlinked'),
        deleteAsk: <><strong>{t('unlinkAsk', { name })}</strong><span>{t(use.category === 'debt' ? 'unlinkDebt' : 'unlinkTx', { amount: fmt(use.amount) })}</span></>,
      }}
      onClose={onClose} onSaved={onSaved}>
      {(f) => <>
        <div style={figureCard}>
          <FigureRow strong label={name} value={fmt(paid)} />
          <FigureRow label={t('useDate')} value={fmtIsoDate(use.date)} />
          <FigureRow label={t('source')} value={t('section')} />
        </div>
        <button type="button" className="cn-btn" style={{ justifySelf: 'start', minHeight: 44 }} onClick={onShow}>{t(use.category === 'debt' ? 'showDebt' : 'showTx')}</button>
        <Field id={f.id('amount')} label={t('partOf')}>
          <AmountInput {...f.input('amount')} value={amount} onChange={(v) => { setAmount(v); f.touch('amount') }} />
          {f.error('amount')}
        </Field>
        {value < paid && value > 0 && <p style={hintText}>{t('partRest', { amount: fmt(paid - value) })}</p>}
      </>}
    </EntryDialog>
  )
}
