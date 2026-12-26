'use client'

import { useEffect, useState } from 'react'

export interface SupportedFund { code: string; nav: number; name?: string; type?: 'equity' | 'debt' | 'balanced' }

/** The funds the price source knows, loaded while `enabled`. `null` while loading; `failed` means type it in instead. */
export function useSupportedFunds(enabled: boolean): { funds: SupportedFund[] | null; failed: boolean } {
  const [funds, setFunds] = useState<SupportedFund[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!enabled) return
    let current = true
    fetch('/api/funds/supported')
      .then((r) => { if (!r.ok) throw new Error('load failed'); return r.json() })
      .then(({ funds: list }) => {
        if (!Array.isArray(list) || list.length === 0) throw new Error('nothing to pick from')
        if (current) { setFunds(list); setFailed(false) }
      })
      .catch(() => { if (current) setFailed(true) })
    return () => { current = false }
  }, [enabled])

  return { funds, failed }
}
