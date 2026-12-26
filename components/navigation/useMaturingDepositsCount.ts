'use client'

import { useEffect, useRef, useState } from 'react'
import { MATURING_COUNT_EVENT } from '@/lib/maturity'
import { attentionItems } from '@/features/dashboard/attention'
import type { DashboardData } from '@/features/dashboard/contracts'

// How many things need the user's attention — drives the nav badge so they see it
// from any page. The dashboard's live event is authoritative when mounted; a
// one-time overview fetch is the fallback for pages where it isn't. Both count the
// "Cần xử lý" card's own items. Fails silent → 0 so the badge hides on error.
export function useMaturingDepositsCount(): number {
  const [count, setCount] = useState<number | null>(null)
  // Once a live dashboard event arrives it is the source of truth; don't let a
  // slower fallback fetch overwrite it with a staler number.
  const liveRef = useRef(false)

  useEffect(() => {
    let cancelled = false

    const onLiveCount = (e: Event) => {
      liveRef.current = true
      setCount((e as CustomEvent<number>).detail)
    }
    window.addEventListener(MATURING_COUNT_EVENT, onLiveCount)

    fetch('/api/v1/dashboard/overview', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: DashboardData | null) => {
        if (cancelled || liveRef.current || !data) return
        // The dashboard's own list, less this month's plan: that takes another read,
        // and the dashboard sends the full count as soon as it is open.
        setCount(attentionItems(data, null, false).length)
      })
      .catch(() => {})

    return () => {
      cancelled = true
      window.removeEventListener(MATURING_COUNT_EVENT, onLiveCount)
    }
  }, [])

  return count ?? 0
}
