import { challengeMonthState } from '@/lib/savingsChallenge'
import type { SavingsChallengeState } from './useSavingsChallenge'

// What the challenge card showed last time, per month. Only used to reserve the
// card's space while the real answer loads — never shown as figures.
// The prefix is cleared with the account's other snapshots (lib/clientCache).
const key = (year: number, month: number) => `savingsChallengeSeen_${year}_${month}`

type Seen = Pick<SavingsChallengeState, 'challenge' | 'days' | 'view'>

export function rememberChallenge(year: number, month: number, seen: Seen): void {
  try { localStorage.setItem(key(year, month), JSON.stringify(seen)) } catch {}
}

const noop = async () => false

/**
 * The state the card will most likely settle in. A month never seen here is
 * assumed to have a challenge: space left empty for one visit is better than a
 * page that moves under the finger.
 */
export function expectedChallenge(year: number, month: number): SavingsChallengeState {
  let seen: Seen | null = null
  try { seen = JSON.parse(localStorage.getItem(key(year, month)) ?? 'null') } catch {}

  const challenge = seen ? seen.challenge : { challenge_id: '', year, month, unit_vnd: 1000 }
  const unitVnd = challenge?.unit_vnd ?? null
  const days = seen?.days ?? []
  return {
    challenge,
    unitVnd,
    days,
    view: {
      ...challengeMonthState({ year, month, unitVnd, checkedDays: days }),
      ...seen?.view,
      canTick: () => false,
    },
    loading: false,
    error: false,
    busy: false,
    reload: () => {},
    start: noop,
    restep: noop,
    abandon: noop,
    toggleDay: noop,
  }
}
