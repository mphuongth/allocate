'use client'

import { createContext, useContext, useEffect, useState, useCallback } from 'react'

interface MobileTopBarOpts {
  title: string
  subtitle?: string
  trailing?: React.ReactNode
  dense?: boolean
}

interface NavigationContextValue {
  sidebarOpen: boolean
  setSidebarOpen: (open: boolean) => void
  sidebarCollapsed: boolean
  setSidebarCollapsed: (collapsed: boolean) => void
  userName: string
  setUserName: (name: string) => void
  mobileTopBar: MobileTopBarOpts
  setMobileTopBar: (opts: MobileTopBarOpts) => void
  // The add-transaction sheet's open flag. The mobile bottom tabs' centre "+"
  // opens it, but the sheet itself is a dashboard component rendered by the
  // route group — this layout is shared chrome and may not import one (#600).
  addTransactionOpen: boolean
  openAddTransaction: () => void
  closeAddTransaction: () => void
  // The transaction list the menu's "Transactions" opens, laid out for the menu
  // it was opened from. Rendered by the route group, like the sheet above.
  transactionsOpen: boolean
  transactionsView: 'desktop' | 'mobile'
  openTransactions: (view: 'desktop' | 'mobile') => void
  closeTransactions: () => void
}

const NavigationContext = createContext<NavigationContextValue>({
  sidebarOpen: false,
  setSidebarOpen: () => {},
  sidebarCollapsed: false,
  setSidebarCollapsed: () => {},
  userName: '',
  setUserName: () => {},
  mobileTopBar: { title: '' },
  setMobileTopBar: () => {},
  addTransactionOpen: false,
  openAddTransaction: () => {},
  closeAddTransaction: () => {},
  transactionsOpen: false,
  transactionsView: 'mobile',
  openTransactions: () => {},
  closeTransactions: () => {},
})

export function NavigationProvider({ children, userName: initialUserName }: { children: React.ReactNode; userName: string }) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [userName, setUserName] = useState(initialUserName)
  const [mobileTopBar, setMobileTopBarState] = useState<MobileTopBarOpts>({ title: '' })
  const [addTransactionOpen, setAddTransactionOpen] = useState(false)
  const [transactionsOpen, setTransactionsOpen] = useState(false)
  // Kept after closing: the sheet is still on screen for its exit animation.
  const [transactionsView, setTransactionsView] = useState<'desktop' | 'mobile'>('mobile')

  // Re-sync from server-provided value when the underlying prop changes
  // (e.g. after a router.refresh that brings fresh user metadata down).
  useEffect(() => {
    setUserName(initialUserName)
  }, [initialUserName])

  const setMobileTopBar = useCallback((opts: MobileTopBarOpts) => {
    setMobileTopBarState(opts)
  }, [])

  const openAddTransaction = useCallback(() => setAddTransactionOpen(true), [])
  const closeAddTransaction = useCallback(() => setAddTransactionOpen(false), [])
  const closeTransactions = useCallback(() => setTransactionsOpen(false), [])
  const openTransactions = useCallback((view: 'desktop' | 'mobile') => {
    setTransactionsView(view)
    setTransactionsOpen(true)
  }, [])

  return (
    <NavigationContext.Provider value={{
      sidebarOpen, setSidebarOpen,
      sidebarCollapsed, setSidebarCollapsed,
      userName, setUserName,
      mobileTopBar, setMobileTopBar,
      addTransactionOpen, openAddTransaction, closeAddTransaction,
      transactionsOpen, transactionsView, openTransactions, closeTransactions,
    }}>
      {children}
    </NavigationContext.Provider>
  )
}

export function useNavigation() {
  return useContext(NavigationContext)
}
