import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import messages from '@/messages/vi.json'
import SavingsChallengeCard from '../SavingsChallengeCard'
import ChallengeTodayCard from '../ChallengeTodayCard'
import { challengeMonthState } from '@/lib/savingsChallenge'
import type { SavingsChallengeState } from '@/features/challenge/useSavingsChallenge'

// What the user actually sees — which is where the rules have to land.
//
// The database refuses a locked re-pricing and a future day, and the routes turn
// those into 409s. Neither is a good way for a person to find out. So the card
// has to express the same rules as SHAPE: no change-the-amount button once a day
// is ticked, a future cell that cannot be pressed, a closed month with no
// controls at all. These specs assert the rendered outcome, not the props that
// produced it.
//
// Rendered through the real Vietnamese message file rather than a mocked
// translator, so a key that never made it into messages/vi.json fails here
// instead of shipping as "challenge.stepOf".

const NOW = new Date('2026-09-16T00:30:00Z')  // the 16th, 07:30 in Vietnam

function stateFor({
  unitVnd = 1000 as number | null,
  // The row the server confirmed. Defaults to "the chosen step is confirmed";
  // pass false for the moment between pressing a step and the POST answering.
  confirmed = true,
  days = [] as number[],
  year = 2026,
  month = 9,
  loading = false,
  error = false,
  actions = {} as Partial<SavingsChallengeState>,
  now = NOW,
  startedAt = undefined as string | undefined,
} = {}): SavingsChallengeState {
  return {
    challenge: unitVnd === null || !confirmed
      ? null
      : { challenge_id: 'c-1', year, month, unit_vnd: unitVnd, created_at: startedAt },
    unitVnd,
    days,
    view: challengeMonthState({ year, month, unitVnd, checkedDays: days, now, startedAt }),
    loading,
    error,
    busy: false,
    reload: vi.fn(),
    start: vi.fn(async () => true),
    restep: vi.fn(async () => true),
    abandon: vi.fn(async () => true),
    toggleDay: vi.fn(async () => true),
    ...actions,
  }
}

const show = (state: SavingsChallengeState, year = 2026, month = 9) =>
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <SavingsChallengeCard year={year} month={month} state={state} />
    </NextIntlClientProvider>,
  )

const dayCell = (day: number) =>
  screen.getByRole('button', { name: new RegExp(`^Ngày ${day} —`) })

// The picker's cells are named by the step they set, so they are addressed here
// the same way the user finds them — by the amount, not by a position.
const stepButton = (unitVnd: number) =>
  screen.getByRole('button', { name: new RegExp(`^Mức ${unitVnd.toLocaleString('de-DE')}\u00a0₫ —`) })

const noStepButtons = () =>
  expect(screen.queryByRole('button', { name: /^Mức [\d.]+\u00a0₫/ })).not.toBeInTheDocument()

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('before a step is picked', () => {
  it('offers every step from 1,000 to 10,000, in thousands', () => {
    show(stateFor({ unitVnd: null }))
    // Ten choices, not three. 3,000 and 7,000 had no tier to stand on before —
    // reaching the middle of the range is the whole point of the change.
    expect(screen.getAllByRole('button', { name: /^Mức [\d.]+\u00a0₫/ })).toHaveLength(10)
    expect(stepButton(3000)).toBeInTheDocument()
    expect(stepButton(7000)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Mức 11\.000\u00a0₫ —/ })).not.toBeInTheDocument()
  })

  it('prices each step against THIS month, per month', () => {
    show(stateFor({ unitVnd: null, now: new Date('2026-09-01T00:30:00Z') }))
    // Picked on the 1st, September's 30 days make a step worth 465 of itself over
    // the month. The figure is a MONTHLY total — on its own it reads just as easily
    // as a daily amount, and the two differ by two orders of magnitude.
    expect(stepButton(1000)).toHaveAccessibleName('Mức 1.000\u00a0₫ — 465.000\u00a0₫ cả tháng')
    expect(stepButton(10000)).toHaveAccessibleName('Mức 10.000\u00a0₫ — 4.650.000\u00a0₫ cả tháng')
    // ...and the cell itself carries the total, compactly, so the comparison is
    // visible without opening anything.
    expect(stepButton(5000)).toHaveTextContent('/tháng')
    // That the total follows the calendar (31 days is 496 steps, not 465) is a
    // question for challengeTotalVnd, not for this card: the picker only ever
    // renders for the business month, so there is no second month to show it.
  })

  it('prices a step picked mid-month from today on', () => {
    show(stateFor({ unitVnd: null }))
    expect(stepButton(1000)).toHaveAccessibleName('Mức 1.000\u00a0₫ — 120.000\u00a0₫ từ ngày 16')
    expect(stepButton(1000)).toHaveTextContent('từ ngày 16')
  })

  it('challenge-step-explained', async () => {
    // Opened on the 1st: the step alone does not say what a day costs.
    const { unmount } = show(stateFor({ unitVnd: null, now: new Date('2026-09-01T00:30:00Z') }))
    expect(screen.getByText(/mỗi ngày sau giảm đúng một mức/)).toBeInTheDocument()
    expect(stepButton(1000)).toHaveTextContent('Ngày 1–3: 30 nghìn, 29 nghìn, 28 nghìn')
    expect(stepButton(5000)).toHaveTextContent('Ngày 1–3: 150 nghìn, 145 nghìn, 140 nghìn')
    // The button's name is its aria-label, so the example has to be described too.
    expect(stepButton(5000)).toHaveAccessibleDescription('Ngày 1–3: 150\u00a0nghìn, 145\u00a0nghìn, 140\u00a0nghìn')
    unmount()

    // Opened later, the first days are the user's own.
    const later = show(stateFor({ unitVnd: null }))
    expect(stepButton(1000)).toHaveTextContent('Ngày 16–18: 15 nghìn, 14 nghìn, 13 nghìn')
    later.unmount()
    show(stateFor({ unitVnd: null, now: new Date('2026-09-30T00:30:00Z') }))
    expect(stepButton(2000)).toHaveTextContent('Ngày 30: 2 nghìn')
  })

  it('says per-month on the running step’s own line too', () => {
    show(stateFor({ unitVnd: 5000 }))
    expect(screen.getByText('Mức 5.000 ₫ · 2.325.000 ₫/tháng')).toBeInTheDocument()
  })

  it('offers no picker for a month that has not begun', () => {
    // Starting next month early would create a challenge with no tickable day
    // in it — the card offers the pick when the month arrives, not before.
    show(stateFor({ unitVnd: null, month: 10 }), 2026, 10)
    noStepButtons()
  })

  it('starts the month at the step pressed', async () => {
    const state = stateFor({ unitVnd: null })
    show(state)
    await userEvent.click(stepButton(3000))
    expect(state.start).toHaveBeenCalledWith(3000)
  })

  it('offers no picker for a month that has already ended', () => {
    show(stateFor({ unitVnd: null, month: 8 }), 2026, 8)
    noStepButtons()
    expect(screen.getByText(/không chạy thử thách/i)).toBeInTheDocument()
  })
})

describe('the day grid', () => {
  it('runs backwards — the 1st asks the most, the last the least', () => {
    show(stateFor({ unitVnd: 1000 }))
    expect(dayCell(1)).toHaveAccessibleName('Ngày 1 — 30.000\u00a0₫')
    expect(dayCell(30)).toHaveAccessibleName('Ngày 30 — 1.000\u00a0₫')
    expect(screen.queryByRole('button', { name: /^Ngày 31 —/ })).not.toBeInTheDocument()
  })

  it('has one cell per real day of a 31-day month', () => {
    show(stateFor({ unitVnd: 1000, month: 10 }), 2026, 10)
    expect(dayCell(1)).toHaveAccessibleName('Ngày 1 — 31.000\u00a0₫')
    expect(dayCell(31)).toHaveAccessibleName('Ngày 31 — 1.000\u00a0₫')
  })

  it('ticks a day that has passed', async () => {
    const state = stateFor({ unitVnd: 1000 })
    show(state)
    await userEvent.click(dayCell(5))
    expect(state.toggleDay).toHaveBeenCalledWith(5)
  })

  it('will not let a day that has not arrived be pressed', async () => {
    const state = stateFor({ unitVnd: 1000 })
    show(state)
    expect(dayCell(17)).toBeDisabled()
    await userEvent.click(dayCell(17))
    expect(state.toggleDay).not.toHaveBeenCalled()
  })

  it('marks what has been set aside, and lets it be undone', async () => {
    const state = stateFor({ unitVnd: 1000, days: [3] })
    show(state)
    expect(dayCell(3)).toHaveAttribute('aria-pressed', 'true')
    expect(dayCell(4)).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(dayCell(3))
    expect(state.toggleDay).toHaveBeenCalledWith(3)
  })
})

describe('the running total', () => {
  it('adds up only the days that were ticked', () => {
    // 30,000 + 29,000 + 1,000
    show(stateFor({ unitVnd: 1000, days: [1, 2, 30] }))
    expect(screen.getByText('60.000 ₫')).toBeInTheDocument()
    expect(screen.getByText(/3\/30 ngày/)).toBeInTheDocument()
  })

  it('measures the shortfall against the days so far, not the whole month', () => {
    // Days 1–15 ask for 345,000; two days ticked is 59,000.
    show(stateFor({ unitVnd: 1000, days: [1, 2] }))
    expect(screen.getByText(/Đang thiếu 286\.000 ₫/)).toBeInTheDocument()
  })

  it('challenge-starts-from-join-day', () => {
    show(stateFor({ unitVnd: 1000, startedAt: NOW.toISOString() }))
    expect(screen.queryByText(/Đang thiếu/)).not.toBeInTheDocument()
    expect(screen.getByText('Đang theo kịp nhịp')).toBeInTheDocument()
    // The goal is the fifteen days left, not a month that was half over.
    expect(screen.getByText('trên 120.000 ₫ · 0/15 ngày')).toBeInTheDocument()
    expect(screen.getByText('Mức 1.000 ₫ · từ ngày 16')).toBeInTheDocument()
    // The days before it say what they are in words, and what ticking one does.
    expect(screen.getByText(/Nếu tick, số tiền và ngày đó được cộng thêm vào mục tiêu của tháng/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Ngày 15, trước khi bạn bắt đầu — để dành bổ sung/ })).toHaveTextContent(/^15.*bổ sung$/)
    expect(screen.getByRole('button', { name: /^Ngày 16[^0-9,]/ })).not.toHaveTextContent('bổ sung')
  })

  it('says so when nothing is owed', () => {
    const everyPastDay = Array.from({ length: 16 }, (_, i) => i + 1)
    show(stateFor({ unitVnd: 1000, days: everyPastDay }))
    expect(screen.getByText(/Đang theo kịp/)).toBeInTheDocument()
  })

  it('reports progress on the bar as well as in the text', () => {
    show(stateFor({ unitVnd: 1000, days: [1] }))
    // 30,000 of 465,000 — 6.45%, shown rounded.
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '6')
  })
})

describe('what the money is', () => {
  // The amount sits beside real balances, so the card itself has to say it is not one.
  it('challenge-is-a-tracker', () => {
    const { unmount } = show(stateFor({ unitVnd: 1000, days: [1, 2] }))
    expect(screen.getByText(/không được cộng vào tài sản/)).toBeInTheDocument()
    unmount()
    const picker = show(stateFor({ unitVnd: null }))
    expect(screen.getByText(/không được cộng vào tài sản/)).toBeInTheDocument()
    picker.unmount()
    // The Overview card too: that one sits right under the net worth.
    render(
      <NextIntlClientProvider locale="vi" messages={messages}>
        <ChallengeTodayCard state={stateFor({ unitVnd: 1000 })} />
      </NextIntlClientProvider>,
    )
    expect(screen.getByText(/không được cộng vào tài sản/)).toBeInTheDocument()
  })
})

describe('the lock', () => {
  it('offers a change of amount while nothing has been ticked', () => {
    show(stateFor({ unitVnd: 1000 }))
    expect(screen.getByRole('button', { name: 'Đổi mức' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Huỷ thử thách' })).toBeInTheDocument()
    expect(screen.queryByTestId('challenge-lock')).not.toBeInTheDocument()
  })

  it('takes the change away and says why once a day is ticked', () => {
    show(stateFor({ unitVnd: 1000, days: [2] }))
    expect(screen.queryByRole('button', { name: 'Đổi mức' })).not.toBeInTheDocument()
    expect(screen.getByTestId('challenge-lock')).toHaveTextContent('Đã khoá mức')
  })

  it('changes the amount through the picker it opens', async () => {
    const state = stateFor({ unitVnd: 1000 })
    show(state)
    await userEvent.click(screen.getByRole('button', { name: 'Đổi mức' }))
    await userEvent.click(stepButton(8000))
    expect(state.restep).toHaveBeenCalledWith(8000)
  })

  it('will not re-offer the step already running', async () => {
    show(stateFor({ unitVnd: 5000 }))
    await userEvent.click(screen.getByRole('button', { name: 'Đổi mức' }))
    expect(stepButton(5000)).toBeDisabled()
  })

  it('asks before abandoning the month', async () => {
    const state = stateFor({ unitVnd: 1000 })
    show(state)
    await userEvent.click(screen.getByRole('button', { name: 'Huỷ thử thách' }))
    expect(state.abandon).not.toHaveBeenCalled()

    const confirm = screen.getByRole('dialog', { name: 'Huỷ thử thách tháng này?' })
    await userEvent.click(within(confirm).getByRole('button', { name: 'Huỷ thử thách' }))
    expect(state.abandon).toHaveBeenCalled()
  })

  it('challenge-actions-wrap', () => {
    // The two buttons drop below the heading instead of squeezing it (#911).
    show(stateFor({ unitVnd: 1000, now: new Date('2026-09-01T00:30:00Z') }))
    const actions = screen.getByRole('button', { name: 'Đổi mức' }).parentElement!
    expect(actions).toContainElement(screen.getByRole('button', { name: 'Huỷ thử thách' }))
    expect(actions.parentElement).toHaveStyle({ flexWrap: 'wrap' })
    // An amount never leaves its ₫ on the line above.
    expect(screen.getByText(/^Mức/).textContent).toBe('Mức 1.000\u00a0₫ · 465.000\u00a0₫/tháng')
    expect(screen.getByText(/^trên/).textContent).toBe('trên 465.000\u00a0₫ · 0/30 ngày')
  })

  it('challenge-can-be-cancelled', async () => {
    // 30,000 + 29,000 already ticked: still cancellable, and told what goes.
    const state = stateFor({ unitVnd: 1000, days: [1, 2] })
    show(state)
    await userEvent.click(screen.getByRole('button', { name: 'Huỷ thử thách' }))
    let dialog = screen.getByRole('dialog', { name: 'Huỷ thử thách tháng này?' })
    expect(dialog).toHaveTextContent('2 ngày đã đánh dấu (59.000 ₫) sẽ bị xoá')

    // Backing out keeps everything.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Giữ nguyên' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(state.abandon).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Huỷ thử thách' }))
    dialog = screen.getByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Huỷ thử thách' }))
    expect(state.abandon).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('a month that has ended', () => {
  it('shows the history with nothing to press', () => {
    show(stateFor({ unitVnd: 1000, month: 8, days: [1, 2] }), 2026, 8)
    // August has 31 days, so day 1 was 31,000 and day 2 was 30,000.
    expect(screen.getByText('61.000 ₫')).toBeInTheDocument()
    expect(dayCell(1)).toBeDisabled()
    expect(dayCell(2)).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Đổi mức' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('challenge-lock')).not.toBeInTheDocument()
  })
})

describe('last month, during the grace days', () => {
  // 07:30 on 3 October in Vietnam — September is two days over.
  const GRACE = new Date('2026-10-03T00:30:00Z')

  it('lets every day be ticked or undone, and says until when', async () => {
    const state = stateFor({ unitVnd: 1000, days: [1], now: GRACE })
    show(state)
    expect(dayCell(30)).toBeEnabled()
    expect(dayCell(1)).toBeEnabled()
    expect(screen.getByText(/hết ngày 5\/10/)).toBeInTheDocument()
    // Terms stay closed: no re-price, no cancel.
    expect(screen.queryByRole('button', { name: 'Đổi mức' })).not.toBeInTheDocument()
    await userEvent.click(dayCell(30))
    expect(state.toggleDay).toHaveBeenCalledWith(30)
  })

  it('offers no picker for a month that never started', () => {
    show(stateFor({ unitVnd: null, now: GRACE }))
    noStepButtons()
  })
})

describe('when the month cannot be read', () => {
  it('says so and offers a retry instead of an empty picker', async () => {
    // The dangerous shape: a failed read rendering as "no challenge yet" would
    // invite the user to start a month that may already be running.
    const state = stateFor({ unitVnd: null, error: true })
    show(state)
    noStepButtons()
    await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    expect(state.reload).toHaveBeenCalled()
  })

  it('shows a placeholder while loading, not a picker', () => {
    show(stateFor({ unitVnd: null, loading: true }))
    expect(screen.getByTestId('challenge-skeleton')).toBeInTheDocument()
    noStepButtons()
  })
})

describe('pressing a step answers immediately', () => {
  // The stall this replaced: the card sat on the picker until the POST came
  // back, which on a slow connection reads as a dead button. The schedule is a
  // pure function of the step and the calendar, so it can be drawn at once —
  // only the row's id has to come from the server.
  it('draws the month from a step the server has not confirmed yet', () => {
    show(stateFor({ unitVnd: 5000, confirmed: false }))
    noStepButtons()
    expect(screen.getByText('Mức 5.000 ₫ · 2.325.000 ₫/tháng')).toBeInTheDocument()
    expect(dayCell(1)).toHaveAccessibleName('Ngày 1 — 150.000\u00a0₫')
  })

  it('will not let a day be ticked before the month has an id', async () => {
    // There is nothing to tick against yet, and a tick that raced the start
    // would have no challenge to name.
    const state = stateFor({ unitVnd: 5000, confirmed: false })
    show(state)
    expect(dayCell(5)).toBeDisabled()
    await userEvent.click(dayCell(5))
    expect(state.toggleDay).not.toHaveBeenCalled()
  })

  it('offers no re-price or cancel until the month is real', () => {
    show(stateFor({ unitVnd: 5000, confirmed: false }))
    expect(screen.queryByRole('button', { name: 'Đổi mức' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Huỷ thử thách' })).not.toBeInTheDocument()
  })
})

// On the plan page the challenge ends the screen: the figures, and the calendar behind a button.
describe('folded', () => {
  const folded = (state: SavingsChallengeState) => render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <SavingsChallengeCard year={2026} month={9} state={state} folded />
    </NextIntlClientProvider>,
  )

  it('shows the step, what is ticked, the progress and that it is only a tracker, then opens the calendar', async () => {
    folded(stateFor({ unitVnd: 1000, days: [1] }))
    expect(screen.getByText('Mức 1.000 ₫ · 465.000 ₫/tháng')).toBeInTheDocument()
    expect(screen.getByText('30.000 ₫')).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toBeInTheDocument()
    expect(screen.getByText(/không được cộng vào tài sản/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Ngày 1 —/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Huỷ thử thách' })).not.toBeInTheDocument()

    const open = screen.getByRole('button', { name: 'Mở lịch đánh dấu' })
    expect(open).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(open)
    expect(dayCell(1)).toHaveAttribute('aria-pressed', 'true')
    expect(dayCell(17)).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Thu gọn lịch' }))
    expect(screen.queryByRole('button', { name: /^Ngày 1 —/ })).not.toBeInTheDocument()
  })

  it('keeps the ten steps behind a button until one is wanted', async () => {
    folded(stateFor({ unitVnd: null }))
    noStepButtons()
    await userEvent.click(screen.getByRole('button', { name: 'Chọn mức' }))
    expect(stepButton(3000)).toBeInTheDocument()
  })
})
