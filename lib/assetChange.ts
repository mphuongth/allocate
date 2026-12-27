// Why total assets moved over a period: what the user put in or took out, the
// interest their deposits earned, and entries added later for days already gone.
// What is left is price movement plus anything else — a day's record keeps only a
// total and no price history, so it cannot be split further and is not made up.
//
// Moves inside the portfolio cancel out: a renewal counts only what was added or
// paid out, money held for a merge has not left, and a sale whose money bought
// another asset is no flow beyond what was left over. Assigning to a goal is not a flow.

import { calcProjectedInterest } from './finance'
import { todayIso } from './dates'

const businessDateOf = (instant: string) => todayIso(new Date(instant))

export interface ChangeRow {
  transaction_id: string
  asset_type: string | null
  transaction_type: string | null
  amount_vnd: number
  units: number | null
  interest_rate: number | null
  investment_date: string
  expiry_date: string | null
  created_at: string
  updated_at?: string | null
  parent_transaction_id: string | null
  principal_withdrawn: number | null
  renewed_from_transaction_id: string | null
  interest_earned_vnd: number | null
  held_for_merge?: boolean | null
  consumed_by_inv_id?: string | null
  /** On a withdrawal: the purchase of another tracked asset its money paid for. */
  moved_to_fund_tx_id?: string | null
}

export interface ChangeLoan {
  principal: number; lentDate: string; createdAt: string
  receipts: { principal: number; receivedDate: string; createdAt: string }[]
}

export interface AssetChange {
  /** Bought, deposited or added in the period, with how many entries. */
  moneyIn: number
  countIn: number
  /** Sold or withdrawn, as received. */
  moneyOut: number
  countOut: number
  /** Principal lent less principal collected: still the user's, only owed. */
  lent: number
  interest: number
  /** Made on what was sold, withdrawn or settled in the period, since it was bought. */
  realized: number
  /** Entries recorded since, for days up to the opening one, which its total could not hold. */
  lateEntries: number
}

/** `opening` is a recorded day's total; the period runs from the end of that day to `today`. */
export function assetChange(rows: ChangeRow[], loans: ChangeLoan[], opening: { date: string; createdAt: string }, today: string): AssetChange {
  const out: AssetChange = { moneyIn: 0, countIn: 0, moneyOut: 0, countOut: 0, lent: 0, interest: 0, realized: 0, lateEntries: 0 }
  const at = (iso: string) => new Date(iso).getTime()

  // Recorded on a later day than the opening total, so that total was without it.
  const isLate = (createdAt: string) => createdAt > opening.createdAt && businessDateOf(createdAt) > opening.date
  const isNew = (date: string, createdAt: string) => date > opening.date || isLate(createdAt)
  const accrued = (amount: number, r: ChangeRow, asOf: string) => calcProjectedInterest(amount, r.interest_rate, r.investment_date, r.expiry_date, at(asOf))

  const add = (date: string, amount: number) => {
    if (date <= opening.date) { out.lateEntries += amount; return }
    if (amount > 0) { out.moneyIn += amount; out.countIn += 1 }
    if (amount < 0) { out.moneyOut -= amount; out.countOut += 1 }
  }

  const cyclesOf = new Map<string, ChangeRow[]>()
  const withdrawalsOf = new Map<string, ChangeRow[]>()
  for (const r of rows) {
    const [map, key] = r.transaction_type === 'withdrawal' ? [withdrawalsOf, r.parent_transaction_id] : [cyclesOf, r.renewed_from_transaction_id]
    if (key) map.set(key, [...(map.get(key) ?? []), r])
  }
  const taken = (id: string) => (withdrawalsOf.get(id) ?? []).reduce((s, w) => s + (w.principal_withdrawn ?? 0), 0)

  const folded = new Map<string, number>()
  const byId = new Map(rows.map((r) => [r.transaction_id, r]))
  // Paid for by a sale: the money was already here.
  const movedIn = new Map(rows.flatMap((w): [string, number][] => {
    const bought = w.moved_to_fund_tx_id ? byId.get(w.moved_to_fund_tx_id) : undefined
    return bought ? [[bought.transaction_id, Math.min(w.amount_vnd, bought.amount_vnd)]] : []
  }))
  for (const w of rows) {
    if (w.transaction_type !== 'withdrawal') continue
    // Cash folded into another deposit: that one's amount holds it, and it came from here.
    const foldedOn = w.held_for_merge ? businessDateOf(w.updated_at ?? w.created_at) : w.investment_date
    if (w.consumed_by_inv_id && isNew(foldedOn, w.created_at)) {
      folded.set(w.consumed_by_inv_id, (folded.get(w.consumed_by_inv_id) ?? 0) + w.amount_vnd)
    }
    if (w.principal_withdrawn != null && w.investment_date > opening.date) out.realized += w.amount_vnd - w.principal_withdrawn
    if (!isNew(w.investment_date, w.created_at)) continue
    if (!w.held_for_merge && !w.consumed_by_inv_id) add(w.investment_date, (movedIn.get(w.moved_to_fund_tx_id ?? '') ?? 0) - w.amount_vnd)
    const parent = w.parent_transaction_id ? byId.get(w.parent_transaction_id) : undefined
    if (parent?.asset_type !== 'bank') continue
    const principal = w.principal_withdrawn ?? 0
    out.interest += w.amount_vnd - principal
      - (isNew(parent.investment_date, firstRecorded(parent, byId)) ? 0 : accrued(principal, parent, opening.date))
  }

  for (const live of rows) {
    if (live.transaction_type === 'withdrawal' || live.renewed_from_transaction_id) continue
    if (live.asset_type === 'fund' && live.units == null) continue // planned, not bought
    const cycles = (cyclesOf.get(live.transaction_id) ?? []).sort((a, b) => a.created_at.localeCompare(b.created_at))
    // Rows closed together are a book's top-ups collapsed into one deposit.
    const steps: ChangeRow[][] = []
    for (const c of cycles) {
      const last = steps[steps.length - 1]
      if (last?.[0].created_at === c.created_at) last.push(c)
      else steps.push([c])
    }

    for (const first of steps[0] ?? [live]) {
      if (isNew(first.investment_date, live.created_at)) add(first.investment_date, first.amount_vnd - (movedIn.get(live.transaction_id) ?? 0))
    }
    // Whether the cycle being looked at began after the opening total was taken.
    let began = false
    steps.forEach((step, i) => {
      const next = steps[i + 1]?.[0] ?? live
      const renewedAt = step[0].created_at
      if (isNew(next.investment_date, renewedAt)) {
        let left = 0, earned = 0
        for (const c of step) {
          const kept = c.amount_vnd - taken(c.transaction_id)
          left += kept
          earned += c.interest_earned_vnd ?? 0
          const inOpening = !began && !isNew(c.investment_date, i === 0 ? live.created_at : c.investment_date)
          if (inOpening) out.interest -= accrued(kept, c, opening.date)
        }
        out.interest += earned
        const nextAmount = (steps[i + 1] ?? [live]).reduce((s, r) => s + r.amount_vnd, 0)
        const change = nextAmount - left - earned - (folded.get(live.transaction_id) ?? 0)
        folded.delete(live.transaction_id)
        if (change !== 0) add(next.investment_date > opening.date ? next.investment_date : businessDateOf(renewedAt), change)
        began = true
      }
    })
    if (live.asset_type === 'bank') {
      const kept = live.amount_vnd - taken(live.transaction_id)
      const inOpening = !began && !isNew(live.investment_date, steps.length ? opening.createdAt : live.created_at)
      out.interest += accrued(kept, live, today) - (inOpening ? accrued(kept, live, opening.date) : 0)
    }
  }

  // Folded into a deposit that was opened or topped up rather than renewed.
  for (const amount of folded.values()) out.moneyIn -= amount

  for (const l of loans) {
    if (l.lentDate > opening.date) out.lent += l.principal
    else if (isLate(l.createdAt)) out.lateEntries += l.principal
    for (const r of l.receipts) {
      if (r.receivedDate > opening.date) out.lent -= r.principal
      else if (isLate(r.createdAt)) out.lateEntries -= r.principal
    }
  }
  return out
}

/** A closed cycle's row was written when it closed; the deposit itself is older. */
function firstRecorded(row: ChangeRow, byId: Map<string, ChangeRow>): string {
  return (row.renewed_from_transaction_id ? byId.get(row.renewed_from_transaction_id)?.created_at : undefined) ?? row.created_at
}
