// What the two Overview mockups in the landing hero share: the app's colours and figures.

export const NAVY = '#122b45'
export const LINE = '#e3e1d9'
export const CANVAS = '#f7f6f2'
export const NAVY_TINT = '#edf1f6'
export const POS = '#08795b'
export const POS_TINT = '#eaf4ef'
export const MUTED = '#59636b'
export const INK = '#202a33'
export const INK_2 = '#3a4650'

// The demo account's own figures, the ones "Try with sample data" opens on, on the day
// the mockups name: deposits earn a little every day. Raw numbers, run through the app's
// own formatters; every total, balance and percentage below is worked out from these.
const ASSETS = 1_397_131_123
const LIABILITIES = 228_854_174
const LENT = 30_000_000
const CONTRIBUTED = 1_279_000_000

export const NET_WORTH = ASSETS - LIABILITIES
// Money lent out is an asset, but not one that was invested.
export const GAIN = ASSETS - LENT - CONTRIBUTED
export const GAIN_PCT = (GAIN / CONTRIBUTED) * 100
export const KPI_VALUES = { contributed: CONTRIBUTED, assets: ASSETS, liabilities: LIABILITIES, lent: LENT }

// The account's net worth over the year the chart shows, in millions; drawn in a 380 × 40 box.
const YEAR = [190, 254, 311, 337, 691, 704, 775, 917, 946, 1047, 1114, 1155, 1168]
export const TREND = YEAR.map((v, i) =>
  `${Math.round((i * 380) / (YEAR.length - 1))},${Math.round(38 - ((v - YEAR[0]) / (YEAR[YEAR.length - 1] - YEAR[0])) * 36)}`).join(' ')

export const GOALS = ([
  { key: 'mockGoalHouse', value: 616_252_829, target: 2_000_000_000 },
  { key: 'mockGoalRetirement', value: 300_691_055, target: 3_000_000_000 },
  { key: 'mockGoalEmergency', value: 166_700_411, target: 200_000_000 },
] as const).map((goal) => ({ ...goal, pct: (goal.value / goal.target) * 100 }))

// The account's December: what goes to goals, then what the month costs anyway.
const GOAL_ROWS = [
  { key: 'mockGoalHouse', sub: 'VESAF + Techcombank', amount: 8_000_000 },
  { key: 'mockGoalRetirement', sub: 'DCDS + VCBF-TBF', amount: 7_000_000 },
  { key: 'mockGoalEmergency', sub: 'mockSubRecurring', amount: 3_000_000 },
] as const
const SALARY = 58_000_000
const FIXED_EXPENSES = 35_865_512
const INSURANCE = 4_500_000
const OTHER = 2_300_000
const ALLOCATED = GOAL_ROWS.reduce((sum, row) => sum + row.amount, 0) + FIXED_EXPENSES + INSURANCE + OTHER

export const PLAN = {
  salary: SALARY, goals: GOAL_ROWS, fixedExpenses: FIXED_EXPENSES, insurance: INSURANCE, other: OTHER,
  allocated: ALLOCATED, remaining: SALARY - ALLOCATED,
}
