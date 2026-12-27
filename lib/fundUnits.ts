// How finely each fund counts its units (chứng chỉ quỹ, CCQ), and how they are
// written. Units only: a NAV, a fee or a tax is money and follows lib/formatters.

import { normalizeFundCode } from './fmarket-nav'

export interface UnitRule {
  decimals: number
  /** What an order of so much money is given: cut off, or the nearest. */
  rounding: 'down' | 'nearest'
  /**
   * Who says so. 'regulation' is the general limit in Circular 98/2020/TT-BTC,
   * article 31(1)(đ) — it stands in for a fund whose own rule is not known.
   */
  source: 'fund' | 'manager' | 'regulation' | 'exchange'
}

export interface FundKind { code?: string | null; type?: string | null }

const GENERAL: UnitRule = { decimals: 2, rounding: 'nearest', source: 'regulation' }
/** HOSE trades an ETF in whole units. */
const LISTED: UnitRule = { decimals: 0, rounding: 'down', source: 'exchange' }

// One entry per rule found in a fund's or a manager's own publication. A fund not
// here has NOT been checked: add it with its source, do not assume.
const BY_FUND: Record<string, UnitRule> = {
  // SSI-SCA prospectus summary (ssi.com.vn): bought units rounded down to 2 decimals.
  SSISCA: { decimals: 2, rounding: 'down', source: 'fund' },
}
const BY_MANAGER: [prefix: string, rule: UnitRule][] = [
  // vcbf.com/quy-mo/hoi-dap: 50,000,000 / 28,000 gives 1,785.71 units.
  ['VCBF', { decimals: 2, rounding: 'down', source: 'manager' }],
]

export function fundUnitRule({ code, type }: FundKind): UnitRule {
  if (type === 'etf') return LISTED
  const key = normalizeFundCode(code)
  return BY_FUND[key] ?? BY_MANAGER.find(([prefix]) => key.startsWith(prefix))?.[1] ?? GENERAL
}

/** Clears what float arithmetic adds. No confirmation carries this many decimals. */
export const cleanUnits = (n: number) => Math.round(n * 1e8) / 1e8

export function roundUnits(n: number, { decimals, rounding }: UnitRule): number {
  const step = 10 ** decimals
  return (rounding === 'down' ? Math.floor(cleanUnits(n * step)) : Math.round(n * step)) / step
}

/** At least the fund's decimals, so figures line up; never fewer than recorded. */
export const fmtFundUnits = (n: number, { decimals }: UnitRule) =>
  (cleanUnits(n) + 0).toLocaleString('vi-VN', { minimumFractionDigits: decimals, maximumFractionDigits: 8 })

/** Recorded finer than the fund trades in: to be checked against the confirmation. */
export const isFinerThanRule = (n: number, { decimals }: UnitRule) => {
  const scaled = cleanUnits(n) * 10 ** decimals
  return Math.abs(scaled - Math.round(scaled)) > 1e-5
}

/** The value of a units field that was worked out rather than typed. */
export function unitsInputText(n: number, rule: UnitRule): string {
  return isFinerThanRule(n, rule) ? String(cleanUnits(n)) : n.toFixed(rule.decimals)
}
