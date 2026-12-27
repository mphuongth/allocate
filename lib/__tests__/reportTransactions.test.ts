import { describe, it, expect, vi, beforeEach } from 'vitest'
import { loadReportTransactions, REPORT_TRANSACTION_LIMIT } from '@/lib/reportTransactions'

const row = (over: Record<string, unknown>) => ({
  transaction_id: 't1', asset_type: 'bank', transaction_type: 'investment', parent_transaction_id: null,
  investment_date: '2026-12-01', amount_vnd: 1_000_000, notes: null, held_for_merge: false, consumed_by_inv_id: null,
  funds: null, ...over,
})

type Result = { data: unknown; error: unknown; count?: number }
const h = { list: {} as Result, parents: {} as Result, cycles: {} as Result, calls: [] as unknown[][] }

// The list read ends at limit(), the parent-name read at in().
const supabase = {
  from: (table: string) => {
    const chain: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'is', 'order']) chain[m] = (...args: unknown[]) => { h.calls.push([table, m, ...args]); return chain }
    chain.limit = async (...args: unknown[]) => { h.calls.push([table, 'limit', ...args]); return h.list }
    chain.in = async (...args: unknown[]) => {
      h.calls.push([table, 'in', ...args])
      return args[0] === 'renewed_from_transaction_id' ? h.cycles : args[0] === 'transaction_id' ? h.parents : { data: [], error: null }
    }
    return chain
  },
} as unknown as Parameters<typeof loadReportTransactions>[0]

beforeEach(() => {
  h.list = { data: [], error: null, count: 0 }
  h.parents = { data: [], error: null }
  h.cycles = { data: [], error: null }
  h.calls = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('loadReportTransactions', () => {
  it('names and classifies each row as the transaction list does', async () => {
    h.list = {
      data: [
        row({ transaction_id: 'f', asset_type: 'fund', funds: { name: 'VESAF' } }),
        row({ transaction_id: 'w', transaction_type: 'withdrawal', parent_transaction_id: 'p', principal_withdrawn: 1_000_000 }),
        row({ transaction_id: 'h', transaction_type: 'withdrawal', held_for_merge: true, notes: 'Chờ gộp' }),
        row({ transaction_id: 'g', asset_type: 'gold' }),
      ],
      error: null, count: 4,
    }
    h.parents = { data: [{ transaction_id: 'p', notes: 'Sổ ACB', amount_vnd: 1_000_000 }], error: null }

    const result = await loadReportTransactions(supabase, 'user-1')
    expect(result).toEqual({
      total: 4,
      rows: [
        { id: 'f', date: '2026-12-01', kind: 'investment', sign: '+', assetType: 'fund', label: { vi: 'Mua quỹ', en: 'Fund purchase' }, name: 'VESAF', amount: 1_000_000 },
        { id: 'w', date: '2026-12-01', kind: 'withdrawal', sign: '−', assetType: 'bank', label: { vi: 'Tất toán', en: 'Deposit closed' }, name: 'Sổ ACB', amount: 1_000_000 },
        { id: 'h', date: '2026-12-01', kind: 'held', sign: '', assetType: 'bank', label: { vi: 'Chờ gộp', en: 'For merge' }, name: 'Chờ gộp', amount: 1_000_000 },
        { id: 'g', date: '2026-12-01', kind: 'investment', sign: '+', assetType: 'gold', label: { vi: 'Mua vàng', en: 'Gold purchase' }, name: null, amount: 1_000_000 },
      ],
    })
  })

  it('reads the caller’s newest rows up to the limit', async () => {
    h.list = { data: [row({})], error: null, count: 900 }
    expect((await loadReportTransactions(supabase, 'user-1'))?.total).toBe(900)
    expect(h.calls).toContainEqual(['investment_transactions', 'eq', 'user_id', 'user-1'])
    expect(h.calls).toContainEqual(['investment_transactions', 'order', 'investment_date', { ascending: false }])
    expect(h.calls).toContainEqual(['investment_transactions', 'limit', REPORT_TRANSACTION_LIMIT])
  })

  it('prints a renewal as the same money one cycle on, next to the cycle it closed', async () => {
    h.list = { data: [row({ transaction_id: 'live', amount_vnd: 7_122_548 }), row({ transaction_id: 'old', amount_vnd: 7_000_000, renewed_from_transaction_id: 'live' })], error: null, count: 2 }
    h.cycles = { data: [{ transaction_id: 'old', renewed_from_transaction_id: 'live', amount_vnd: 7_000_000, interest_earned_vnd: 122_548, expiry_date: null, created_at: '2026-12-26' }], error: null }
    h.parents = { data: [{ transaction_id: 'live', amount_vnd: 7_122_548 }], error: null }
    const result = await loadReportTransactions(supabase, 'user-1')
    expect(result?.rows).toMatchObject([
      { id: 'live', sign: '', label: { vi: 'Tái tục tiết kiệm' } },
      { id: 'old', sign: '+', label: { vi: 'Gửi tiết kiệm' } },
    ])
  })

  it('answers null when the list cannot be read, never an empty history', async () => {
    h.list = { data: null, error: { message: 'boom' } }
    expect(await loadReportTransactions(supabase, 'user-1')).toBeNull()
  })

  it('still lists a withdrawal whose source name cannot be read', async () => {
    h.list = { data: [row({ transaction_type: 'withdrawal', parent_transaction_id: 'p' })], error: null, count: 1 }
    h.parents = { data: null, error: { message: 'boom' } }
    expect((await loadReportTransactions(supabase, 'user-1'))?.rows[0].name).toBeNull()
  })
})
