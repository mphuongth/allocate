import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

// payment_date is the premium's DUE date. A member added with a past date and
// nothing paid is a missed premium (overdue). When the user says that cycle is
// already paid, the member is stored exactly as mark-paid would leave it: the
// payment recorded on that date and the due date rolled one year forward.

const h = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  inserted: null as Record<string, unknown> | null,
}))

vi.mock('@/lib/supabase-server', () => {
  const chain = () => {
    const c: Record<string, unknown> = {
      insert: (row: Record<string, unknown>) => { h.inserted = row; return c },
      select: () => c,
      single: async () => ({ data: { member_id: 'm1', ...h.inserted }, error: null }),
    }
    return c
  }
  return {
    createSupabaseServerClient: async () => ({
      auth: { getUser: async () => ({ data: { user: h.user } }) },
      from: () => chain(),
    }),
  }
})

const { POST } = await import('../route')

const call = (body: unknown) =>
  POST(new NextRequest('https://app.test/api/v1/insurance-members', { method: 'POST', body: JSON.stringify(body) }))

const base = { member_name: 'Minh', relationship: 'Self', annual_payment_vnd: 12_000_000 }

describe('POST /api/v1/insurance-members — already-paid cycle', () => {
  beforeEach(() => {
    h.user = { id: 'user-1' }
    h.inserted = null
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-20T05:00:00Z')) // 20 Dec 2026, 12:00 in VN
  })
  afterEach(() => vi.useRealTimers())

  it('stores the due date as given when nothing is paid yet', async () => {
    const res = await call({ ...base, payment_date: '2026-12-01' })
    expect(res.status).toBe(201)
    expect(h.inserted).toMatchObject({ payment_date: '2026-12-01' })
    expect(h.inserted).not.toHaveProperty('last_payment_date')
  })

  it('records the payment and rolls the due date a year when already paid', async () => {
    const res = await call({ ...base, payment_date: '2026-12-01', already_paid: true })
    expect(res.status).toBe(201)
    expect(h.inserted).toMatchObject({ payment_date: '2027-12-01', last_payment_date: '2026-12-01' })
  })

  it('accepts already_paid for a due date of today', async () => {
    const res = await call({ ...base, payment_date: '2026-12-20', already_paid: true })
    expect(res.status).toBe(201)
    expect(h.inserted).toMatchObject({ payment_date: '2027-12-20', last_payment_date: '2026-12-20' })
  })

  it('rolls 29 Feb to 28 Feb of the next year', async () => {
    await call({ ...base, payment_date: '2024-02-29', already_paid: true })
    expect(h.inserted).toMatchObject({ payment_date: '2025-02-28', last_payment_date: '2024-02-29' })
  })

  it('rejects already_paid for a due date still in the future', async () => {
    const res = await call({ ...base, payment_date: '2027-01-10', already_paid: true })
    expect(res.status).toBe(400)
    expect(h.inserted).toBeNull()
  })

  it('rejects already_paid without a payment date', async () => {
    const res = await call({ ...base, already_paid: true })
    expect(res.status).toBe(400)
    expect(h.inserted).toBeNull()
  })
})
