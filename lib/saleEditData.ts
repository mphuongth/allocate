// Reads a recorded sale with everything it is tied to, for lib/saleEdit.

import type { createSupabaseServerClient } from './supabase-server'
import type { SaleAsset, SaleContext, SaleLeg, UndoBlock } from './saleEdit'

type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>

interface Row {
  transaction_id: string
  goal_id: string | null
  asset_type: string | null
  transaction_type: string
  parent_transaction_id: string | null
  fund_id: string | null
  investment_date: string
  plan_month: string | null
  amount_vnd: number
  unit_price: number | null
  units: number | null
  interest_rate: number | null
  expiry_date: string | null
  notes: string | null
  fee_vnd: number | null
  tax_vnd: number | null
  units_estimated: boolean
  principal_withdrawn: number | null
  units_withdrawn: number | null
  affects_progress: boolean | null
  held_for_merge: boolean | null
  consumed_by_inv_id: string | null
  moved_to_fund_tx_id: string | null
  deposit_group_id: string | null
  renewed_from_transaction_id: string | null
  created_at: string
  savings_goals: { goal_name: string } | null
  funds: { name: string; code: string | null; fund_type: string | null; nav: number | null } | null
}

const COLUMNS = '*, savings_goals(goal_name), funds!fund_id(name, code, fund_type, nav)'
const KINDS: readonly string[] = ['gold', 'fund', 'bank']
const total = (rows: Row[], of: (r: Row) => number | null) => rows.reduce((s, r) => s + Number(of(r) ?? 0), 0)

export interface LoadedSale {
  ctx: SaleContext
  /** Why the whole move cannot be deleted now, or null. The database refuses it too. */
  undoBlocked: UndoBlock | null
  /** What the write needs beyond what the user sees. */
  rows: { estimated: boolean; purchases: Map<string, { plan_month: string | null; investment_date: string; units_estimated: boolean }> }
}

/** `id` is the sale, or any purchase its money paid for. A string is the refusal. */
export async function loadSale(supabase: Supabase, userId: string, id: string): Promise<LoadedSale | 'not_found' | 'unsupported' | 'failed'> {
  const table = () => supabase.from('investment_transactions').select(COLUMNS).eq('user_id', userId)
  const found = await table().or(`transaction_id.eq.${id},moved_to_fund_tx_id.eq.${id}`)
  if (found.error) return 'failed'
  const sale = (found.data as unknown as Row[]).find((r) => r.transaction_type === 'withdrawal')
  if (!sale) return 'not_found'
  const type = sale.asset_type as SaleAsset
  if (sale.held_for_merge || sale.consumed_by_inv_id || !KINDS.includes(type) || (type !== 'bank' && !Number(sale.units_withdrawn))) return 'unsupported'

  const none = Promise.resolve({ data: [] as unknown[], error: null })
  const byFund = type === 'fund' && sale.fund_id
  const bucket = () => {
    const q = table().eq('fund_id', sale.fund_id!).eq('asset_type', 'fund')
    return sale.goal_id ? q.eq('goal_id', sale.goal_id) : q.is('goal_id', null)
  }
  const [source, gold] = await Promise.all([
    byFund ? bucket() : sale.parent_transaction_id ? table().or(`transaction_id.eq.${sale.parent_transaction_id},parent_transaction_id.eq.${sale.parent_transaction_id}`) : none,
    supabase.from('gold_price_settings').select('price_per_chi').eq('user_id', userId).maybeSingle(),
  ])
  if (source.error || gold.error) return 'failed'
  const around = source.data as unknown as Row[]

  // One deposit settled into several funds is several withdrawals, written together:
  // they share the clock of the transaction that inserted them (20270104000001).
  const slices = type === 'bank' && sale.moved_to_fund_tx_id
    ? around.filter((r) => r.transaction_type === 'withdrawal' && r.moved_to_fund_tx_id && r.created_at === sale.created_at)
      .sort((a, b) => a.transaction_id.localeCompare(b.transaction_id))
    : [sale]
  const own = new Set(slices.map((s) => s.transaction_id))
  const purchaseIds = slices.flatMap((s) => s.moved_to_fund_tx_id ?? [])
  const [bought, since] = await Promise.all([
    purchaseIds.length ? table().in('transaction_id', purchaseIds) : none,
    purchaseIds.length ? table().or(`parent_transaction_id.in.(${purchaseIds.join(',')}),renewed_from_transaction_id.in.(${purchaseIds.join(',')}),deposit_group_id.in.(${purchaseIds.join(',')})`) : none,
  ])
  if (bought.error || since.error) return 'failed'
  const purchases = new Map((bought.data as unknown as Row[]).map((r) => [r.transaction_id, r]))
  if (purchases.size !== purchaseIds.length) return 'failed'
  const later = since.data as unknown as Row[]
  const goldPrice = gold.data?.price_per_chi == null ? null : Number(gold.data.price_per_chi)
  const priceOf = (r: Row) => (r.asset_type === 'gold' ? goldPrice : r.asset_type === 'fund' && r.funds?.nav != null ? Number(r.funds.nav) : null)
  const nameOf = (r: Row | undefined) => (r ? (r.asset_type === 'fund' ? r.funds?.code || r.funds?.name : r.notes?.trim()) || '' : '')
  const num = (v: number | null) => (v == null ? null : Number(v))

  const legs = slices.flatMap((s): SaleLeg[] => {
    const p = purchases.get(s.moved_to_fund_tx_id ?? '')
    if (!p) return []
    const cycles = later.filter((r) => r.renewed_from_transaction_id === p.transaction_id).sort((a, b) => a.created_at.localeCompare(b.created_at))
    return [{
      withdrawalId: s.transaction_id, purchaseId: p.transaction_id, type: p.asset_type as SaleAsset, name: nameOf(p),
      goalId: p.goal_id, goalName: p.savings_goals?.goal_name ?? null,
      amount: Number(cycles[0]?.amount_vnd ?? p.amount_vnd), units: num(p.units), unitPrice: num(p.unit_price), fee: Number(p.fee_vnd ?? 0),
      price: priceOf(p), rate: num(p.interest_rate), date: p.investment_date, expiry: p.expiry_date,
      taken: total(later.filter((r) => r.parent_transaction_id === p.transaction_id && r.transaction_type === 'withdrawal'), (r) => r.principal_withdrawn),
      locked: cycles.length > 0 ? 'renewed' : p.deposit_group_id ? 'book' : null,
      ...(p.asset_type === 'fund' ? { fund: { code: p.funds?.code, type: p.funds?.fund_type } } : {}),
    }]
  })

  const holding = around.filter((r) => r.transaction_type !== 'withdrawal' && !r.renewed_from_transaction_id && (byFund ? r.units != null : r.transaction_id === sale.parent_transaction_id))
  const others = around.filter((r) => r.transaction_type === 'withdrawal' && !own.has(r.transaction_id) && (byFund || !(r.asset_type === 'fund' && r.fund_id)))
  const term = type === 'bank' && holding[0]
  const ctx: SaleContext = {
    type, name: byFund ? nameOf(sale) : nameOf(holding[0]), goalId: sale.goal_id, goalName: sale.savings_goals?.goal_name ?? null,
    held: {
      units: type === 'bank' ? null : total(holding, (r) => r.units) - total(others, (r) => r.units_withdrawn),
      cost: total(holding, (r) => r.amount_vnd) - total(others, (r) => r.principal_withdrawn),
      price: priceOf(sale),
      ...(term ? { term: { rate: num(term.interest_rate), date: term.investment_date, expiry: term.expiry_date } } : {}),
    },
    sale: {
      id: sale.transaction_id, date: sale.investment_date, units: type === 'bank' ? null : num(sale.units_withdrawn), unitPrice: type === 'bank' ? null : num(sale.unit_price),
      fee: total(slices, (r) => r.fee_vnd), tax: total(slices, (r) => r.tax_vnd),
      received: total(slices, (r) => r.amount_vnd), principal: total(slices, (r) => r.principal_withdrawn),
      notes: sale.notes, affectsProgress: sale.affects_progress !== false,
    },
    legs,
  }

  const funds = [...purchases.values()].flatMap((p) => (p.asset_type === 'fund' && p.fund_id ? [p.fund_id] : []))
  const buckets = await (funds.length ? table().eq('asset_type', 'fund').in('fund_id', funds) : none)
  if (buckets.error) return 'failed'
  const blocks = legs.flatMap((leg): UndoBlock[] => {
    const p = purchases.get(leg.purchaseId)!
    const block = (reason: UndoBlock['reason'], by: Row[] = []): UndoBlock[] => [{ reason, name: leg.name, type: leg.type, by: by.map((r) => ({ date: r.investment_date, amount: Number(r.amount_vnd) })).sort((a, b) => a.date.localeCompare(b.date)) }]
    if (leg.locked === 'renewed') return block('renewed')
    if (later.some((r) => r.deposit_group_id === p.transaction_id && r.transaction_id !== p.transaction_id && r.transaction_type !== 'withdrawal')) return block('book')
    const out = later.filter((r) => r.parent_transaction_id === p.transaction_id && r.transaction_type === 'withdrawal')
    if (out.length > 0) return block(leg.type === 'bank' ? 'withdrawn' : 'sold', out)
    if (leg.type !== 'fund') return []
    // A fund is sold from all that is held of it in the goal, so what counts is
    // whether the rest covers what was sold.
    const bucket = (buckets.data as unknown as Row[]).filter((r) => r.fund_id === p.fund_id && r.goal_id === p.goal_id && !own.has(r.transaction_id))
    const sold = bucket.filter((r) => r.transaction_type === 'withdrawal')
    const rest = bucket.filter((r) => r.transaction_type !== 'withdrawal' && !r.renewed_from_transaction_id && r.units != null && r.transaction_id !== p.transaction_id)
    const short = total(sold, (r) => r.units_withdrawn) > total(rest, (r) => r.units) + 1e-4
      || total(sold, (r) => r.principal_withdrawn) > total(rest, (r) => r.amount_vnd) + sold.length
    if (sold.length === 0 || !short) return []
    const since = sold.filter((r) => r.investment_date >= p.investment_date)
    return block('sold', since.length ? since : sold)
  })
  if (around.some((r) => r.transaction_id === sale.parent_transaction_id && r.renewed_from_transaction_id)) {
    blocks.unshift({ reason: 'source_renewed', name: ctx.name, type, by: [] })
  }
  return { ctx, undoBlocked: blocks[0] ?? null, rows: { estimated: sale.units_estimated, purchases } }
}
