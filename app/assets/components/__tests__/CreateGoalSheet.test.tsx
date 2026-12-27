import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CreateGoalSheet } from '../CreateGoalSheet'
import { addMonths, todayIso } from '@/lib/dates'

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k, useLocale: () => 'vi' }))
const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: toastError } }))

const ymFromNow = (n: number) => addMonths(todayIso(), n).slice(0, 7)

describe('CreateGoalSheet — goal-deadline-in-past (#825)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({}) }))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => { vi.unstubAllGlobals() })

  async function fill(ym: string) {
    const { container } = render(<CreateGoalSheet open onClose={vi.fn()} onSuccess={vi.fn()} desktop />)
    await userEvent.type(screen.getByPlaceholderText('namePlaceholderSheet'), 'House')
    await userEvent.type(screen.getByLabelText('targetLabelSheet'), '100000000')
    fireEvent.change(container.querySelector('input[type="month"]')!, { target: { value: ym } })
  }

  it('says the deadline has passed, sends nothing and offers no monthly amount', async () => {
    await fill(ymFromNow(-1))
    expect(screen.queryByTestId('save-per-month')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'createBtn' }))
    expect(screen.getByText('targetDatePast')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('accepts the current month', async () => {
    await fill(ymFromNow(0))
    expect(screen.getByTestId('save-per-month')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'createBtn' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
  })
})

describe('CreateGoalSheet — the monthly amount as a line of the plan (#842)', () => {
  const GOAL = '/api/v1/savings-goals'
  const RECURRING = '/api/v1/recurring-savings'
  type Reply = { ok: boolean; json: () => Promise<unknown> }
  const reply = (body: unknown, ok = true): Reply => ({ ok, json: async () => body })

  /** Every POST the form made, as [url, body]. */
  function stubApi(recurringPosts: (() => Reply)[], listed: { goal_id: string }[] = []) {
    const posts: [string, Record<string, unknown>][] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method !== 'POST') return reply({ savings: listed })
      posts.push([url, JSON.parse(String(init.body))])
      if (url === GOAL) return reply({ goal_id: 'g1', goal_name: 'House' })
      return recurringPosts.shift()!()
    }))
    return posts
  }

  const onClose = vi.fn()
  const onSuccess = vi.fn()
  beforeEach(() => { onClose.mockClear(); onSuccess.mockClear(); toastError.mockClear() })
  afterEach(() => { vi.unstubAllGlobals(); localStorage.clear() })

  async function createWithPlan() {
    const view = render(<CreateGoalSheet open onClose={onClose} onSuccess={onSuccess} desktop />)
    await userEvent.type(screen.getByPlaceholderText('namePlaceholderSheet'), 'House')
    await userEvent.type(screen.getByLabelText('targetLabelSheet'), '100000000')
    // No deadline yet, so no monthly amount to add either.
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    fireEvent.change(view.container.querySelector('input[type="month"]')!, { target: { value: ymFromNow(20) } })
    await userEvent.click(screen.getByRole('checkbox', { name: /addToPlan/ }))
    await userEvent.click(screen.getByRole('button', { name: 'createBtn' }))
    return view
  }

  it('goal-add-to-plan', async () => {
    localStorage.setItem('planningCache_1_2026', '{}')
    const posts = stubApi([() => reply({}, true)])
    await createWithPlan()
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    // 100M over 20 months, starting now: twenty payments, the last one the month before the deadline.
    expect(posts.map(([url]) => url)).toEqual([GOAL, RECURRING])
    expect(posts[1][1]).toMatchObject({
      goal_id: 'g1', name: 'House', amount_vnd: 5_000_000,
      effective_from: ymFromNow(0), effective_to: ymFromNow(19),
    })
    expect(onSuccess).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem('planningCache_1_2026')).toBeNull()
  })

  it('keeps the goal when the plan line fails, says so, and retries only that line', async () => {
    const posts = stubApi([() => reply({}, false), () => reply({}, true)])
    await createWithPlan()

    expect(await screen.findByRole('alert')).toHaveTextContent('planAddFailed')
    expect(onSuccess).toHaveBeenCalledTimes(1) // the goal shows on the Overview meanwhile
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.queryByPlaceholderText('namePlaceholderSheet')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'planAddRetry' }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(posts.map(([url]) => url)).toEqual([GOAL, RECURRING, RECURRING])
  })

  it('does not add the line twice when only the first answer was lost', async () => {
    const posts = stubApi([() => { throw new TypeError('network') }], [{ goal_id: 'g1' }])
    await createWithPlan()
    await userEvent.click(await screen.findByRole('button', { name: 'planAddRetry' }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(posts.map(([url]) => url)).toEqual([GOAL, RECURRING])
  })

  it('still says the plan line failed when the sheet was closed meanwhile', async () => {
    let fail = () => {}
    stubApi([])
    const answer = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (url !== RECURRING) return answer(url, init)
      await new Promise<void>((resolve) => { fail = resolve })
      return reply({}, false) as Response
    })
    const { rerender } = await createWithPlan()
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2))
    rerender(<CreateGoalSheet open={false} onClose={onClose} onSuccess={onSuccess} desktop />)
    fail()
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('planAddFailed'))
  })
})

describe('CreateGoalSheet — the target is the user\'s own number', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('starts empty, refuses to save without one, and takes a suggestion', async () => {
    const fetchMock = vi.fn(async (..._args: unknown[]) => ({ ok: true, json: async () => ({}) }))
    vi.stubGlobal('fetch', fetchMock)
    render(<CreateGoalSheet open onClose={vi.fn()} onSuccess={vi.fn()} desktop />)
    const target = screen.getByLabelText('targetLabelSheet')
    expect(target).toHaveValue('')
    await userEvent.type(screen.getByLabelText('nameLabelSheet'), 'House')
    await userEvent.click(screen.getByRole('button', { name: 'createBtn' }))
    expect(screen.getByRole('alert')).toHaveTextContent('targetRequired')
    expect(target).toHaveAttribute('aria-invalid', 'true')
    expect(fetchMock).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: /^500/ }))
    expect(screen.queryByRole('alert')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'createBtn' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body))).toMatchObject({ target_amount: 500_000_000, target_date: null })
  })

  it('names each icon in the language of the app', () => {
    render(<CreateGoalSheet open onClose={vi.fn()} onSuccess={vi.fn()} desktop />)
    expect(screen.getByRole('button', { name: 'iconRetirement' })).toBeInTheDocument()
  })
})

describe('CreateGoalSheet — priority (#853)', () => {
  // Nothing in the app reads a goal's priority: no order, plan or allocation follows it.
  it('goal-priority-effect', () => {
    render(<CreateGoalSheet open onClose={vi.fn()} onSuccess={vi.fn()} desktop />)
    expect(screen.getByText('iconLabel')).toBeInTheDocument()
    expect(screen.queryByText(/priority/i)).not.toBeInTheDocument()
  })
})

describe('CreateGoalSheet — leaving with something typed', () => {
  it.each([['desktop', true], ['mobile', false]])('%s: asks first, and keeps what was typed', async (_, desktop) => {
    const onClose = vi.fn()
    render(<CreateGoalSheet open onClose={onClose} onSuccess={vi.fn()} desktop={desktop} />)
    await userEvent.type(screen.getByPlaceholderText('namePlaceholderSheet'), 'House')
    await userEvent.keyboard('{Escape}')
    expect(onClose).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'keepEditing' }))
    expect(screen.getByPlaceholderText('namePlaceholderSheet')).toHaveValue('House')
    await userEvent.keyboard('{Escape}')
    await userEvent.click(screen.getByRole('button', { name: 'discard' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closes at once when nothing was typed', async () => {
    const onClose = vi.fn()
    render(<CreateGoalSheet open onClose={onClose} onSuccess={vi.fn()} />)
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
