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

// Sample figures: raw numbers, run through the app's own formatters. Every total, balance
// and percentage below is worked out from these, so the page can never show a sum its own
// rows do not add up to.
const ASSETS = 512_400_000
const LIABILITIES = 24_900_000
const CONTRIBUTED = 471_100_000

export const NET_WORTH = ASSETS - LIABILITIES
export const GAIN = ASSETS - CONTRIBUTED
export const GAIN_PCT = (GAIN / CONTRIBUTED) * 100
export const KPI_VALUES = { contributed: CONTRIBUTED, assets: ASSETS, liabilities: LIABILITIES }
// The trend the drawn chart shows, in a 380 × 40 box.
export const TREND = '0,34 32,31 63,32 95,27 127,24 158,20 190,17 222,14 253,12 285,8 317,5 348,3 380,2'

export const GOALS = ([
  { key: 'mockGoalRetirement', value: 215_400_000, target: 2_000_000_000 },
  { key: 'mockGoalHouse', value: 142_800_000, target: 500_000_000 },
  { key: 'mockGoalEmergency', value: 85_000_000, target: 100_000_000 },
] as const).map((goal) => ({ ...goal, pct: (goal.value / goal.target) * 100 }))

// The month in the plan still: what goes to goals, then what the month costs anyway.
const GOAL_ROWS = [
  { key: 'mockGoalRetirement', sub: 'VFMVF1 + DCDS', amount: 8_000_000 },
  { key: 'mockGoalHouse', sub: 'VESAF + VCB Save', amount: 7_500_000 },
  { key: 'mockGoalEmergency', sub: 'VCB Flex Save + MB 6M', amount: 4_000_000 },
  { key: 'mockGoalLaptop', sub: 'MB Term 3M', amount: 3_300_000 },
] as const
const SALARY = 45_000_000
const FIXED_EXPENSES = 8_000_000
const INSURANCE = 2_000_000
const ALLOCATED = GOAL_ROWS.reduce((sum, row) => sum + row.amount, 0) + FIXED_EXPENSES + INSURANCE

export const PLAN = {
  salary: SALARY, goals: GOAL_ROWS, fixedExpenses: FIXED_EXPENSES, insurance: INSURANCE,
  allocated: ALLOCATED, remaining: SALARY - ALLOCATED,
}
