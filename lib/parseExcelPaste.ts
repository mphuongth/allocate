import { fundUnitRule, roundUnits, type UnitRule } from './fundUnits'
import { isFutureInvestmentDate } from './dates'
import { validateDate } from './validation'

/** Why a pasted row can't be imported. Translated as `transactions.importError_<code>`. */
type ImportRowError =
  | 'header'
  | 'tooFewColumns'
  | 'badDate'
  | 'futureDate'
  | 'badNumber'
  | 'ambiguousNumber'
  | 'notPositive'
  | 'mismatch'
  | 'badMaturity'
  | 'rateMissing'

export type ImportKind = 'fund' | 'bank' | 'gold'
export type ImportField = 'date' | 'amount' | 'price' | 'units' | 'rate' | 'maturity' | 'note'
/** What each pasted column holds, left to right; null for one that is ignored. */
export type ColumnMapping = (ImportField | null)[]

/** The columns of each kind, in the order the template puts them. */
export const IMPORT_FIELDS: Record<ImportKind, ImportField[]> = {
  fund: ['date', 'amount', 'price', 'units'],
  bank: ['date', 'amount', 'rate', 'maturity', 'note'],
  gold: ['date', 'amount', 'price', 'units', 'note'],
}
/** A purchase's three numbers. Any two give the third. */
const PURCHASE_FIELDS = ['amount', 'price', 'units'] as const
type PurchaseField = typeof PURCHASE_FIELDS[number]

/** Whether these fields are enough to record a row of this kind. */
const isEnough = (kind: ImportKind, has: (f: ImportField) => boolean) =>
  has('date') && (kind === 'bank' ? has('amount') : PURCHASE_FIELDS.filter(has).length >= 2)

export interface ParsedRow {
  investment_date: string
  amount_vnd: number
  /** NAV or price per chỉ. Null, like the units, for a deposit; NaN when unreadable. */
  unit_price: number | null
  units: number | null
  interest_rate: number | null
  expiry_date: string | null
  notes: string | null
  /** The number the row left out, worked out from the other two. */
  computed?: PurchaseField
  /** The row as pasted, to show wherever a value above could not be read. */
  cells: string[]
  error?: ImportRowError
}

// The same digits mean different numbers depending on who typed them: "1.151" is
// 1151 in Vietnamese style and 1.151 in English style. A cell therefore parses to
// one reading per style, and a missing reading means "not a number in that style".
type NumberStyle = 'vi' | 'en'
type Readings = Partial<Record<NumberStyle, number>>

const STYLES: { style: NumberStyle; pattern: RegExp; group: RegExp; decimal: string }[] = [
  { style: 'vi', pattern: /^(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+)(?:,\d+)?$/, group: /\./g, decimal: ',' },
  { style: 'en', pattern: /^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d+)?$/, group: /,/g, decimal: '.' },
]

/** Amounts carry a purchase fee, so amount ÷ NAV only has to land near the units. */
const UNITS_TOLERANCE = 0.05

function readNumber(cell: string): Readings {
  let text = cell
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(/\u2212/g, '-')
    .trim()
    .replace(/^(-?) ?(?:vnđ|vnd|đ|₫) ?/i, '$1')
    .replace(/ ?(?:vnđ|vnd|đ|₫)$/i, '')
  const negative = /^- ?(.+)$/.exec(text) ?? /^\((.+)\)$/.exec(text)
  if (negative) text = negative[1]
  // Spaces may group thousands ("1 000 000"); anywhere else they mean the cell
  // holds more than one number, and joining those would invent a value.
  if (/^[1-9]\d{0,2}(?: \d{3})+(?:[.,]\d+)?$/.test(text)) text = text.replace(/ /g, '')

  const readings: Readings = {}
  for (const { style, pattern, group, decimal } of STYLES) {
    if (!pattern.test(text)) continue
    const value = Number(text.replace(group, '').replace(decimal, '.'))
    readings[style] = negative ? -value : value
  }
  return readings
}

/** "1.151" reads two ways; "1000" and "11,51" read one. */
function isAmbiguous({ vi, en }: Readings): boolean {
  return vi !== undefined && en !== undefined && vi !== en
}

const distinct = ({ vi, en }: Readings) => [...new Set([vi, en])].filter((v) => v !== undefined)

function unitsMatch(amount: number, nav: number, units: number): boolean {
  return Math.abs(Math.abs(amount / nav / units) - 1) <= UNITS_TOLERANCE + 1e-9
}

/**
 * Settles [amount, NAV, units], or returns null when the row leaves more than one
 * plausible answer. `others` are cells that aren't imported but show the row's style.
 */
function resolveNumbers(cells: Readings[], others: Readings[]): number[] | null {
  const [amounts, navs, units] = cells.map(distinct)
  const candidates = amounts.flatMap((a) => navs.flatMap((n) => units.map((u) => [a, n, u])))
  if (candidates.length === 1) return candidates[0]

  const provenStyles = new Set(
    [...cells, ...others].flatMap(({ vi, en }) => {
      if (vi !== undefined && en === undefined) return ['vi' as const]
      if (en !== undefined && vi === undefined) return ['en' as const]
      return []
    }),
  )
  const [style] = provenStyles
  const styled = provenStyles.size === 1 ? cells.map((c) => c[style] as number) : null

  // A wrong reading is off by 1000x, so arithmetic is the stronger witness: the
  // row's style decides only while the numbers don't contradict it.
  if (styled && unitsMatch(styled[0], styled[1], styled[2])) return styled
  const matching = candidates.filter(([a, n, u]) => unitsMatch(a, n, u))
  if (matching.length === 1) return matching[0]
  return matching.length === 0 ? styled : null
}

/**
 * Settles the two numbers a row has and works out the one it lacks. With no third
 * number to check against, only the row's own style decides between two readings.
 */
function completeNumbers(cells: Readings[], missing: number, others: Readings[], rule: UnitRule): number[] | null {
  const given = cells.filter((_, i) => i !== missing)
  const styles = new Set([...given, ...others].flatMap((c) => {
    if (c.vi === undefined || c.en === undefined) return c.vi === c.en ? [] : [c.vi === undefined ? 'en' as const : 'vi' as const]
    // "500.000" as an amount can only group thousands: a đồng has no fraction.
    if (c === cells[0] && missing !== 0 && c.vi !== c.en) return [c.vi > c.en ? 'vi' as const : 'en' as const]
    return []
  }))
  const [style] = styles
  const read = (c: Readings) => (isAmbiguous(c) ? (styles.size === 1 ? c[style] : undefined) : distinct(c)[0])
  const [amount, price, units] = cells.map(read)
  const round = (n: number, step: number) => Math.round(n * step) / step
  if (missing === 0) return price === undefined || units === undefined ? null : [Math.round(price * units), price, units]
  if (missing === 1) return amount === undefined || units === undefined ? null : [amount, units > 0 ? round(amount / units, 100) : 0, units]
  return amount === undefined || price === undefined ? null : [amount, price, price > 0 ? roundUnits(amount / price, rule) : 0]
}

/** Day/month/year or month/year → ISO, or '' unless it is a real calendar date. */
function parseDate(cell: string): string {
  const [, d, m, y] = /^(?:(\d{1,2})\/)?(\d{1,2})\/(\d{4})$/.exec(cell) ?? []
  const iso = y ? `${y}-${m.padStart(2, '0')}-${(d ?? '1').padStart(2, '0')}` : cell
  try {
    return validateDate(iso, 'investment_date')
  } catch {
    return ''
  }
}

// Order matters: "Ngày đáo hạn" is a maturity before it is a date.
const HEADER_WORDS: [ImportField, RegExp][] = [
  ['maturity', /đáo hạn|maturity/],
  ['rate', /lãi suất|rate/],
  ['price', /nav|đơn giá|giá mỗi|price/],
  ['units', /ccq|số lượng|số chỉ|units|quantity/],
  ['amount', /tiền chuyển|số tiền|amount/],
  ['note', /ngân hàng|bank|nơi mua|bought|ghi chú|note/],
  ['date', /ngày|tháng|date|month/],
]

function splitRows(raw: string): string[][] {
  // Drop blank lines rather than trimming the paste: a leading or trailing tab is an
  // empty cell, and losing it shifts every number into its neighbour's column.
  return raw
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => line.split('\t').map((cell) => cell.trim()))
}

/** Which column is which: by the header row when it names them, else by position. */
export function guessMapping(raw: string, kind: ImportKind): ColumnMapping {
  const rows = splitRows(raw)
  const width = Math.max(0, ...rows.map((r) => r.length))
  const fields = IMPORT_FIELDS[kind]

  const taken = new Set<ImportField>()
  const named = Array.from({ length: width }, (_, i) => {
    const text = (rows[0]?.[i] ?? '').normalize('NFC').toLowerCase()
    const field = HEADER_WORDS.find(([, words]) => words.test(text))?.[0]
    if (!field || !fields.includes(field) || taken.has(field)) return null
    taken.add(field)
    return field
  })
  if (isEnough(kind, (f) => taken.has(f))) return named

  // Five fund columns are the layout this import began with: the third is the
  // matched amount, which is not recorded.
  const byPosition: ColumnMapping = kind === 'fund' && width >= 5 ? ['date', 'amount', null, 'price', 'units'] : fields
  return Array.from({ length: width }, (_, i) => byPosition[i] ?? null)
}

const EMPTY_ROW = { investment_date: '', amount_vnd: NaN, unit_price: null, units: null, interest_rate: null, expiry_date: null, notes: null }

function parsePurchase(date: string, numbers: string[], others: string[], rule: UnitRule): Omit<ParsedRow, 'cells' | 'notes'> {
  const cells = numbers.map(readNumber)
  const missing = numbers.filter((n) => n === '').length === 1 ? numbers.indexOf('') : -1
  const unreadable = cells.some((c, i) => i !== missing && distinct(c).length === 0)
  const resolved = unreadable ? null
    : missing < 0 ? resolveNumbers(cells, others.map(readNumber))
      : completeNumbers(cells, missing, others.map(readNumber), rule)
  // An undecided cell stays NaN: showing either reading would be the guess.
  const [amount_vnd, unit_price, units] =
    resolved ?? cells.map((c) => (isAmbiguous(c) ? NaN : (distinct(c)[0] ?? NaN)))

  let error: ImportRowError | undefined
  if (!date) error = 'badDate'
  else if (isFutureInvestmentDate(date)) error = 'futureDate'
  else if (unreadable) error = 'badNumber'
  else if (!resolved) error = 'ambiguousNumber'
  else if (resolved.some((n) => n <= 0)) error = 'notPositive'
  else if (!unitsMatch(amount_vnd, unit_price, units)) error = 'mismatch'
  return {
    investment_date: date, amount_vnd, unit_price, units, interest_rate: null, expiry_date: null, error,
    ...(resolved && missing >= 0 && { computed: PURCHASE_FIELDS[missing] }),
  }
}

function parseDeposit(date: string, amount: string, rate: string, maturity: string): Omit<ParsedRow, 'cells' | 'notes'> {
  // "500.000" reads as 500 or 500000, with no NAV to settle it. There is no
  // fraction of a đồng, so the separator groups thousands: the larger one.
  const amount_vnd = Math.max(...distinct(readNumber(amount)))
  const readable = Number.isInteger(amount_vnd)
  // A percentage has no thousands, so either separator is the decimal.
  const rateText = /^(\d{1,2}(?:[.,]\d+)?) ?%?$/.exec(rate)?.[1]
  const interest_rate = rateText ? Number(rateText.replace(',', '.')) : null
  // A month alone would invent the day the money comes back.
  const expiry_date = /^\d{1,2}\/\d{4}$/.test(maturity) ? null : parseDate(maturity) || null

  let error: ImportRowError | undefined
  if (!date) error = 'badDate'
  else if (isFutureInvestmentDate(date)) error = 'futureDate'
  else if (!readable || (rate !== '' && interest_rate === null)) error = 'badNumber'
  else if (amount_vnd <= 0) error = 'notPositive'
  else if (maturity !== '' && (!expiry_date || expiry_date <= date)) error = 'badMaturity'
  // A term deposit is valued by its rate; the form asks for it too.
  else if (expiry_date && !interest_rate) error = 'rateMissing'
  return { investment_date: date, amount_vnd: readable ? amount_vnd : NaN, unit_price: null, units: null, interest_rate, expiry_date, error }
}

function parseRow(cols: string[], index: number, kind: ImportKind, mapping: ColumnMapping, rule: UnitRule): ParsedRow {
  const at = (field: ImportField) => mapping.indexOf(field)
  const cell = (field: ImportField) => cols[at(field)] ?? ''
  if (!isEnough(kind, (f) => at(f) >= 0 && at(f) < cols.length)) {
    return { ...EMPTY_ROW, cells: cols, error: 'tooFewColumns' }
  }

  const date = parseDate(cell('date'))
  const numbers = kind === 'bank' ? [cell('amount')] : [cell('amount'), cell('price'), cell('units')]
  if (index === 0 && !date && numbers.every((c) => distinct(readNumber(c)).length === 0)) {
    return { ...EMPTY_ROW, cells: cols, error: 'header' }
  }
  const row = kind === 'bank'
    ? parseDeposit(date, cell('amount'), cell('rate'), cell('maturity'))
    : parsePurchase(date, numbers, cols.filter((_, i) => !mapping[i]), rule)
  return { ...row, notes: cell('note') || null, cells: cols }
}

/**
 * One result per non-blank line, so a row that can't be imported is never dropped unseen.
 * `rule` is the fund's own, for units the file leaves out; stated units stay as they are.
 */
export function parseExcelPaste(
  raw: string, kind: ImportKind = 'fund', mapping = guessMapping(raw, kind), rule: UnitRule = fundUnitRule({}),
): ParsedRow[] {
  return splitRows(raw).map((cols, i) => parseRow(cols, i, kind, mapping, rule))
}
