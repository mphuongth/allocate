'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'

// Marks a history entry that sits right on top of the Overview, so closing the
// goal can step back onto it instead of adding or guessing one.
const FROM_OVERVIEW = 'goalFromOverview'

export type LinkedGoalTab = 'calculator' | 'history'
const TABS: Record<string, LinkedGoalTab | undefined> = { forecast: 'calculator', history: 'history' }

/**
 * The open goal, kept in the address: /dashboard?goal=<id> (#867).
 *
 * A query rather than a route of its own, so the Overview stays mounted under the
 * goal. Next keeps useSearchParams in step with the native history calls, and
 * those load nothing from the server.
 */
export function useGoalUrl() {
  const params = useSearchParams()
  const goalId = params.get('goal')
  // Asked for again while it is open, the tab has to come back to the front.
  const [asked, setAsked] = useState(0)

  const openGoal = useCallback((id: string, tab?: 'forecast') => {
    const url = `/dashboard?goal=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ''}`
    if (tab) setAsked((n) => n + 1)
    // Going from one goal to another replaces it: Back leads to the Overview. Read
    // off the address, which a double click has already changed.
    if (new URLSearchParams(window.location.search).has('goal')) {
      window.history.replaceState({ [FROM_OVERVIEW]: window.history.state?.[FROM_OVERVIEW] }, '', url)
    } else {
      window.history.pushState({ [FROM_OVERVIEW]: true }, '', url)
    }
  }, [])

  // history.back() lands later; a second call before then would leave the page.
  const closing = useRef(false)
  useEffect(() => { closing.current = false }, [goalId])
  const closeGoal = useCallback(() => {
    if (closing.current || !new URLSearchParams(window.location.search).has('goal')) return
    if (window.history.state?.[FROM_OVERVIEW]) {
      closing.current = true
      window.history.back()
    } else {
      window.history.replaceState(null, '', '/dashboard')
    }
  }, [])

  // The mobile sheet still needs its goal while it animates out, and a fresh state
  // on every opening: the browser's Back closes it with its own dialogs still open.
  const [sheet, setSheet] = useState({ urlGoalId: goalId, goalId, opening: 0 })
  if (sheet.urlGoalId !== goalId) {
    setSheet({ urlGoalId: goalId, goalId: goalId ?? sheet.goalId, opening: sheet.opening + (goalId ? 1 : 0) })
  }

  /** The tab to open on, and a key that changes each time it is asked for. */
  const goalTab = TABS[params.get('tab') ?? '']
  return { goalId, goalTab, goalTabKey: goalTab ? asked : 0, openGoal, closeGoal, sheetGoalId: sheet.goalId, sheetKey: sheet.opening }
}
