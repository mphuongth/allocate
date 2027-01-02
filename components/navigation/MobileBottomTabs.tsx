'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ArrowLeftRight, Calendar, TrendingUp, Settings, Plus } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useMaturingDepositsCount } from './useMaturingDepositsCount'

function MountainsIcon({ size = 22, strokeWidth = 1.75 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"
      style={{ display: 'block', flexShrink: 0 }}>
      <path d="M3 19h18l-6-9-3 4-2-3z" />
      <circle cx="8" cy="7" r="1.5" />
    </svg>
  )
}

type TabDef = {
  href: string
  key: 'dashboard' | 'planning' | 'funds' | 'settings'
  renderIcon: (active: boolean) => React.ReactNode
}

const TABS: TabDef[] = [
  {
    href: '/dashboard',
    key: 'dashboard',
    renderIcon: (active) => <MountainsIcon size={22} strokeWidth={active ? 2.2 : 1.6} />,
  },
  {
    href: '/planning',
    key: 'planning',
    renderIcon: (active) => <Calendar size={22} strokeWidth={active ? 2.2 : 1.6} />,
  },
  {
    href: '/funds',
    key: 'funds',
    renderIcon: (active) => <TrendingUp size={22} strokeWidth={active ? 2.2 : 1.6} />,
  },
  {
    href: '/settings',
    key: 'settings',
    renderIcon: (active) => <Settings size={22} strokeWidth={active ? 2.2 : 1.6} />,
  },
]

export default function MobileBottomTabs({ onAdd, onTransactions }: { onAdd: () => void; onTransactions: () => void }) {
  const pathname = usePathname()
  const t = useTranslations('nav')
  const maturingCount = useMaturingDepositsCount()

  const renderTab = ({ href, key, renderIcon }: TabDef) => {
    const isActive = pathname.startsWith(href)
    const badge = key === 'dashboard' && maturingCount > 0 ? maturingCount : 0
    return (
      <Link
        key={href}
        href={href}
        className="relative flex flex-col items-center gap-0.5 py-2 rounded-xl transition-colors"
        style={{ color: isActive ? 'var(--c-navy)' : 'var(--c-muted)' }}
      >
        {badge > 0 && (
          <span
            data-testid="nav-maturity-badge"
            aria-label={`${badge} ${t('dashboard')}`}
            style={{
              position: 'absolute', top: 2, right: '50%', marginRight: -18,
              minWidth: 16, height: 16, padding: '0 4px', borderRadius: 999,
              background: 'var(--c-warn-fill)', color: '#fff', fontSize: 9.5, fontWeight: 700,
              display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1,
            }}
          >
            {badge}
          </span>
        )}
        {renderIcon(isActive)}
        <span data-label style={{ fontSize: 11, fontWeight: isActive ? 600 : 500, lineHeight: 1.1, textAlign: 'center', textWrap: 'balance' }}>
          {t(key)}
        </span>
      </Link>
    )
  }

  return (
    <nav
      className="tab-bar-lift fixed bottom-0 left-0 right-0 z-40 md:hidden"
      style={{
        background: 'var(--c-tab-bg)',
        backdropFilter: 'saturate(140%) blur(16px)',
        WebkitBackdropFilter: 'saturate(140%) blur(16px)',
        borderTop: '1px solid var(--c-line)',
      }}
    >
      {/* 2 tabs · add · 3 tabs. The add action lives in the fixed nav (not a
          floating FAB) so it's consistent on every page and can never cover the
          Overview "Cần xử lý" card's action button (#447 follow-up).
          The + stands 12px above the bar and no more: half of it did, and it sat on
          whatever button the page had there. The empty third grid cell is as wide as
          the +, so it covers no tab either. Two tabs on the left get the
          same total width as three on the right, so the + is mid-screen; the
          three share theirs by label length, so "Quỹ đầu tư" stays on one line from
          375px up. Below that the rows use their own columns and it takes two. Every
          tab is at least 44px wide, and labels sit a little tighter under 410px so
          that neighbours never touch.
          px-2 and .tab-bar-lift keep the outer labels out of an iPhone's rounded
          corners, which cut the end off "Cài đặt". */}
      <button
        onClick={onAdd}
        aria-label={t('addTransaction')}
        className="absolute flex items-center justify-center"
        style={{
          left: '50%', top: -12, transform: 'translateX(-50%)',
          width: 48, height: 48, borderRadius: 24,
          background: 'var(--c-btn-primary)', color: 'var(--c-btn-ink)', border: '3px solid var(--c-tab-bg)',
          boxShadow: '0 6px 16px rgba(18, 43, 69, 0.30)',
          cursor: 'pointer', zIndex: 1,
        }}
      >
        <Plus size={24} strokeWidth={2.4} />
      </button>
      <div
        data-testid="nav-tab-row"
        className="grid items-start py-1.5 min-[360px]:px-1 min-[375px]:px-2 max-[374px]:![grid-template-columns:76px_76px_48px_58px_48px_46px] max-[359px]:![grid-template-columns:68px_68px_48px_46px_46px_44px] max-[409px]:[&_[data-label]]:tracking-[-0.03em]"
        style={{ gridTemplateColumns: '3fr 3fr 48px 1.98fr 2.32fr 1.7fr' }}
      >
        {TABS.slice(0, 1).map(renderTab)}
        <button
          type="button"
          data-testid="nav-transactions-mobile"
          aria-haspopup="dialog"
          onClick={onTransactions}
          className="relative flex flex-col items-center gap-0.5 py-2 rounded-xl"
          style={{ color: 'var(--c-muted)', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}
        >
          <ArrowLeftRight size={22} strokeWidth={1.6} />
          <span data-label style={{ fontSize: 11, fontWeight: 500, lineHeight: 1.1, textAlign: 'center' }}>{t('transactions')}</span>
        </button>
        <div aria-hidden />
        {TABS.slice(1).map(renderTab)}
      </div>
    </nav>
  )
}
