import { fundUnitRule } from '../fundUnits'
import { describe, it, expect } from 'vitest'
import { guessMapping, parseExcelPaste } from '../parseExcelPaste'
import { addDaysIso, todayIso } from '../dates'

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

  it('keeps rows without enough columns, marked as such', () => {
    const [row] = parseExcelPaste('2023-07-15\t5000000')
    expect(row.error).toBe('tooFewColumns')
    expect(row.cells).toEqual(['2023-07-15', '5000000'])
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

  it.each([
    ['amount', { amount: 1_000_180 }],
    ['nav', { nav: 85_984.52 }],
    ['units', { units: 11.63 }],
  ] as const)('works out an empty %s cell from the other two', (field, expected) => {
    const cells = { amount: '1.000.000', nav: '86.000,00', units: '11,63', [field]: '' }
    const row = numbers(cells.amount, cells.nav, cells.units)
    expect(row).toMatchObject(expected)
    expect(row.error).toBeUndefined()
  })

  it('refuses a row with two of the three empty', () => {
    expect(numbers('1.000.000', '', '').error).toBe('badNumber')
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

describe('parseExcelPaste — rows that need a second look (#822)', () => {
  it.each([
    ['exact', '1000000', '10000', '100', undefined],
    ['a purchase fee inside 5%', '1000000', '10000', '98', undefined],
    ['exactly 5% over', '1050000', '10000', '100', undefined],
    ['exactly 5% under', '950000', '10000', '100', undefined],
    ['just over 5%', '1051000', '10000', '100', 'mismatch'],
    ['just under -5%', '949000', '10000', '100', 'mismatch'],
    ['ten times off', '10000000', '23375.28', '42.78', 'mismatch'],
    ['a clear style whose values still disagree', '1.000.000', '86.000,00', '1151', 'mismatch'],
  ])('checks amount ÷ NAV against the units — %s', (_what, amount, nav, units, error) => {
    expect(numbers(amount, nav, units).error).toBe(error)
  })

  it('keeps the values of a mismatched row, so the user can see what is off', () => {
    expect(numbers('10000000', '10000', '100')).toEqual({ amount: 10000000, nav: 10000, units: 100, error: 'mismatch' })
  })

  it('marks a header row as skipped and still reads the rows under it', () => {
    const rows = parseExcelPaste(['Tháng\tTiền chuyển\tTiền khớp\tNAV\tCCQ', makeRow('2023-07-15')].join('\n'))
    expect(rows.map((r) => r.error)).toEqual(['header', undefined])
  })

  it('does not mistake a header spelled with slashes for a date', () => {
    expect(parseExcelPaste('Ngày/Tháng/Năm\tTiền\tTiền khớp\tNAV\tCCQ')[0].error).toBe('header')
  })

  it('only calls the first row a header; text further down is an unreadable row', () => {
    const rows = parseExcelPaste([makeRow('2023-07-15'), 'Tổng\tabc\t\tabc\tabc'].join('\n'))
    expect(rows[1].error).toBe('badDate')
  })

  it('does not call a first row holding numbers a header', () => {
    expect(parseExcelPaste(makeRow('Tháng 7'))[0].error).toBe('badDate')
  })

  it.each(['31/2/2023', '7/15/2023', '13/2023', '2023-02-30', '15/7/23', '1/2/3/4'])('refuses the impossible date %s', (date) => {
    const [row] = parseExcelPaste(makeRow(date))
    expect(row.error).toBe('badDate')
    expect(row.investment_date).toBe('')
  })

  it('ignores blank lines, including a row of empty cells', () => {
    const raw = [makeRow('2023-07-15'), '', '\t\t\t\t', makeRow('2023-08-15')].join('\r\n')
    expect(parseExcelPaste(raw)).toHaveLength(2)
  })
})

describe('parseExcelPaste — which column is which (#864)', () => {
  it('follows the names in the header row, in any order', () => {
    const raw = 'NAV\tGhi chú\tCCQ\tNgày\tSố tiền\n25.000,00\tx\t400\t15/1/2026\t10.000.000'
    expect(guessMapping(raw, 'fund')).toEqual(['price', null, 'units', 'date', 'amount'])
    expect(parseExcelPaste(raw)[1]).toMatchObject({ investment_date: '2026-01-15', amount_vnd: 10_000_000, unit_price: 25_000, units: 400, error: undefined })
  })

  it('reads four fund columns without the skipped one', () => {
    expect(parseExcelPaste('15/1/2026\t10000000\t25000\t400')[0]).toMatchObject({ unit_price: 25_000, units: 400, error: undefined })
  })

  it('uses the columns it is told to', () => {
    const [row] = parseExcelPaste('400\t25000\t10000000\t15/1/2026', 'fund', ['units', 'price', 'amount', 'date'])
    expect(row).toMatchObject({ investment_date: '2026-01-15', amount_vnd: 10_000_000, unit_price: 25_000, units: 400, error: undefined })
  })

  it('refuses the rows while two needed columns are not mapped', () => {
    expect(parseExcelPaste('15/1/2026\t10000000\t25000\t400', 'fund', ['date', 'amount', null, null])[0].error).toBe('tooFewColumns')
  })

  // Reported: a table with a date, an amount and a NAV but no units was refused whole.
  it.each([
    ['by position', '15/1/2026\t10.000.000\t25.000'],
    ['by header', 'Ngày\tNAV\tSố tiền\n15/1/2026\t25.000\t10.000.000'],
    ['with the units cell left blank', '15/1/2026\t10.000.000\t25.000\t'],
  ])('works out the units of a table without them, %s', (_how, raw) => {
    const row = parseExcelPaste(raw).at(-1)
    expect(row).toMatchObject({ amount_vnd: 10_000_000, unit_price: 25_000, units: 400, computed: 'units' })
    expect(row?.error).toBeUndefined()
  })

  it('reads a grouped amount as thousands, and the NAV in the same style', () => {
    expect(parseExcelPaste('15/1/2026\t500.000\t24.100')[0]).toMatchObject({ amount_vnd: 500_000, unit_price: 24_100, units: 20.75 })
  })

  it('does not guess a NAV that reads two ways', () => {
    expect(parseExcelPaste('15/1/2026\t500000\t24.100')[0].error).toBe('ambiguousNumber')
  })

  it.each([['a NAV of zero', '10000000\t0'], ['units that round to none', '1\t25000']])('refuses %s', (_what, cells) => {
    expect(parseExcelPaste(`15/1/2026\t${cells}`)[0].error).toBe('notPositive')
  })

  it('works out the units of gold', () => {
    expect(parseExcelPaste('15/1/2026\t16.000.000\t8.000.000\t\tSJC', 'gold')[0]).toMatchObject({ units: 2, computed: 'units', notes: 'SJC' })
  })
})

describe('parseExcelPaste — deposits and gold (#864)', () => {
  const deposit = (...cells: string[]) => parseExcelPaste(cells.join('\t'), 'bank')[0]

  it.each([
    ['a term deposit', ['15/1/2026', '50.000.000', '5,5', '15/7/2026', 'VCB'], { amount_vnd: 50_000_000, interest_rate: 5.5, expiry_date: '2026-07-15', notes: 'VCB', error: undefined }],
    ['a rate with a dot and a percent sign', ['15/1/2026', '50000000', '5.5%', '2026-07-15'], { interest_rate: 5.5, expiry_date: '2026-07-15', error: undefined }],
    ['a flexible deposit', ['15/1/2026', '50000000'], { interest_rate: null, expiry_date: null, notes: null, error: undefined }],
    // No NAV to check "500.000" against, and nobody deposits 500 đồng.
    ['an amount that could be read as a decimal', ['15/1/2026', '500.000'], { amount_vnd: 500_000, error: undefined }],
    ['no units and no price', ['15/1/2026', '50000000'], { unit_price: null, units: null }],
  ])('reads %s', (_what, cells, expected) => {
    expect(deposit(...cells)).toMatchObject(expected)
  })

  it.each([
    ['a maturity without a rate', ['15/1/2026', '50000000', '', '15/7/2026'], 'rateMissing'],
    ['a maturity before the start', ['15/1/2026', '50000000', '6', '15/1/2025'], 'badMaturity'],
    ['a maturity without a day', ['15/1/2026', '50000000', '6', '7/2026'], 'badMaturity'],
    ['a rate that is not one', ['15/1/2026', '50000000', '6 tháng'], 'badNumber'],
    ['a fraction of a đồng', ['15/1/2026', '10,5'], 'badNumber'],
    ['no amount', ['15/1/2026', ''], 'badNumber'],
    ['zero', ['15/1/2026', '0'], 'notPositive'],
    ['a date that is not one', ['31/2/2026', '50000000'], 'badDate'],
  ])('refuses %s', (_what, cells, error) => {
    expect(deposit(...cells).error).toBe(error)
  })

  it('reads gold like a fund: amount ÷ price must give the quantity', () => {
    expect(parseExcelPaste('15/1/2026\t30.000.000\t15.000.000\t2\tPNJ', 'gold')[0]).toMatchObject({ unit_price: 15_000_000, units: 2, notes: 'PNJ', error: undefined })
    expect(parseExcelPaste('15/1/2026\t30.000.000\t15.000.000\t3', 'gold')[0].error).toBe('mismatch')
  })
})

describe('parseExcelPaste — a date still to come (#930)', () => {
  const today = todayIso()
  const tomorrow = addDaysIso(today, 1)

  it('excel-future-date', () => {
    expect(parseExcelPaste(`${tomorrow}\t10000000\t25000\t400`)[0].error).toBe('futureDate')
    expect(parseExcelPaste(`${tomorrow}\t50000000`, 'bank')[0].error).toBe('futureDate')
    expect(parseExcelPaste(`${today}\t10000000\t25000\t400`)[0].error).toBeUndefined()
    // Only the start date: a deposit is meant to mature later.
    expect(parseExcelPaste(`${today}\t50000000\t6\t${addDaysIso(today, 180)}`, 'bank')[0].error).toBeUndefined()
  })
})

// The file has the money and the NAV, and leaves the units to the app.
describe('units worked out by the fund\'s own rule', () => {
  const units = (amount: string, nav: string, fund: { code?: string; type?: string }) =>
    parseExcelPaste(makeRow('7/2023', amount, '', nav, ''), 'fund', undefined, fundUnitRule(fund))[0].units

  it.each([
    ['SSISCA rounds down', '10000000', '36130', { code: 'SSISCA' }, 276.77],
    ['VCBF rounds down', '10000000', '36130', { code: 'VCBF-TBF' }, 276.77],
    ['a fund with no rule of its own rounds to the nearest', '10000000', '36130', { code: 'DCDS' }, 276.78],
    ['an ETF is bought in whole units', '10000000', '36130', { code: 'E1VFVN30', type: 'etf' }, 276],
  ])('%s', (_what, amount, nav, fund, expected) => {
    expect(units(amount, nav, fund)).toBe(expected)
  })

  it('leaves units the file states as they are', () => {
    const [row] = parseExcelPaste(makeRow('7/2023', '10000000', '', '36130', '276,7783'), 'fund', undefined, fundUnitRule({ code: 'SSISCA' }))
    expect(row.units).toBe(276.7783)
  })
})
