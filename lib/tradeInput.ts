// What a request may say about a trade beyond its amount, shared by the routes
// that write one. Throws ValidationError, like the validators it is built from.

import { ValidationError, validateAmount, validateBankCode, validateDate, validateEnum, validateNotes, validateRate, validateUUID } from './validation'

export const GOLD_KINDS = ['bar', 'ring', 'other'] as const
export type GoldKind = typeof GOLD_KINDS[number]

type Body = Record<string, unknown>
const isEmpty = (v: unknown) => v == null || v === ''

interface TradeDetails {
  fee_vnd?: number | null
  tax_vnd?: number | null
  gold_kind?: GoldKind | null
  units_estimated?: boolean
}

/** Only the fields the body names, so an edit leaves the others alone. */
export function parseTradeDetails(body: Body): TradeDetails {
  const out: TradeDetails = {}
  for (const f of ['fee_vnd', 'tax_vnd'] as const) {
    if (body[f] !== undefined) out[f] = isEmpty(body[f]) ? null : validateAmount(body[f], f, { integer: true })
  }
  if (body.gold_kind !== undefined) out.gold_kind = isEmpty(body.gold_kind) ? null : validateEnum(body.gold_kind, GOLD_KINDS, 'gold_kind')
  if (body.units_estimated !== undefined) {
    if (typeof body.units_estimated !== 'boolean') throw new ValidationError('units_estimated must be a boolean')
    out.units_estimated = body.units_estimated
  }
  return out
}

/**
 * The purchase a sale's money goes into. Complete or refused: a holding with a
 * guessed quantity is worse than none.
 */
export function parseMoveInto(raw: unknown, received: number, date: string) {
  if (typeof raw !== 'object' || raw === null) throw new ValidationError('move_into must describe the purchase')
  const b = raw as Body
  const asset_type = validateEnum(b.asset_type, ['fund', 'gold', 'bank'] as const, 'move_into.asset_type')
  const amount_vnd = validateAmount(b.amount_vnd, 'move_into.amount_vnd', { positive: true, integer: true })
  if (amount_vnd > received) throw new ValidationError('move_into.amount_vnd is more than the money received')
  const base = { asset_type, goal_id: b.goal_id ? validateUUID(b.goal_id, 'move_into.goal_id') : null, amount_vnd }

  if (asset_type === 'bank') {
    const expiry_date = b.expiry_date ? validateDate(b.expiry_date, 'move_into.expiry_date') : null
    if (expiry_date && expiry_date <= date) throw new ValidationError('move_into.expiry_date must be after investment_date')
    return {
      ...base, expiry_date, notes: validateNotes(b.notes),
      interest_rate: isEmpty(b.interest_rate) ? null : validateRate(b.interest_rate, 'move_into.interest_rate'),
      bank_code: isEmpty(b.bank_code) ? null : validateBankCode(b.bank_code, 'move_into.bank_code'),
    }
  }
  const priced = {
    units: validateAmount(b.units, 'move_into.units', { positive: true }),
    unit_price: validateAmount(b.unit_price, 'move_into.unit_price', { positive: true }),
  }
  if (asset_type === 'gold') return { ...base, ...priced, gold_kind: parseTradeDetails(b).gold_kind ?? null, notes: validateNotes(b.notes) }
  return { ...base, ...priced, fund_id: validateUUID(b.fund_id, 'move_into.fund_id'), units_estimated: parseTradeDetails(b).units_estimated ?? false }
}
