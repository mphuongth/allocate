import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { NextIntlClientProvider } from 'next-intl'
import messages from '@/messages/vi.json'
import ChallengeSlot from '../ChallengeSlot'
import SavingsChallengeCard from '../SavingsChallengeCard'
import { expectedChallenge, rememberChallenge } from '@/features/challenge/lastSeenChallenge'
import type { SavingsChallengeState } from '@/features/challenge/useSavingsChallenge'

// The month view's use of the slot. The Overview's silent card is covered with
// the page it sits on (app/assets/__tests__/DashboardClient.test.tsx).

const YEAR = 2026
const MONTH = 9

const slot = (state: SavingsChallengeState) => (
  <NextIntlClientProvider locale="vi" messages={messages}>
    <ChallengeSlot year={YEAR} month={MONTH} state={state}>
      {(s) => <SavingsChallengeCard year={YEAR} month={MONTH} state={s} />}
    </ChallengeSlot>
  </NextIntlClientProvider>
)

const running = () => expectedChallenge(YEAR, MONTH)
const none = (): SavingsChallengeState => ({ ...running(), challenge: null, unitVnd: null })
const loading = (): SavingsChallengeState => ({ ...none(), loading: true })
const reserved = () => screen.queryByTestId('challenge-reserved')

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-09-16T00:30:00Z') })
})
afterEach(() => { vi.useRealTimers() })

describe('ChallengeSlot around the month view', () => {
  it('holds the day grid’s height while loading, then gives way to the card', () => {
    const { rerender } = render(slot(loading()))
    expect(reserved()!.querySelectorAll('button[aria-pressed]')).toHaveLength(30)
    // Out of reach and unannounced: only the card itself can be used.
    expect(screen.queryAllByRole('button', { hidden: false })).toHaveLength(0)

    rerender(slot(running()))
    expect(reserved()).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { pressed: false })).toHaveLength(30)
  })

  it('holds the step picker’s height for a month last seen without a challenge', () => {
    rememberChallenge(YEAR, MONTH, none())
    const { rerender, container } = render(slot(loading()))
    const held = reserved()!.firstElementChild!.textContent
    rerender(slot(none()))
    expect(reserved()).not.toBeInTheDocument()
    expect(container.textContent).toBe(held)
  })

  it('hydrates without a mismatch when the browser remembers a month the server cannot', async () => {
    rememberChallenge(YEAR, MONTH, running())
    const container = document.createElement('div')
    document.body.append(container)
    container.innerHTML = renderToString(slot(loading()))
    const onRecoverableError = vi.fn()
    let root!: ReturnType<typeof hydrateRoot>
    await act(async () => { root = hydrateRoot(container, slot(loading()), { onRecoverableError }) })
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(reserved()).toBeInTheDocument()
    await act(async () => { root.unmount() })
    container.remove()
  })
})
