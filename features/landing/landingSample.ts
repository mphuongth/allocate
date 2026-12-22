// What the two Overview mockups in the landing hero share: the app's colours and figures.

export const NAVY = '#0F2A4A'
export const LINE = '#e9e5dc'
export const CANVAS = '#faf8f4'
export const NAVY_TINT = '#eef2f8'
export const POS = '#047857'
export const POS_TINT = '#ecfdf5'
export const MUTED = '#78716c'
export const INK = '#18181b'

// Sample figures. Written as raw numbers and run through the app's own fmtCompact so the
// mockups can never show a money format the app doesn't produce.
export const NET_WORTH = 487_500_000
export const KPI_VALUES = { invested: 446_200_000, current: 487_500_000, assets: 512_400_000, liabilities: 24_900_000 }
export const GOALS = [
  { key: 'mockGoalRetirement', value: 215_400_000, target: 2_000_000_000, pct: 10.8 },
  { key: 'mockGoalHouse', value: 142_800_000, target: 500_000_000, pct: 28.6 },
  { key: 'mockGoalEmergency', value: 85_000_000, target: 100_000_000, pct: 85 },
] as const
