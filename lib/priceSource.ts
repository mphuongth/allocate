import { fmtTimeAgo } from './formatters'

/**
 * The trial build has fixed sample prices (NEXT_PUBLIC_SAMPLE_PRICES): nothing on
 * screen may then name an outside source or claim a sync with one.
 */
export const samplePrices = () => Boolean(process.env.NEXT_PUBLIC_SAMPLE_PRICES)

// The time is when Cairn wrote the price down. It is not when a fund published its
// NAV or when a gold shop changed its board, so the words must not read that way.
const recorded = (at: string, isVi: boolean) =>
  isVi ? `ghi nhận ${fmtTimeAgo(at, 'vi')}` : `recorded ${fmtTimeAgo(at, 'en')}`

/** The line under the net worth: how fresh the fund prices behind it are. */
export const fmtFundPriceTime = (at: string, isVi: boolean) =>
  `${samplePrices() ? (isVi ? 'Giá mẫu' : 'Sample prices') : isVi ? 'Giá quỹ' : 'Fund prices'} · ${recorded(at, isVi)}`

/**
 * Where a gold row's value comes from. Every brand is valued at DOJI's price
 * (lib/scrape-gold), so an SJC holding needs telling. With no price stored the
 * row is valued at what was paid (#856).
 */
export const fmtGoldPriceSource = (at: string | null, isVi: boolean) =>
  at
    ? `${samplePrices() ? (isVi ? 'Giá mẫu' : 'Sample price') : isVi ? 'Giá DOJI' : 'DOJI price'} · ${recorded(at, isVi)}`
    : isVi ? 'Theo giá mua · chưa có giá vàng' : 'At cost · no gold price yet'
