// Correcting a recorded sale, and the purchases its money paid for, as one thing.
//
// A sale says one fact several ways (quantity, price, fee, what arrived) and its
// money may have gone into other tracked assets. Changed one at a time those stop
// agreeing: 1 chỉ sold at 9,850,000 for 10,000,000, of which the deposit it paid for
// got 9,850,000 and nobody knows where the rest went. Here an edit is planned whole:
// every figure follows from the others, and money that no longer matches needs an
// answer (taken out, or added from outside) before anything is written.

import { calcProjectedInterest } from './finance'
import { fundUnitRule, roundUnits, type FundKind } from './fundUnits'

export type SaleAsset = 'gold' | 'fund' | 'bank'

/** One asset the money went into. */
export interface SaleLeg {
  withdrawalId: string
  purchaseId: string
  type: SaleAsset
  name: string
  goalId: string | null
  goalName: string | null
  /** What was moved: the purchase's first amount, before any renewal grew it. */
  amount: number
  units: number | null
  unitPrice: number | null
  fee: number
  /** What a unit is worth today; null when there is no price. */
  price: number | null
  rate: number | null
  date: string
  expiry: string | null
  /** Already taken out of it since. */
  taken: number
  /** Why its amount can no longer change. */
  locked: 'renewed' | 'book' | null
  fund?: FundKind
}

export interface SaleContext {
  type: SaleAsset
  name: string
  goalId: string | null
  goalName: string | null
  /** The holding without this sale. Units are null for a deposit. */
  held: { units: number | null; cost: number; price: number | null; term?: { rate: number | null; date: string; expiry: string | null } }
  sale: {
    id: string
    date: string
    units: number | null
    unitPrice: number | null
    fee: number
    tax: number
    received: number
    principal: number
    notes: string | null
    affectsProgress: boolean
  }
  legs: SaleLeg[]
}

/** Why a move cannot be undone now: what has to be dealt with first. */
export interface UndoBlock {
  reason: 'sold' | 'withdrawn' | 'renewed' | 'book' | 'source_renewed'
  /** The asset it is about. */
  name: string
  type: SaleAsset
  /** The sales or withdrawals that rest on the move. */
  by: { date: string; amount: number }[]
}

type Difference = 'withdrawn' | 'added'

export interface SaleEdit {
  date: string
  units: number | null
  unitPrice: number | null
  fee: number
  tax: number
  received: number
  notes: string | null
  affectsProgress: boolean
  /** In the order of the context's legs. */
  legs: { amount: number; units: number | null; unitPrice: number | null }[]
  /** What the user says about money that does not match. */
  difference: Difference | null
}

type SaleEditError =
  | 'amount' | 'units' | 'price' | 'mismatch' | 'date' | 'maturity'
  | 'locked' | 'legAmount' | 'legMismatch' | 'unexplainedLeft' | 'unexplainedExtra'

/** What the sale is recorded as now, ready to be changed. */
export function editOf(ctx: SaleContext): SaleEdit {
  const { id: _id, principal: _principal, ...sale } = ctx.sale
  const moved = ctx.legs.reduce((s, l) => s + l.amount, 0)
  // A sale recorded without its price still has one: what it fetched, per unit.
  const unitPrice = sale.unitPrice ?? (sale.units ? priceFor(sale.received, sale.units, sale.fee, sale.tax) : null)
  return {
    ...sale,
    unitPrice,
    legs: ctx.legs.map(({ amount, units, unitPrice: price }) => ({ amount, units, unitPrice: price })),
    difference: ctx.legs.length === 0 || moved === sale.received ? null : moved < sale.received ? 'withdrawn' : 'added',
  }
}

export const receivedFor = (units: number, unitPrice: number, fee: number, tax: number) => Math.round(units * unitPrice) - fee - tax

/** The price per unit that makes this much arrive. Four decimals bring the đồng back. */
export function priceFor(received: number, units: number, fee: number, tax: number): number {
  return units > 0 ? Math.round(((received + fee + tax) / units) * 1e4) / 1e4 : 0
}

/** The quantity this money buys at the same price. */
export function legUnits(leg: SaleLeg, amount: number, unitPrice: number | null): number | null {
  if (leg.type === 'bank') return null
  if (!unitPrice) return leg.units
  const raw = Math.max(0, amount - leg.fee) / unitPrice
  return leg.type === 'fund' ? roundUnits(raw, fundUnitRule(leg.fund ?? {})) : Math.round(raw * 1e4) / 1e4
}

/** Splits a sum by weights into whole đồng that add up to it. */
function share(total: number, weights: number[], round: (n: number) => number = Math.floor): number[] {
  const all = weights.reduce((s, w) => s + w, 0)
  let left = total
  return weights.map((w, i) => {
    const part = i === weights.length - 1 ? left : all > 0 ? round((total * w) / all) : 0
    left -= part
    return part
  })
}

/** "Update the whole move": everything received goes where the money went, in the same proportions. */
export function moveEverything(ctx: SaleContext, edit: SaleEdit): SaleEdit['legs'] {
  const fixed = ctx.legs.reduce((s, l) => s + (l.locked ? l.amount : 0), 0)
  const parts = share(Math.max(0, edit.received - fixed), ctx.legs.filter((l) => !l.locked).map((l) => l.amount))
  return ctx.legs.map((leg, i) => {
    if (leg.locked) return edit.legs[i]
    const amount = parts.shift()!
    const unitPrice = edit.legs[i].unitPrice
    return { amount, unitPrice, units: legUnits(leg, amount, unitPrice) }
  })
}

const sum = (legs: { amount: number }[]) => legs.reduce((s, l) => s + l.amount, 0)
const near = (a: number, b: number, within: number) => Math.abs(a - b) <= within

/** Cost of the part sold: its share of what is held, or all of it. */
function principalFor(ctx: SaleContext, units: number | null): number {
  const { units: held, cost } = ctx.held
  if (ctx.type === 'bank' || units == null || held == null || units === ctx.sale.units) return ctx.sale.principal
  return units >= held - 1e-4 ? cost : Math.round((units * cost) / held)
}

export interface SalePlan {
  error: SaleEditError | null
  principal: number
  moved: number
  /** Received less moved: below zero when more went in than came out. */
  difference: number
  /** One row per withdrawal: the part of the sale each purchase was paid from. */
  withdrawals: { id: string; purchaseId: string | null; amount: number; principal: number }[]
}

export function planSale(ctx: SaleContext, edit: SaleEdit, today: string): SalePlan {
  const principal = principalFor(ctx, edit.units)
  const moved = sum(edit.legs)
  const difference = ctx.legs.length > 0 ? edit.received - moved : 0
  const plan = (error: SaleEditError | null): SalePlan => {
    // Each purchase names the withdrawal that paid for it, so what is left over, or
    // short, is spread over them in proportion.
    const weights = edit.legs.map((l) => l.amount)
    const amounts = share(edit.received, weights, difference < 0 ? Math.ceil : Math.floor)
    const principals = share(principal, weights)
    return {
      error, principal, moved, difference,
      withdrawals: ctx.legs.length === 0
        ? [{ id: ctx.sale.id, purchaseId: null, amount: edit.received, principal }]
        : ctx.legs.map((l, i) => ({ id: l.withdrawalId, purchaseId: l.purchaseId, amount: amounts[i], principal: principals[i] })),
    }
  }

  if (!Number.isInteger(edit.received) || edit.received <= 0) return plan('amount')
  if (!edit.date || edit.date > today) return plan('date')
  if (ctx.type !== 'bank') {
    if (!edit.units || edit.units <= 0 || edit.units > (ctx.held.units ?? 0) + 1e-4) return plan('units')
    if (!edit.unitPrice || edit.unitPrice <= 0) return plan('price')
    const asRecorded = edit.units === ctx.sale.units && edit.unitPrice === editOf(ctx).unitPrice && edit.fee === ctx.sale.fee && edit.tax === ctx.sale.tax && edit.received === ctx.sale.received
    if (!asRecorded && !near(receivedFor(edit.units, edit.unitPrice, edit.fee, edit.tax), edit.received, 1)) return plan('mismatch')
  }
  for (const [i, leg] of ctx.legs.entries()) {
    const next = edit.legs[i]
    const changed = next.amount !== leg.amount || next.units !== leg.units || next.unitPrice !== leg.unitPrice
    if (leg.locked) {
      if (changed) return plan('locked')
      continue
    }
    if (!Number.isInteger(next.amount) || next.amount <= 0 || next.amount < leg.taken) return plan('legAmount')
    if (leg.type === 'bank' && leg.expiry && leg.expiry <= edit.date) return plan('maturity')
    if (leg.type !== 'bank' && changed) {
      if (!next.units || next.units <= 0 || !next.unitPrice || next.unitPrice <= 0) return plan('legMismatch')
      // A purchase is cut off at the last decimal a unit is traded in.
      const grain = leg.type === 'fund' ? 10 ** -fundUnitRule(leg.fund ?? {}).decimals : 1e-4
      if (!near(next.units * next.unitPrice + leg.fee, next.amount, next.unitPrice * grain + 1)) return plan('legMismatch')
    }
  }
  if (difference > 0 && edit.difference !== 'withdrawn') return plan('unexplainedLeft')
  if (difference < 0 && edit.difference !== 'added') return plan('unexplainedExtra')
  return plan(null)
}

/** The holding once this much of it is gone. */
function sourceWorth(ctx: SaleContext, units: number, principal: number, asOf: number): number {
  const { units: held, price, cost, term } = ctx.held
  if (held != null && price != null) return (held - units) * price
  const left = cost - principal
  return left + (term ? calcProjectedInterest(left, term.rate, term.date, term.expiry, asOf) : 0)
}

/** What the sale and its purchases hold, take and make, valued as the dashboard does. */
function standing(ctx: SaleContext, edit: SaleEdit, plan: SalePlan, asOf: number) {
  const sold = ctx.type === 'bank' || edit.units == null ? 0 : edit.units
  const value = sourceWorth(ctx, sold, plan.principal, asOf)
  const legs = ctx.legs.map((leg, i) => {
    const next = edit.legs[i]
    const left = next.amount - leg.taken
    if (leg.locked) return { goalId: leg.goalId, cost: 0, value: 0 }
    const worth = leg.type !== 'bank' && leg.price != null
      ? (next.units ?? 0) * leg.price
      : left + calcProjectedInterest(left, leg.rate, edit.date === ctx.sale.date ? leg.date : edit.date, leg.expiry, asOf)
    return { goalId: leg.goalId, cost: left, value: worth }
  })
  const paid = plan.withdrawals.reduce((s, w, i) => s + (ctx.legs.length > 0 ? Math.min(w.amount, edit.legs[i].amount) : 0), 0)
  return {
    source: value,
    destination: legs.reduce((s, l) => s + l.value, 0),
    cost: ctx.held.cost - plan.principal + legs.reduce((s, l) => s + l.cost, 0),
    realized: edit.received - plan.principal,
    contributed: plan.moved - paid,
    withdrawn: edit.received - paid,
    // What was spent for a goal still counts toward it.
    byGoal: [
      { goalId: ctx.goalId, value: edit.affectsProgress ? value : sourceWorth(ctx, 0, 0, asOf) },
      ...legs,
    ],
  }
}

export interface SaleImpact {
  source: number
  destination: number
  realized: number
  unrealized: number
  total: number
  netWorth: number
  contributed: number
  withdrawn: number
  /** Only the goals whose progress moves. */
  goals: { goalId: string; value: number }[]
}

/**
 * How much each figure changes, from what is recorded to what is about to be. `now` is
 * the net worth on screen, unrounded: the change is told so that the two add up to the
 * figure shown afterwards, to the đồng.
 */
export function saleImpact(ctx: SaleContext, edit: SaleEdit, today: string, now = 0): SaleImpact {
  const asOf = new Date(today).getTime()
  const recorded = editOf(ctx)
  return moveFrom(standing(ctx, recorded, planSale(ctx, recorded, today), asOf), standing(ctx, edit, planSale(ctx, edit, today), asOf), now)
}

/** How much each figure changes when the sale and all it paid for are deleted. */
export function undoImpact(ctx: SaleContext, today: string, now = 0): SaleImpact {
  const asOf = new Date(today).getTime()
  const recorded = editOf(ctx)
  const source = sourceWorth(ctx, 0, 0, asOf)
  return moveFrom(standing(ctx, recorded, planSale(ctx, recorded, today), asOf), {
    source, destination: 0, cost: ctx.held.cost, realized: 0, contributed: 0, withdrawn: 0, byGoal: [{ goalId: ctx.goalId, value: source }],
  }, now)
}

function moveFrom(was: ReturnType<typeof standing>, will: ReturnType<typeof standing>, now: number): SaleImpact {
  const netWorth = Math.round(now + will.source - was.source + will.destination - was.destination) - Math.round(now)
  const source = Math.round(will.source - was.source)
  // The rest, so the two always make the change in net worth.
  const destination = netWorth - source
  const realized = will.realized - was.realized
  const unrealized = source + destination - (will.cost - was.cost)
  const goals = new Map<string, number>()
  for (const [sign, side] of [[-1, was], [1, will]] as const) {
    for (const g of side.byGoal) if (g.goalId) goals.set(g.goalId, (goals.get(g.goalId) ?? 0) + sign * g.value)
  }
  return {
    source, destination, realized, unrealized,
    total: realized + unrealized,
    netWorth,
    contributed: will.contributed - was.contributed,
    withdrawn: will.withdrawn - was.withdrawn,
    goals: [...goals].map(([goalId, value]) => ({ goalId, value: Math.round(value) })).filter((g) => g.value !== 0),
  }
}
