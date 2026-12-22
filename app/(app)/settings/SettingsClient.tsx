'use client'

import MobileSettingsView from './components/MobileSettingsView'
import DesktopSettingsView from './components/DesktopSettingsView'
import type { SettingsViewProps } from '@/features/settings/settingsOptions'

// Settings is now a pure preferences surface. Goals, insurance, fixed expenses
// and investment transactions are all managed from the dashboard / plan pages;
// their legacy Settings tabs have been removed (transactions → dashboard
// "Recent activity → View all").
export default function SettingsClient(props: SettingsViewProps) {
  return (
    <>
      {/* Mobile redesign view */}
      <MobileSettingsView {...props} />
      {/* Desktop preferences view */}
      <DesktopSettingsView {...props} />
    </>
  )
}
