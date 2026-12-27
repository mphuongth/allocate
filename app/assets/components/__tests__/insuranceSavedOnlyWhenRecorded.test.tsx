import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { NextRequest } from 'next/server'
import { businessYearMonth, todayIso } from '@/lib/dates'
import type { DashboardData } from '@/features/dashboard/contracts'

// #845: the monthly plan used to count as money saved toward a premium, so a
// member nobody had put a đồng aside for opened with a month "saved" and a
// payment in its history. The card's figure and the history come from two
// endpoints, so both real handlers run here over one mocked database.

const h = vi.hoisted(() => ({ tables: {} as Record<string, unknown> }))

vi.mock('@/lib/supabase-server', () => {
  const chainFor = (name: string) => {
    const result = () => ({ data: h.tables[name] ?? [], error: null })
    const one = async () => {
      const { data } = result()
      return { data: Array.isArray(data) ? (data[0] ?? null) : data, error: null }
    }
    const chain: Record<string, unknown> = {
      select: () => chain, eq: () => chain, in: () => chain, not: () => chain, is: () => chain,
      single: one, maybeSingle: one,
      upsert: async () => ({ error: null }),
      then: (resolve: (v: unknown) => void) => resolve(result()),
    }
    return chain
  }
  return {
    createSupabaseServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
      from: (name: string) => chainFor(name),
    }),
  }
})

const { GET: getOverview } = await import('@/app/api/v1/dashboard/overview/route')
const { GET: getHistory } = await import('@/app/api/v1/insurance-members/[id]/savings/route')
const { default: DesktopInsuranceDetail } = await import('../DesktopInsuranceDetail')

const MEMBER_ID = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  const { year, month } = businessYearMonth()
  h.tables = {
    monthly_plans: [{ id: 'p1', year, month }],
    insurance_members: [{
      member_id: MEMBER_ID, user_id: 'user-1', member_name: 'Minh', relationship: 'Self',
      annual_payment_vnd: 12_000_000, payment_date: `${year + 1}-06-01`, last_payment_date: null,
    }],
  }
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (!url.endsWith('/savings')) throw new Error(`unexpected request ${url}`)
    return getHistory({} as NextRequest, { params: Promise.resolve({ id: MEMBER_ID }) })
  }))
})

async function openDetail() {
  const overview = await (await getOverview()).json() as DashboardData
  render(<DesktopInsuranceDetail ins={overview.insurance[0]} locale="vi" onClose={() => {}} />)
}

describe('insurance: only recorded money is saved money (#845)', () => {
  it('insurance-saved-only-when-recorded', async () => {
    await openDetail()

    // The planned month waits to be confirmed; it is not money saved.
    expect(await screen.findByText('Chưa xác nhận')).toBeInTheDocument()
    expect(screen.queryByText('Đã ghi nhận')).not.toBeInTheDocument()
    expect(screen.getByTestId('insurance-kpis')).toHaveTextContent(/Đã tích lũy0\s?₫Tiến độ0,0%/)
  })

  it('counts a recorded amount, and nothing on top of it', async () => {
    h.tables.insurance_savings = [{
      id: 's1', insurance_member_id: MEMBER_ID, amount_saved_vnd: 500_000,
      saved_date: `${businessYearMonth().year}-01-15`, created_at: null,
    }]
    await openDetail()

    expect(await screen.findByTestId('insurance-history-total')).toHaveTextContent(/500\.000\s?₫/)
    expect(screen.getByTestId('insurance-kpis')).toHaveTextContent(/Đã tích lũy500\.000\s?₫Tiến độ/)
  })

  it('leaves money recorded before "paid" was pressed that day in the paid cycle (#907)', async () => {
    const today = todayIso()
    const row = { insurance_member_id: MEMBER_ID, saved_date: today }
    h.tables.insurance_members = [{
      ...(h.tables.insurance_members as object[])[0],
      last_payment_date: `${today}T00:00:00+00:00`, last_payment_marked_at: '2026-01-10T05:00:00+00:00',
    }]
    h.tables.insurance_savings = [
      { ...row, id: 's1', amount_saved_vnd: 2_000_000, created_at: '2026-01-10T04:00:00+00:00' },
      { ...row, id: 's2', amount_saved_vnd: 300_000, created_at: '2026-01-10T06:00:00+00:00' },
    ]
    await openDetail()

    expect(await screen.findByTestId('insurance-history-total')).toHaveTextContent(/300\.000\s?₫/)
    expect(screen.getByTestId('insurance-kpis')).toHaveTextContent(/Đã tích lũy300\.000\s?₫Tiến độ/)
  })
})
