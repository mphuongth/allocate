'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { BarChart3, CalendarDays, Target, Wallet, Shield, ChevronRight } from 'lucide-react'

import { businessYearMonth } from '@/lib/dates'
import AssetKindPicker, { type AssetKind } from './AssetKindPicker'
import { MonthPlanLink, useMonthIncome } from './MonthPlanCard'

// First-run onboarding shown when the account has no goals / funds / insurance.
// Migrated off the legacy raw-Tailwind-indigo + emoji markup to Cairn design
// tokens + lucide icons so it matches the rest of the app (#363 review #1).
// The goal/insurance actions open the in-page sheets (onAddGoal/onAddInsurance)
// instead of bouncing the user to /settings; only the fund action navigates,
// to the real fund library page.

const cardStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 14,
  width: '100%',
  textAlign: 'left',
  background: 'var(--c-card)',
  border: '1px solid var(--c-line)',
  borderRadius: 12,
  padding: '14px 18px',
  boxShadow: 'var(--shadow-card)',
  cursor: 'pointer',
  fontFamily: 'inherit',
  color: 'inherit',
  textDecoration: 'none',
  transition: 'box-shadow 120ms, border-color 120ms',
}

// Inline styles can't use :hover, so lift the card imperatively on hover — same
// pattern as DesktopGoalCard, for visual consistency with the goal cards.
function cardHoverIn(e: React.MouseEvent<HTMLElement>) {
  e.currentTarget.style.boxShadow = 'var(--shadow-pop)'
  e.currentTarget.style.borderColor = 'var(--c-line-strong)'
}
function cardHoverOut(e: React.MouseEvent<HTMLElement>) {
  e.currentTarget.style.boxShadow = 'var(--shadow-card)'
  e.currentTarget.style.borderColor = 'var(--c-line)'
}

const iconBox: React.CSSProperties = {
  width: 40,
  height: 40,
  borderRadius: 10,
  flexShrink: 0,
  background: 'var(--c-navy-tint)',
  color: 'var(--c-navy)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
}

function ActionRow({ Icon, title, desc }: { Icon: typeof Target; title: string; desc: string }) {
  return (
    <>
      <span style={iconBox}><Icon size={20} strokeWidth={1.75} /></span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontWeight: 600, fontSize: 14, color: 'var(--c-ink)' }}>{title}</span>
        <span style={{ display: 'block', fontSize: 12, color: 'var(--c-muted)', marginTop: 2 }}>{desc}</span>
      </span>
      <ChevronRight size={18} color="var(--c-muted-2)" style={{ flexShrink: 0 }} />
    </>
  )
}

export function OverviewEmptyState({ refreshKey, onAddGoal, onAddAsset, onAddInsurance }: { refreshKey?: number; onAddGoal: () => void; onAddAsset: (kind: AssetKind) => void; onAddInsurance: () => void }) {
  const t = useTranslations('dashboard')
  const [picking, setPicking] = useState(false)
  // A planned month is a start made already: say so rather than begin again.
  const income = useMonthIncome(refreshKey)
  const planned = typeof income === 'number'

  return (
    <div className="py-4 md:py-16" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingInline: 16 }}>
      {/* Hero icon */}
      <div className="hidden md:flex" style={{ width: 80, height: 80, borderRadius: 20, background: 'var(--c-navy-tint)', color: 'var(--c-navy)', alignItems: 'center', justifyContent: 'center', marginBottom: 24 }}>
        <BarChart3 size={36} strokeWidth={1.5} />
      </div>

      {/* Title & description */}
      <h2 style={{ fontSize: 24, fontWeight: 700, color: 'var(--c-ink)', margin: '0 0 8px', textAlign: 'center' }}>{t(planned ? 'emptyHasPlan' : 'empty')}</h2>
      <p className="mb-5 md:mb-10" style={{ color: 'var(--c-muted)', textAlign: 'center', maxWidth: 360, lineHeight: 1.5 }}>{t(planned ? 'emptyHasPlanDesc' : 'emptyDesc')}</p>

      {/* The three things people come for, in the user's words. */}
      <div style={{ width: '100%', maxWidth: 420, display: 'grid', gap: 12, marginBottom: 20 }}>
        {planned && <MonthPlanLink salary={income} {...businessYearMonth()} />}
        <button type="button" onClick={onAddGoal} style={cardStyle} onMouseEnter={cardHoverIn} onMouseLeave={cardHoverOut}>
          <ActionRow Icon={Target} title={t('addGoal')} desc={t('addGoalDesc')} />
        </button>
        <button type="button" data-testid="empty-record-asset" aria-expanded={picking} onClick={() => setPicking(!picking)} style={cardStyle} onMouseEnter={cardHoverIn} onMouseLeave={cardHoverOut}>
          <ActionRow Icon={Wallet} title={t('emptyRecordAsset')} desc={t('emptyRecordAssetDesc')} />
        </button>
        {picking && <AssetKindPicker label={t('emptyPickAsset')} onPick={onAddAsset} />}
        {!planned && <a href="/planning" data-testid="empty-plan-month" style={cardStyle} onMouseEnter={cardHoverIn} onMouseLeave={cardHoverOut}>
          <ActionRow Icon={CalendarDays} title={t('emptyPlanMonth')} desc={t('emptyPlanMonthDesc')} />
        </a>}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginBottom: 28 }}>
        <a href="/funds" className="cn-btn ghost" style={{ textDecoration: 'none', minHeight: 44 }}><Wallet size={15} /> {t('addFund')}</a>
        <button type="button" onClick={onAddInsurance} className="cn-btn ghost" style={{ minHeight: 44 }}><Shield size={15} /> {t('addInsurance')}</button>
      </div>

      {/* Divider + Settings link */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', maxWidth: 420, marginBottom: 20 }}>
        <div style={{ flex: 1, height: 1, background: 'var(--c-line)' }} />
        <span style={{ fontSize: 12, color: 'var(--c-muted)', whiteSpace: 'nowrap' }}>{t('orManage')}</span>
        <div style={{ flex: 1, height: 1, background: 'var(--c-line)' }} />
      </div>
      <a
        href="/settings"
        style={{ padding: '10px 24px', background: 'var(--c-btn-primary)', color: 'var(--c-btn-ink)', fontSize: 14, fontWeight: 600, borderRadius: 10, textDecoration: 'none' }}
      >
        {t('settingsLink')}
      </a>
    </div>
  )
}
