import { validateDate } from './validation'

/** Why a pasted row can't be imported. Translated as `transactions.importError_<code>`. */
type ImportRowError =
  | 'header'
  | 'tooFewColumns'
  | 'badDate'
  | 'badNumber'
  | 'ambiguousNumber'
  | 'notPositive'
  | 'mismatch'

export interface ParsedRow {
  investment_date: string
  amount_vnd: number
  unit_price: number
  units: number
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

const COLUMN_COUNT = 5

function skippedRow(cells: string[], error: ImportRowError): ParsedRow {
  return { investment_date: '', amount_vnd: NaN, unit_price: NaN, units: NaN, cells, error }
}

function parseRow(cols: string[], index: number): ParsedRow {
  if (cols.length < COLUMN_COUNT) return skippedRow(cols, 'tooFewColumns')
  const investment_date = parseDate(cols[0])
  const cells = [cols[1], cols[3], cols[4]].map(readNumber)
  if (index === 0 && !investment_date && cells.every((c) => distinct(c).length === 0)) {
    return skippedRow(cols, 'header')
  }

  const unreadable = cells.some((c) => distinct(c).length === 0)
  const resolved = unreadable ? null : resolveNumbers(cells, [readNumber(cols[2])])
  // An undecided cell stays NaN: showing either reading would be the guess.
  const [amount_vnd, unit_price, units] =
    resolved ?? cells.map((c) => (isAmbiguous(c) ? NaN : (distinct(c)[0] ?? NaN)))

  let error: ImportRowError | undefined
  if (!investment_date) error = 'badDate'
  else if (unreadable) error = 'badNumber'
  else if (!resolved) error = 'ambiguousNumber'
  else if (resolved.some((n) => n <= 0)) error = 'notPositive'
  else if (!unitsMatch(amount_vnd, unit_price, units)) error = 'mismatch'
  return { investment_date, amount_vnd, unit_price, units, cells: cols, error }
}

/** One result per non-blank line, so a row that can't be imported is never dropped unseen. */
export function parseExcelPaste(raw: string): ParsedRow[] {
  // Drop blank lines rather than trimming the paste: a leading or trailing tab is an
  // empty cell, and losing it shifts every number into its neighbour's column.
  return raw
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => line.split('\t').map((cell) => cell.trim()))
    .map(parseRow)
}
