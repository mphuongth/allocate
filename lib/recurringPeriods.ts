// What a recurring plan (a saving, or a fund's DCA) was, is and will be, month by
// month: the amounts it had before its current one, and the months it is not
// planned in. The database writes both into each plan (20270101000001); these read
// them back for the default a month is compared with and for the list of plans.

import { addMonths } from './dates'

export type OffKind = 'not_started' | 'paused' | 'ended'

export interface AmountHistoryRow {
  saving_id?: string | null
  fund_id?: string | null
  /** The first month the amount no longer applied, "YYYY-MM-01". */
  until_month: string
  amount_vnd: number
}

export interface OffPeriodRow {
  saving_id?: string | null
  fund_id?: string | null
  kind: OffKind
  /** First month off; null: from the beginning. */
  from_month: string | null
  /** First month on again; null: no end. */
  to_month: string | null
}

/** The recurring amount in force in `ym`: the one kept for that time, or today's. */
export function amountInMonth(history: AmountHistoryRow[], base: number, ym: string): number {
  const kept = history
    .filter((h) => h.until_month.slice(0, 7) > ym)
    .sort((a, b) => a.until_month.localeCompare(b.until_month))[0]
  return kept?.amount_vnd ?? base
}

/** Why an item is not planned in `ym`, or null when it is. */
export function offKindIn(periods: OffPeriodRow[], ym: string): OffKind | null {
  return periods.find((p) => (!p.from_month || p.from_month.slice(0, 7) <= ym) && (!p.to_month || p.to_month.slice(0, 7) > ym))?.kind ?? null
}

export const shiftYm = (ym: string, months: number) => addMonths(`${ym}-01`, months).slice(0, 7)

/** The last month an item is planned in once it stops for good or for now; null when it goes on. */
export function plannedUntil(periods: OffPeriodRow[]): string | null {
  const open = periods.find((p) => !p.to_month && p.from_month)
  return open ? shiftYm(open.from_month!.slice(0, 7), -1) : null
}

/** The first month a DCA is planned in, when it was given one. */
export function startsIn(periods: OffPeriodRow[]): string | null {
  return periods.find((p) => p.kind === 'not_started')?.to_month?.slice(0, 7) ?? null
}

/** An item that changes in a later month: from when, and to what. */
export function comingAmount(history: AmountHistoryRow[], base: number, ym: string): { from: string; amount: number } | null {
  const later = history.filter((h) => h.until_month.slice(0, 7) > ym).sort((a, b) => a.until_month.localeCompare(b.until_month))
  if (later.length === 0) return null
  return { from: later[0].until_month.slice(0, 7), amount: later[1]?.amount_vnd ?? base }
}

/** The rows of one item. */
export const rowsOf = <T extends { saving_id?: string | null; fund_id?: string | null }>(rows: T[], id: string): T[] =>
  rows.filter((r) => r.saving_id === id || r.fund_id === id)

/** A release is live a few minutes before its migration: the tables are then not there yet. */
export const tableMissing = (error: { code?: string } | null | undefined) => error?.code === '42P01' || error?.code === 'PGRST205'
