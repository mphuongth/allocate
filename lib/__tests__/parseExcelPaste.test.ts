import { describe, it, expect } from 'vitest'
import { parseExcelPaste } from '../parseExcelPaste'

const makeRow = (date: string, amount = '5000000', skip = '4900000', nav = '25219', units = '198.2') =>
  [date, amount, skip, nav, units].join('\t')

describe('parseExcelPaste', () => {
  it('parses ISO date format (YYYY-MM-DD)', () => {
    const [row] = parseExcelPaste(makeRow('2023-07-15'))
    expect(row.investment_date).toBe('2023-07-15')
    expect(row.error).toBeUndefined()
  })

  it('parses D/M/YYYY full date format', () => {
    const [row] = parseExcelPaste(makeRow('15/7/2023'))
    expect(row.investment_date).toBe('2023-07-15')
  })

  it('zero-pads single-digit day and month in D/M/YYYY', () => {
    const [row] = parseExcelPaste(makeRow('5/3/2024'))
    expect(row.investment_date).toBe('2024-03-05')
  })

  it('parses M/YYYY month-only format to first of month', () => {
    const [row] = parseExcelPaste(makeRow('7/2023'))
    expect(row.investment_date).toBe('2023-07-01')
  })

  it('parses numeric columns correctly', () => {
    const [row] = parseExcelPaste(makeRow('2023-07-15', '5,000,000', '4,900,000', '25,219', '198.2'))
    expect(row.amount_vnd).toBe(5000000)
    expect(row.unit_price).toBe(25219)
    expect(row.units).toBe(198.2)
  })

  it('filters out rows with fewer than 5 columns', () => {
    const raw = '2023-07-15\t5000000\t4900000'
    expect(parseExcelPaste(raw)).toHaveLength(0)
  })

  it('sets error on rows with unparseable date', () => {
    const [row] = parseExcelPaste(makeRow('not-a-date'))
    expect(row.error).toBe('badDate')
  })

  it('sets error on rows with NaN amount', () => {
    const [row] = parseExcelPaste(makeRow('2023-07-15', 'abc'))
    expect(row.error).toBe('badNumber')
  })

  it('handles multi-row paste and returns correct count', () => {
    const raw = [makeRow('2023-07-15'), makeRow('2023-08-15'), makeRow('2023-09-15')].join('\n')
    expect(parseExcelPaste(raw)).toHaveLength(3)
  })

  it('trims leading/trailing whitespace from input', () => {
    const raw = `\n${makeRow('2023-07-15')}\n`
    expect(parseExcelPaste(raw)).toHaveLength(1)
  })
})

// Date | amount | (skipped column) | NAV | units
const numbers = (amount: string, nav: string, units: string, skip = '') => {
  const [row] = parseExcelPaste(makeRow('7/2023', amount, skip, nav, units))
  return { amount: row.amount_vnd, nav: row.unit_price, units: row.units, error: row.error }
}

describe('parseExcelPaste — number formats (#821)', () => {
  it('excel-vietnamese-numbers', () => {
    expect(numbers('1.000.000', '86.000,00', '11,51')).toEqual({ amount: 1000000, nav: 86000, units: 11.51, error: undefined })
    expect(numbers('1,000,000', '86,000.00', '11.51')).toEqual({ amount: 1000000, nav: 86000, units: 11.51, error: undefined })
    // Nothing in the row says which style "1.151" is, and no reading fits.
    expect(numbers('1000000', '86000', '1.151').error).toBe('ambiguousNumber')
  })

  it.each([
    // [what, amount, NAV, units, expected amount, expected NAV, expected units]
    ['no separators at all', '1000000', '100000', '10', 1000000, 100000, 10],
    ['the shorter decimal forms', '1.000.000', '86000,5', '11,6', 1000000, 86000.5, 11.6],
    ['a bare amount beside Vietnamese cells', '10000000', '23.375,28', '427,8', 10000000, 23375.28, 427.8],
    ['a bare amount beside English cells', '10000000', '23,375.28', '427.8', 10000000, 23375.28, 427.8],
    ['a leading-zero decimal, Vietnamese', '1.000.000', '2.000.000', '0,500', 1000000, 2000000, 0.5],
    ['a leading-zero decimal, English', '1,000,000', '2,000,000', '0.500', 1000000, 2000000, 0.5],
    ['four digits before three decimals is not grouping', '100.000.000', '86.000,00', '1162,791', 100000000, 86000, 1162.791],
  ])('reads %s', (_what, amount, nav, units, a, n, u) => {
    expect(numbers(amount, nav, units)).toEqual({ amount: a, nav: n, units: u, error: undefined })
  })

  it.each([
    ['a trailing đồng sign', '1.000.000 ₫', '86.000,00 ₫', '11,63'],
    ['đ glued to the number', '1.000.000đ', '86.000,00đ', '11,63'],
    ['a leading sign', '₫1.000.000', '₫ 86.000,00', '11,63'],
    ['VND and VNĐ', '1.000.000 VND', 'vnđ 86.000,00', '11,63'],
    ['padding from the accounting format', '  1.000.000 ', ' 86.000,00  ', ' 11,63 '],
    ['spaces as grouping', '1 000 000', '86 000,00', '11,63'],
    ['non-breaking spaces as grouping', '1\u00a0000\u00a0000', '86\u202f000,00', '11,63'],
    ['a carriage return after the last cell', '1.000.000', '86.000,00', '11,63\r'],
  ])('ignores %s', (_what, amount, nav, units) => {
    expect(numbers(amount, nav, units)).toEqual({ amount: 1000000, nav: 86000, units: 11.63, error: undefined })
  })

  it('reads each cell on its own when the row mixes styles but every cell is clear', () => {
    expect(numbers('1,000,000', '86.000,00', '11,63')).toEqual({ amount: 1000000, nav: 86000, units: 11.63, error: undefined })
  })

  describe('a cell like "11.628", readable either way', () => {
    it.each([
      ['Vietnamese', '1.000.000.000', '86.000', '11.628', 1000000000, 86000, 11628],
      ['English', '1,000,000,000', '86,000', '11,628', 1000000000, 86000, 11628],
    ])('follows the style of the other cells — %s', (_s, amount, nav, units, a, n, u) => {
      expect(numbers(amount, nav, units)).toEqual({ amount: a, nav: n, units: u, error: undefined })
    })

    it('takes the style from the skipped column too', () => {
      expect(numbers('500.000', '25.000', '20', '490.000,50')).toEqual({ amount: 500000, nav: 25000, units: 20, error: undefined })
      expect(numbers('500,000', '25,000', '20', '490,000.50')).toEqual({ amount: 500000, nav: 25000, units: 20, error: undefined })
    })

    it('is settled by amount ÷ NAV when only one reading fits', () => {
      expect(numbers('1000000', '86000', '11.628').units).toBe(11.628)
      expect(numbers('1000000', '86000', '11,628').units).toBe(11.628)
      expect(numbers('1000000000', '86000', '11.628').units).toBe(11628)
      expect(numbers('1000000', '86.000', '11,63').nav).toBe(86000)
    })

    it('lets the arithmetic overrule a style it contradicts', () => {
      // Amount and NAV are Vietnamese, but 11628 units would be 1000x too many.
      expect(numbers('1.000.000', '86.000,00', '11.628')).toEqual({ amount: 1000000, nav: 86000, units: 11.628, error: undefined })
    })

    it.each([
      ['two readings fit equally well', '1000000', '86.000', '11.628'],
      ['the style points at a reading that does not fit while two others do', '1.000.000', '86.000', '11.628'],
      ['every cell is ambiguous', '500.000', '25.000', '20'],
      ['every cell is ambiguous, with commas', '500,000', '25,000', '20'],
      ['the other cells disagree on style and nothing fits', '1.000.000', '86,000.00', '1.151'],
    ])('is an error when %s', (_what, amount, nav, units) => {
      expect(numbers(amount, nav, units).error).toBe('ambiguousNumber')
    })

    it('leaves the undecided value blank but keeps the ones it is sure of', () => {
      const row = numbers('1000000', '86000', '1.151')
      expect(row.units).toBeNaN()
      expect(row.amount).toBe(1000000)
    })
  })

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['a dash', '-'],
    ['text', 'abc'],
    ['digits followed by text', '5tr'],
    ['scientific notation', '1E+07'],
    ['an Excel overflow', '####'],
    ['a formula error', '#N/A'],
    ['broken grouping', '1.00.000'],
    ['a repeated decimal separator', '1.000,00,00'],
    ['grouping after the decimal separator', '1,00.000,5'],
    ['a trailing separator', '1000.'],
    ['two numbers in one cell', '11 51'],
  ])('refuses an amount that is %s', (_what, amount) => {
    expect(numbers(amount, '86.000,00', '11,63').error).toBe('badNumber')
  })

  it.each(['amount', 'nav', 'units'] as const)('refuses an empty %s cell', (field) => {
    const cells = { amount: '1.000.000', nav: '86.000,00', units: '11,63', [field]: '' }
    expect(numbers(cells.amount, cells.nav, cells.units).error).toBe('badNumber')
  })

  // The import only records purchases; the server drops these rows silently.
  it.each([
    ['a minus sign', '-1.000.000', -1000000],
    ['a typographic minus', '\u22121.000.000', -1000000],
    ['a minus before the currency', '-₫1.000.000', -1000000],
    ['a minus after the currency', '₫ -1.000.000', -1000000],
    ['accounting brackets', '(1.000.000)', -1000000],
    ['zero', '0', 0],
  ])('reads %s correctly, and refuses the row', (_what, amount, value) => {
    const row = numbers(amount, '86.000,00', '11,63')
    expect(row.amount).toBe(value)
    expect(row.error).toBe('notPositive')
  })

  it('does not shift the columns when the first date cell is empty', () => {
    const [row] = parseExcelPaste('\t1.000.000\t5.000\t86.000,00\t11,63\tghi chú')
    expect(row.error).toBe('badDate')
    expect(row.amount_vnd).toBe(1000000)
  })

  it('decides row by row, so one unclear row does not sink the rest', () => {
    const rows = parseExcelPaste([
      makeRow('7/2023', '1.000.000', '', '86.000,00', '11,63'),
      makeRow('8/2023', '1000000', '', '86000', '1.151'),
      makeRow('9/2023', '1,000,000', '', '86,000.00', '11.63'),
    ].join('\n'))
    expect(rows.map((r) => r.error)).toEqual([undefined, 'ambiguousNumber', undefined])
    expect(rows[2].unit_price).toBe(86000)
  })
})
