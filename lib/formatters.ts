import { fmtFundUnits, fundUnitRule, type FundKind } from './fundUnits'
import { isZeroPct } from './gainTone'

// A number, its unit and ₫ never split across two lines, so they are joined with
// a non-breaking space. ₫ comes after the number everywhere (#909).
const NBSP = '\u00a0'
const DONG = `${NBSP}₫`

// "+ 0" turns the -0 a small negative rounds to into 0.
export const fmt = (n: number) => (Math.round(n) + 0).toLocaleString('vi-VN') + DONG

/** The size a headline amount fits its card at, whole: shorter figures keep `base`. */
export const heroSize = (text: string, base: number) => (text.length <= 15 ? base : text.length <= 19 ? base * 0.8 : base * 0.62)

export const fmtNav = (n: number) =>
  n.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + DONG

export const fmtUnits = (n: number) =>
  n.toLocaleString('vi-VN', { maximumFractionDigits: 2 })

// A gold holding's quantity, never rounded to a figure the user didn't enter:
// "0,25 chỉ" / "0.25 chỉ" in English (#902, #884).
export const fmtGoldUnits = (units: number, isVi: boolean) => {
  const u = units.toLocaleString(isVi ? 'vi-VN' : 'en-US', { maximumFractionDigits: 3 })
  return `${u} chỉ`
}

/** A holding's quantity: gold in chỉ, a fund in CCQ as finely as it trades, a share in CP. */
export const fmtHoldingUnits = (units: number, type: string, isVi: boolean, fund: FundKind = {}) =>
  type === 'gold'
    ? fmtGoldUnits(units, isVi)
    : `${type === 'fund' ? fmtFundUnits(units, fundUnitRule(fund)) : units.toLocaleString('vi-VN')} ${isVi ? (type === 'stock' ? 'CP' : 'CCQ') : units === 1 ? 'unit' : 'units'}`

// Signed, except that anything rounding to zero is plain "0.00%".
export const fmtPct = (n: number, isVi = false) =>
  decimalMark(isZeroPct(n) ? '0.00%' : `${n > 0 ? '+' : ''}${n.toFixed(2)}%`, isVi)

/** A share of a whole ("39%", "3,6%"): one decimal only where it matters. */
export const fmtShare = (n: number, isVi: boolean) => decimalMark(`${n.toFixed(n < 10 ? 1 : 0)}%`, isVi)

/** A yearly rate as the user reads it ("4,5%/năm"). */
export const fmtRate = (rate: number | string, isVi: boolean) =>
  decimalMark(`${rate}%/${isVi ? 'năm' : 'yr'}`, isVi)

export function decimalMark(text: string, isVi: boolean): string {
  return isVi ? text.replace('.', ',') : text
}

/**
 * Coarse "N ago" for the NAV-updated label under the net-worth figure. Reports
 * the largest whole unit and stops at days — this labels a price sync, so
 * anything older than a few days reads the same to the user either way.
 *
 * Any locale that isn't Vietnamese renders in English.
 */
export function fmtTimeAgo(isoString: string, locale: string): string {
  const diffMs = Date.now() - new Date(isoString).getTime()
  const mins = Math.floor(diffMs / 60_000)
  const hours = Math.floor(mins / 60)
  const days = Math.floor(hours / 24)
  const isVi = locale === 'vi'
  if (days > 0) return isVi ? `${days} ngày trước` : `${days}d ago`
  if (hours > 0) return isVi ? `${hours} giờ trước` : `${hours}h ago`
  return isVi ? `${mins} phút trước` : `${mins}m ago`
}

/**
 * Where a gold row's value comes from. Every brand is valued at DOJI's price
 * (lib/scrape-gold), so an SJC holding needs telling. With no price stored the
 * row is valued at what was paid (#856).
 */
export const fmtGoldPriceSource = (updatedAt: string | null, isVi: boolean) =>
  updatedAt
    ? `${isVi ? 'Giá DOJI' : 'DOJI price'} · ${fmtTimeAgo(updatedAt, isVi ? 'vi' : 'en')}`
    : isVi ? 'Theo giá mua · chưa có giá vàng' : 'At cost · no gold price yet'

const COMPACT_UNITS = [
  { size: 1_000_000_000, digits: 1, vi: `${NBSP}tỷ`, en: 'B' },
  { size: 1_000_000, digits: 1, vi: `${NBSP}triệu`, en: 'M' },
  { size: 1_000, digits: 0, vi: `${NBSP}nghìn`, en: 'K' },
]

const roundTo = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits

/** fmtCompact without the ₫, for lists and scales that name the currency once. */
export const fmtCompactNumber = (n: number, locale: string) => {
  const abs = Math.abs(n)
  const isVi = locale === 'vi'
  // The unit is chosen by the figure as it will be written: 999,950,000 rounds
  // to 1000.0 million, which reads as 1 billion.
  const unit = COMPACT_UNITS.find((_, i) => {
    const smaller = COMPACT_UNITS[i + 1] ?? { size: 1, digits: 0 }
    return roundTo(abs / smaller.size, smaller.digits) >= 1000
  })
  if (!unit) return (Math.round(n) + 0).toLocaleString('vi-VN')
  const value = roundTo(abs / unit.size, unit.digits)
  return (n < 0 ? '-' : '') + (isVi
    ? value.toLocaleString('vi-VN') + unit.vi
    : value.toFixed(unit.digits) + unit.en)
}

/**
 * Compact money for dense lists: "15,5 triệu ₫", "350 nghìn ₫", "1,2 tỷ ₫", or
 * "15.5M ₫", "350K ₫", "1.2B ₫" in English.
 */
export const fmtCompact = (n: number, locale: string) => fmtCompactNumber(n, locale) + DONG
