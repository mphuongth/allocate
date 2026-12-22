// Vietnamese-style number formatting for input fields.
//
// Convention (VN): thousands are grouped with '.', the decimal separator is ','.
// e.g. twenty-five thousand two hundred nineteen and a half → "25.219,5".
//
// The *canonical* value we keep in React state (and hand to Number()/the API)
// always uses '.' as the decimal separator and carries NO grouping — so every
// downstream `Number(x)` / `parseFloat(x)` keeps working unchanged. These
// helpers only bridge that canonical form to/from the VN display string.

/** Group a pure-digit string with '.' every three digits: "20000" → "20.000". */
function groupDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/** Canonical integer digits → VN display. "2000000" → "2.000.000". */
export function formatIntVN(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (digits === '') return ''
  return groupDigits(digits)
}

/** VN display (or legacy US) → canonical integer digits. "20.000" → "20000". */
export function parseIntVN(display: string): string {
  return display.replace(/\D/g, '')
}

/** Canonical decimal ("25219.5") → VN display ("25.219,5"). */
export function formatDecimalVN(raw: string): string {
  if (raw === '') return ''
  const dot = raw.indexOf('.')
  if (dot === -1) return groupDigits(raw.replace(/\D/g, ''))
  const intDigits = raw.slice(0, dot).replace(/\D/g, '')
  const decDigits = raw.slice(dot + 1).replace(/\D/g, '')
  return `${groupDigits(intDigits)},${decDigits}`
}

// One dot before exactly three digits: "25.219" is 25219 in Vietnamese and
// 25 point 219 in English. A leading zero settles it — nobody groups "0.125".
const TWO_READINGS = /^[1-9]\d{0,2}\.\d{3}$/
// Commas grouping thousands before a dot can only be the English form.
const ENGLISH = /^\d{1,3}(,\d{3})+\.\d+$/

/** The text of a number, without ₫ and spaces. */
const numberChars = (text: string) => text.replace(/[^0-9.,]/g, '')

/** Whether a dot in this text could be read as grouping or as the decimal. */
export function hasTwoReadings(text: string): boolean {
  return TWO_READINGS.test(numberChars(text))
}

/**
 * A decimal as a person writes it → canonical. A comma is the decimal separator
 * and the dots beside it are grouping: "25.219,5" → "25219.5". Without a comma, a
 * single dot is the decimal ("5.5" → "5.5"), except before exactly three digits,
 * where it groups thousands like every number the app writes ("25.219" → "25219").
 * Several dots are always grouping.
 *
 * `rate`: the number has no thousands, so a dot is always its decimal.
 */
export function parseDecimalVN(text: string, { rate = false }: { rate?: boolean } = {}): string {
  const chars = numberChars(text)
  if (ENGLISH.test(chars)) return chars.replace(/,/g, '')
  let comma = chars.indexOf(',')
  if (comma === -1 && chars.split('.').length === 2 && (rate || !TWO_READINGS.test(chars))) comma = chars.indexOf('.')
  if (comma === -1) return chars.replace(/\./g, '')
  const intPart = chars.slice(0, comma).replace(/\D/g, '')
  const decPart = chars.slice(comma + 1).replace(/\D/g, '')
  if (intPart === '' && decPart === '') return '' // a lone separator isn't a number
  return `${intPart}.${decPart}`
}
