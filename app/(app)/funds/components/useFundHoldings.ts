'use client'

import { useEffect, useState } from 'react'
import { loadOverview, onOverviewChanged } from '@/features/dashboard/overviewData'
import { fundHoldings } from '@/features/funds/holdings'

export type HoldingsState = ReturnType<typeof fundHoldings> | 'loading' | 'error'

/** What is held of each fund, read again when `priceKey` moves or something is saved over the page. */
export function useFundHoldings(priceKey: string): HoldingsState {
  const [state, setState] = useState<HoldingsState>('loading')
  const [saves, setSaves] = useState(0)
  useEffect(() => onOverviewChanged(() => setSaves((n) => n + 1)), [])
  useEffect(() => {
    let current = true
    loadOverview({ getCache: () => null, setCache: () => {} }).then(({ data }) => {
      if (current) setState((was) => (data ? fundHoldings(data) : typeof was === 'object' ? was : 'error'))
    })
    return () => { current = false }
  }, [priceKey, saves])
  return state
}
