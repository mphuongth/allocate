'use client'

import { usePathname } from 'next/navigation'
import { NavigationProvider, useNavigation } from '../navigation/NavigationContext'
import Sidebar from '../navigation/Sidebar'
import Header from '../navigation/Header'
import MobileBottomTabs from '../navigation/MobileBottomTabs'
import MobileTopBar from '../navigation/MobileTopBar'
import DemoBanner from '@/components/layout/DemoBanner'
import OfflineBanner from '@/components/layout/OfflineBanner'
import CacheOwnerAnnouncer from '@/components/layout/CacheOwnerAnnouncer'
import SessionExpiredGate from '@/components/layout/SessionExpiredGate'
import IosEdgeBand from '@/components/layout/IosEdgeBand'
import { useMainScroll } from '@/components/layout/useMainScroll'

function getInitials(email: string): string {
  const parts = email.split('@')[0].split(/[._-]/)
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')
    .slice(0, 2) || email[0]?.toUpperCase() || 'U'
}

function getDisplayName(email: string): string {
  const localPart = email.split('@')[0]
  const firstName = localPart.split(/[._-]/)[0]
  return firstName.charAt(0).toUpperCase() + firstName.slice(1)
}

// Pages that provide their own desktop top bar and don't need the shared Header.
// Checked synchronously via usePathname so there is no flash on hard refresh.
const PAGES_WITH_OWN_HEADER = new Set(['/dashboard', '/planning', '/funds', '/settings'])

// Pages that manage their own full-height desktop layout (no <main> padding/scroll on md+).
const PAGES_WITH_FULL_HEIGHT_DESKTOP = new Set(['/dashboard', '/planning', '/funds', '/settings'])

function AuthenticatedLayoutInner({ children, email, initials, overlays }: { children: React.ReactNode; email: string; initials: string; overlays?: React.ReactNode }) {
  const { mobileTopBar, openAddTransaction, openTransactions } = useNavigation()
  const pathname = usePathname()
  const mainRef = useMainScroll(pathname)
  const hideDesktopHeader = PAGES_WITH_OWN_HEADER.has(pathname)
  const isFullHeightDesktop = PAGES_WITH_FULL_HEIGHT_DESKTOP.has(pathname)

  return (
    <div className="flex h-screen bg-canvas overflow-hidden">
      <IosEdgeBand />
      {/* Sidebar (tablet + desktop only) */}
      <div className="hidden md:flex shrink-0">
        <Sidebar email={email} initials={initials} />
      </div>

      {/* Main area */}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        {/* Desktop header — hidden for pages that provide their own DTopBar */}
        {!hideDesktopHeader && (
          <div className="hidden md:block">
            <Header />
          </div>
        )}
        {/* Mobile top bar — lives outside <main> so it never scrolls away */}
        {mobileTopBar.title && (
          <div className="md:hidden">
            <MobileTopBar
              title={mobileTopBar.title}
              subtitle={mobileTopBar.subtitle}
              trailing={mobileTopBar.trailing}
              dense={mobileTopBar.dense}
            />
          </div>
        )}
        <OfflineBanner />
        <DemoBanner email={email} />
        <main ref={mainRef} className={`flex-1 overflow-y-auto px-4 py-4 pb-[calc(112px+var(--tab-lift))] md:pb-4${isFullHeightDesktop ? ' md:p-0 md:overflow-hidden md:flex md:flex-col' : ' md:px-6'}`}>
          {children}
        </main>
      </div>

      {/* Mobile bottom tab navigation — the center + is the add-transaction action */}
      <MobileBottomTabs onAdd={openAddTransaction} onTransactions={() => openTransactions('mobile')} />

      {/* Screen-owned overlays the whole app shell shows — the add-transaction
          sheet and the transaction list, passed down by the route group. They render
          here so they sit above the tab bar, but the layout doesn't know what
          they are: it is shared chrome and must not import a screen (#600). */}
      {overlays}
    </div>
  )
}

export default function AuthenticatedLayout({ children, userId, email, displayName, overlays }: { children: React.ReactNode; userId: string; email: string; displayName?: string; overlays?: React.ReactNode }) {
  const initials = getInitials(email)
  const userName = displayName || getDisplayName(email)

  return (
    <NavigationProvider userName={userName}>
      <CacheOwnerAnnouncer userId={userId} />
      {/* Session expiry is answered in one place, for every tab and every fetch. */}
      <SessionExpiredGate />
      <AuthenticatedLayoutInner email={email} initials={initials} overlays={overlays}>
        {children}
      </AuthenticatedLayoutInner>
    </NavigationProvider>
  )
}
