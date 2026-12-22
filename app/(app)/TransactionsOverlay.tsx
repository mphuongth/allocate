'use client'

import { useLocale } from 'next-intl'
import { useNavigation } from '@/components/navigation/NavigationContext'
import TransactionLedgerSheet from '@/app/assets/components/TransactionLedgerSheet'
import { notifyOverviewChanged } from '@/features/dashboard/overviewData'

/** The transaction list the menu opens, on any page (#862). See AddTransactionOverlay for why it lives here. */
export default function TransactionsOverlay() {
  const { transactionsOpen, transactionsView, closeTransactions } = useNavigation()
  return (
    <TransactionLedgerSheet
      open={transactionsOpen}
      desktop={transactionsView === 'desktop'}
      locale={useLocale()}
      onClose={closeTransactions}
      onChanged={notifyOverviewChanged}
    />
  )
}
