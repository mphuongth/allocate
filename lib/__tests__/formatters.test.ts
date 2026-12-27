import { describe, it, expect, vi, afterEach } from 'vitest'
import {fmt, fmtCompact, fmtNav, fmtUnits, fmtPct, fmtTimeAgo, fmtGoldUnits, fmtShare, fmtRate} from '../formatters'

describe('fmt', () => {
  it('formats whole VND amounts with vi-VN thousands separator', () => {
    expect(fmt(1000000)).toBe('1.000.000\u00a0₫')
  })
  it('rounds fractional values', () => {
    expect(fmt(1000.7)).toBe('1.001\u00a0₫')
    expect(fmt(1000.3)).toBe('1.000\u00a0₫')
  })
  it('formats zero', () => {
    expect(fmt(0)).toBe('0\u00a0₫')
  })
  it('formats negative values', () => {
    expect(fmt(-500000)).toBe('-500.000\u00a0₫')
  })
  it('formats large values (billions)', () => {
    expect(fmt(1_000_000_000)).toBe('1.000.000.000\u00a0₫')
  })
})

describe('fmtNav', () => {
  it('always shows exactly 2 decimal places', () => {
    expect(fmtNav(25219)).toBe('25.219,00\u00a0₫')
    expect(fmtNav(25219.5)).toBe('25.219,50\u00a0₫')
  })
  it('makes whole-number NAV values unambiguous (comma suffix shows it is not a decimal)', () => {
    const result = fmtNav(25219)
    expect(result).toContain(',00')
  })
  it('formats zero with decimals', () => {
    expect(fmtNav(0)).toBe('0,00\u00a0₫')
  })
})

describe('fmtUnits', () => {
  it('formats whole units without decimals', () => {
    expect(fmtUnits(2879)).toBe('2.879')
  })
  it('formats fractional units with up to 2 decimal places', () => {
    expect(fmtUnits(2878.83)).toBe('2.878,83')
  })
  it('drops trailing zeros beyond 2 places', () => {
    expect(fmtUnits(2878.8)).toBe('2.878,8')
  })
  it('formats zero', () => {
    expect(fmtUnits(0)).toBe('0')
  })
})

describe('fmtGoldUnits', () => {
  it('shows the quantity as it is, without rounding it', () => {
    expect(fmtGoldUnits(9.2, true)).toBe('9,2 chỉ')
    expect(fmtGoldUnits(0.25, true)).toBe('0,25 chỉ')
    expect(fmtGoldUnits(12.5, true)).toBe('12,5 chỉ')
    expect(fmtGoldUnits(1 - 0.9, true)).toBe('0,1 chỉ')
  })
  it('uses chỉ in English too, with dot decimals', () => {
    expect(fmtGoldUnits(1, false)).toBe('1 chỉ')
    expect(fmtGoldUnits(1234.5, false)).toBe('1,234.5 chỉ')
  })
})

describe('fmtPct', () => {
  it('prefixes positive values with +', () => {
    expect(fmtPct(12.5)).toBe('+12.50%')
  })
  it('does not prefix negative values', () => {
    expect(fmtPct(-3.75)).toBe('-3.75%')
  })
  it('zero-percent-has-no-sign', () => {
    expect(fmtPct(0)).toBe('0.00%')
    expect(fmtPct(-0.001)).toBe('0.00%')
    expect(fmtPct(0.001)).toBe('0.00%')
    // The smallest figures that still print as something keep their sign.
    expect(fmtPct(-0.01)).toBe('-0.01%')
    expect(fmtPct(1.5)).toBe('+1.50%')
    expect(fmtPct(-1.5)).toBe('-1.50%')
  })
  it('always shows 2 decimal places', () => {
    expect(fmtPct(1)).toBe('+1.00%')
  })
})

// The "NAV updated N ago" label under the net-worth figure. It was copied
// byte-for-byte into DashboardClient and DesktopNetWorthPanel, so neither copy
// had any coverage of its Vietnamese output (#569).
describe('fmtTimeAgo', () => {
  const NOW = new Date('2026-07-29T12:00:00Z')
  const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
  const MIN = 60_000
  const HOUR = 60 * MIN
  const DAY = 24 * HOUR

  const withClock = (fn: () => void) => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    fn()
  }

  afterEach(() => vi.useRealTimers())

  it('reads minutes in English and Vietnamese', () => {
    withClock(() => {
      expect(fmtTimeAgo(ago(5 * MIN), 'en')).toBe('5m ago')
      expect(fmtTimeAgo(ago(5 * MIN), 'vi')).toBe('5 phút trước')
    })
  })

  it('reads hours in English and Vietnamese', () => {
    withClock(() => {
      expect(fmtTimeAgo(ago(3 * HOUR), 'en')).toBe('3h ago')
      expect(fmtTimeAgo(ago(3 * HOUR), 'vi')).toBe('3 giờ trước')
    })
  })

  it('reads days in English and Vietnamese', () => {
    withClock(() => {
      expect(fmtTimeAgo(ago(2 * DAY), 'en')).toBe('2d ago')
      expect(fmtTimeAgo(ago(2 * DAY), 'vi')).toBe('2 ngày trước')
    })
  })

  it('reports the largest whole unit, not a rounded one', () => {
    withClock(() => {
      // 90 minutes is an hour and a half — "1h ago", never "2h ago".
      expect(fmtTimeAgo(ago(90 * MIN), 'en')).toBe('1h ago')
      expect(fmtTimeAgo(ago(47 * HOUR), 'en')).toBe('1d ago')
    })
  })

  it('falls back to minutes for anything under an hour, including just now', () => {
    withClock(() => {
      expect(fmtTimeAgo(ago(0), 'en')).toBe('0m ago')
      expect(fmtTimeAgo(ago(59 * MIN), 'vi')).toBe('59 phút trước')
    })
  })

  it('treats any locale that is not Vietnamese as English', () => {
    withClock(() => {
      expect(fmtTimeAgo(ago(5 * MIN), 'fr')).toBe('5m ago')
    })
  })
})

describe('money in the interface', () => {
  it('compact-money-vietnamese', () => {
    // Exact strings, non-breaking spaces written as "_".
    const compact = (n: number, locale: string) => fmtCompact(n, locale).replaceAll('\u00a0', '_')
    const cases: [number, string, string][] = [
      [15_500_000, '15,5_triệu_₫', '15.5M_₫'],
      [350_000, '350_nghìn_₫', '350K_₫'],
      [1_200_000_000, '1,2_tỷ_₫', '1.2B_₫'],
      [5_000_000, '5_triệu_₫', '5.0M_₫'],
      [0, '0_₫', '0_₫'],
      [-0.4, '0_₫', '0_₫'],
      [999, '999_₫', '999_₫'],
      [-8_400_000, '-8,4_triệu_₫', '-8.4M_₫'],
      // Rounding that reaches the next unit moves to it.
      [999.6, '1_nghìn_₫', '1K_₫'],
      [999_499, '999_nghìn_₫', '999K_₫'],
      [999_950, '1_triệu_₫', '1.0M_₫'],
      [999_949_999, '999,9_triệu_₫', '999.9M_₫'],
      [999_950_000, '1_tỷ_₫', '1.0B_₫'],
      [1_234_500_000_000, '1.234,5_tỷ_₫', '1234.5B_₫'],
    ]
    for (const [n, vi, en] of cases) {
      expect(compact(n, 'vi'), `${n} vi`).toBe(vi)
      expect(compact(n, 'en'), `${n} en`).toBe(en)
    }
    // ₫ after the number, in the full forms too.
    for (const text of [fmt(1_000_000), fmt(-5), fmtNav(12_345.6), fmtCompact(1, 'vi'), fmtCompact(1, 'en')]) {
      expect(text).toMatch(/^-?[\d.,]+\u00a0₫$/)
    }
  })
})

describe('percentages in the reader\'s own notation', () => {
  it('uses a decimal comma in Vietnamese only', () => {
    expect(fmtPct(6.72, true)).toBe('+6,72%')
    expect(fmtPct(6.72)).toBe('+6.72%')
    expect(fmtPct(-0.001, true)).toBe('0,00%')
    expect(fmtShare(3.61, true)).toBe('3,6%')
    expect(fmtShare(39.4, true)).toBe('39%')
    expect(fmtRate(4.5, true)).toBe('4,5%/năm')
    expect(fmtRate('4.5', false)).toBe('4.5%/yr')
  })
})
