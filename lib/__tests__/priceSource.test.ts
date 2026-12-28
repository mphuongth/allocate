import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fmtFundPriceTime, fmtGoldPriceSource } from '../priceSource'

const NOW = new Date('2026-12-27T10:00:00Z')
const AT = '2026-12-27T08:00:00Z'

describe('where a price comes from, and when Cairn wrote it down', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

  it('names the source, and says the time is when it was recorded', () => {
    expect(fmtGoldPriceSource(AT, true)).toBe('Giá DOJI · ghi nhận 2 giờ trước')
    expect(fmtGoldPriceSource(AT, false)).toBe('DOJI price · recorded 2h ago')
    expect(fmtFundPriceTime(AT, true)).toBe('Giá quỹ · ghi nhận 2 giờ trước')
    expect(fmtFundPriceTime(AT, false)).toBe('Fund prices · recorded 2h ago')
  })

  it('calls a sample price a sample, on every screen', () => {
    vi.stubEnv('NEXT_PUBLIC_SAMPLE_PRICES', '1')
    expect(fmtGoldPriceSource(AT, true)).toBe('Giá mẫu · ghi nhận 2 giờ trước')
    expect(fmtFundPriceTime(AT, true)).toBe('Giá mẫu · ghi nhận 2 giờ trước')
    expect(fmtFundPriceTime(AT, false)).toBe('Sample prices · recorded 2h ago')
  })

  it('says the asset is counted at what it cost when there is no price', () => {
    expect(fmtGoldPriceSource(null, true)).toBe('Theo giá mua · chưa có giá vàng')
    expect(fmtGoldPriceSource(null, false)).toBe('At cost · no gold price yet')
  })
})
