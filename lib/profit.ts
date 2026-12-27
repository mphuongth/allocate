// Profit, worked out from the money itself. What an asset has made is what it is
// worth now, plus everything it paid out, less everything put into it:
//
//   total      = value + paid out − put in
//   on paper   = value − cost of what is still held   ("unrealized")
//   made       = total − on paper                     ("realized")
//
// A sale takes the cost of the part sold out of what is held, so value − cost alone
// forgets what the sale made. Here nothing is stored on the sale: every figure comes
// from the rows as they are, so editing or deleting one puts the figures right.
//
// Money that only moved is matched to where it went (a sale that paid for another
// asset, a settlement waiting to merge or folded into another deposit), so it is
// neither new capital nor money taken out. Between two goals it leaves one and enters
// the other. Fees and taxes are inside the amounts: paid on a purchase, already off a
// sale. Interest rolled into a renewed deposit stays in it and counts as made only
// when it is taken out; interest paid out at a renewal is made.

export interface FlowRow {
  transaction_id: string
  goal_id: string | null
  asset_type: string | null
  fund_id: string | null
  transaction_type: string | null
  parent_transaction_id: string | null
  amount_vnd: number
  units: number | null
  held_for_merge?: boolean | null
  consumed_by_inv_id?: string | null
  merge_target_goal_id?: string | null
  /** On a withdrawal: the purchase its money paid for. */
  moved_to_fund_tx_id?: string | null
}

/** A closed cycle of a renewed deposit. */
export interface CycleRow {
  transaction_id: string
  renewed_from_transaction_id: string | null
  amount_vnd: number
  interest_earned_vnd: number | null
  created_at: string
}

interface HoldingFlow { goalId: string | null; fundId: string | null; putIn: number; paidOut: number }

export interface MoneyFlows {
  /** Keyed by bucketOf: one per (goal, fund), one per deposit or gold purchase. */
  holdings: Map<string, HoldingFlow>
  /** Money that moved from one holding to another. */
  moves: { from: string | null; to: string | null; amount: number }[]
  /** Closed cycles with no recorded interest: what they grew by reads as money put in. */
  unknownInterest: number
}

export interface Profit {
  /** Put in from outside, moves left out. */
  contributed: number
  /** Taken out for good. */
  withdrawn: number
  costHeld: number
  realized: number
  unrealized: number
  total: number
  /** total ÷ contributed. Time plays no part in it: neither TWR nor XIRR. */
  percentage: number
}

const isFundHolding = (r: FlowRow) => r.asset_type === 'fund' && !!r.fund_id && !!r.units

/** The holding a purchase is valued under (lib/dashboardOverview uses the same keys). */
export const bucketOf = (r: Pick<FlowRow, 'transaction_id' | 'goal_id' | 'asset_type' | 'fund_id' | 'units'>) =>
  isFundHolding(r as FlowRow) ? `${r.goal_id ?? 'unallocated'}::${r.fund_id}` : r.transaction_id

/**
 * @param rows the live rows, withdrawals included
 * @param principalTaken what withdrawals took out of a closed cycle's principal
 * @param balances money counted as saved with no row behind it (lib/openingBalances)
 */
export function moneyFlows(
  rows: FlowRow[], cycles: CycleRow[], principalTaken: (cycleId: string) => number,
  balances: { goalId: string | null; amount: number }[] = [],
): MoneyFlows {
  const holdings = new Map<string, HoldingFlow>()
  const moves: MoneyFlows['moves'] = []
  let unknownInterest = 0

  const cyclesOf = new Map<string, CycleRow[]>()
  // Any row a withdrawal can name → the holding it draws on.
  const keyOf = new Map<string, string>()
  for (const c of cycles) {
    if (!c.renewed_from_transaction_id) continue
    cyclesOf.set(c.renewed_from_transaction_id, [...(cyclesOf.get(c.renewed_from_transaction_id) ?? []), c])
    keyOf.set(c.transaction_id, c.renewed_from_transaction_id)
  }
  const at = (key: string, goalId: string | null, fundId: string | null) => {
    const known = holdings.get(key)
    if (known) return known
    const flow: HoldingFlow = { goalId, fundId, putIn: 0, paidOut: 0 }
    holdings.set(key, flow)
    return flow
  }

  const firstAmount = new Map<string, number>()
  for (const r of rows) {
    if (r.transaction_type === 'withdrawal') continue
    if (r.asset_type === 'fund' && r.units == null) continue // planned, not bought
    const key = bucketOf(r)
    keyOf.set(r.transaction_id, key)
    const flow = at(key, r.goal_id, isFundHolding(r) ? r.fund_id : null)

    // Rows closed together are a book's top-ups collapsed into one deposit.
    const steps = new Map<string, CycleRow[]>()
    for (const c of [...(cyclesOf.get(r.transaction_id) ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
      steps.set(c.created_at, [...(steps.get(c.created_at) ?? []), c])
    }
    const chain = [...steps.values()].map((step) => ({
      amount: step.reduce((s, c) => s + c.amount_vnd, 0),
      kept: step.reduce((s, c) => s + c.amount_vnd - principalTaken(c.transaction_id) + (c.interest_earned_vnd ?? 0), 0),
      unknown: step.filter((c) => c.interest_earned_vnd == null).length,
    }))
    const first = chain[0]?.amount ?? r.amount_vnd
    firstAmount.set(r.transaction_id, first)
    flow.putIn += first
    chain.forEach((step, i) => {
      const change = (chain[i + 1]?.amount ?? r.amount_vnd) - step.kept
      if (change > 0) flow.putIn += change
      else flow.paidOut -= change
      unknownInterest += step.unknown
    })
  }
  balances.forEach((b, i) => { at(`balance:${i}`, b.goalId, null).putIn += b.amount })

  for (const w of rows) {
    if (w.transaction_type !== 'withdrawal') continue
    const own = w.asset_type === 'fund' && w.fund_id ? `${w.goal_id ?? 'unallocated'}::${w.fund_id}` : keyOf.get(w.parent_transaction_id ?? '')
    const from = own ? holdings.get(own) : undefined
    if (!from) continue // draws on nothing the totals count
    from.paidOut += w.amount_vnd

    const move = (to: HoldingFlow, amount: number) => { if (amount > 0) moves.push({ from: from.goalId, to: to.goalId, amount }) }
    const bought = holdings.get(keyOf.get(w.moved_to_fund_tx_id ?? '') ?? '')
    const merged = holdings.get(keyOf.get(w.consumed_by_inv_id ?? '') ?? '')
    if (merged) {
      move(merged, w.amount_vnd)
    } else if (w.held_for_merge && w.merge_target_goal_id && !w.consumed_by_inv_id) {
      const pool = at(`held:${w.transaction_id}`, w.merge_target_goal_id, null)
      pool.putIn += w.amount_vnd
      move(pool, w.amount_vnd)
    } else if (bought) {
      move(bought, Math.min(w.amount_vnd, firstAmount.get(w.moved_to_fund_tx_id!)!))
    }
  }
  return { holdings, moves, unknownInterest }
}

/** Everything, or with `goalId` one goal (`null` is what is in none). */
export function profitOf(flows: MoneyFlows, held: { cost: number; value: number }, goalId?: string | null): Profit {
  const all = goalId === undefined
  let contributed = 0
  let withdrawn = 0
  for (const h of flows.holdings.values()) {
    if (!all && h.goalId !== goalId) continue
    contributed += h.putIn
    withdrawn += h.paidOut
  }
  for (const m of flows.moves) {
    if (!all && (m.from !== goalId || m.to !== goalId)) continue
    contributed -= m.amount
    withdrawn -= m.amount
  }
  const unrealized = held.value - held.cost
  const realized = held.cost + withdrawn - contributed
  const total = realized + unrealized
  return { contributed, withdrawn, costHeld: held.cost, realized, unrealized, total, percentage: contributed > 0 ? (total / contributed) * 100 : 0 }
}
