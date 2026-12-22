'use client'

import { useState, type ReactNode } from 'react'
import { useHydrated } from '@/lib/useHydrated'
import { expectedChallenge } from '@/features/challenge/lastSeenChallenge'
import type { SavingsChallengeState } from '@/features/challenge/useSavingsChallenge'

/**
 * Holds the challenge card's space while the month loads, so what is below it
 * never moves (#868). The height comes from an invisible copy of the card, which
 * follows the real one through wrapping, fonts and redesigns.
 *
 * If the month turns out to have no challenge, the space stays until the page is
 * left: closing it would move the page too. The next visit knows not to open it.
 */
export default function ChallengeSlot({ year, month, state, skeleton, children }: {
  year: number
  month: number
  state: SavingsChallengeState
  /** Shown while loading by a card that is otherwise silent until then. */
  skeleton?: ReactNode
  children: (state: SavingsChallengeState) => ReactNode
}) {
  const hydrated = useHydrated()
  // Read once: the settled month overwrites what was remembered.
  const [expected, setExpected] = useState(() =>
    hydrated && state.loading ? expectedChallenge(year, month) : null)
  // A card that is always on screen may start loading later (hydration, a month
  // change). A silent one reserves on arrival only: a re-read after a failure
  // must not open a gap in a page already on screen.
  if (skeleton === undefined && !expected && hydrated && state.loading) {
    setExpected(expectedChallenge(year, month))
  }

  const fits = !state.loading && (state.unitVnd !== null || expected?.unitVnd === null)
  const silent = skeleton !== undefined && expected?.unitVnd === null
  if (!expected || fits || silent) return <>{children(state)}</>

  const showSkeleton = state.loading && skeleton !== undefined
  return (
    <div
      data-testid="challenge-reserved"
      style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', alignItems: showSkeleton ? 'stretch' : 'start' }}
    >
      <div inert aria-hidden="true" style={{ gridArea: '1 / 1', visibility: 'hidden' }}>{children(expected)}</div>
      <div style={{ gridArea: '1 / 1', display: 'grid' }}>{showSkeleton ? skeleton : children(state)}</div>
    </div>
  )
}
