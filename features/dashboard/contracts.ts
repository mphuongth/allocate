// The dashboard overview contract (#600).
//
// This is the shape `GET /api/v1/dashboard/overview` returns and the shape the
// dashboard UI, the PDF report, the navigation badge and `lib/dashboardOverview`
// all read. It used to be declared inside `app/assets/DashboardClient.tsx`, so
// the server, the report and the nav each imported a type out of a 1,200-line
// `'use client'` component — a UI edit could break all three, and there was no
// answer to "where does this type belong?".
//
// Layer-neutral by construction: no React, no `'use client'`, type imports only.

import type { PlannedLine } from '@/lib/goalForecast'
import type { Profit } from '@/lib/profit'

export interface FundBreakdownItem {
  fundId: string
  fundName: string
  /** Optional for cached payloads predating the field. */
  fundCode?: string | null
  fundType: string
  quantity: number
  currentNAV: number
  /** When that price was set or last confirmed — not the day the fund published it. Optional for cached payloads. */
  navUpdatedAt?: string
  currentValue: number
  purchasePrice: number
  /** Remaining cost basis (Σ amount_vnd, net of prior sells) — what a sale takes out (#587). */
  costBasis: number
  profitLoss: number
  profitLossPercentage: number
  /** Made by the units already sold, in this goal. Optional for cached payloads. */
  realized?: number
  goalId: string | null
}

export interface GoalData {
  goalId: string
  goalName: string
  targetAmount: number | null
  targetDate: string | null
  // This goal's own inflation assumption, overriding the user's — tuition and
  // the general consumer basket have not moved together. Null/absent means "use
  // the user's rate" (see lib/inflation resolveInflationRate); optional for
  // back-compat with cached overview payloads predating the field.
  inflationRatePct?: number | null
  currentValue: number
  // Progress-bar numerator: equals currentValue except that affects_progress=false
  // withdrawals are added back, so the bar holds steady while net worth (currentValue)
  // falls. Optional for back-compat with cached overview payloads predating the field.
  progressValue?: number
  totalInvested: number
  profitLoss: number
  profitLossPercentage: number
  // profitLoss and its percentage, taken apart. Optional for cached payloads.
  profit?: Profit
  progressPercentage: number | null
  transactionCount: number
  funds: FundBreakdownItem[]
  nonFunds?: NonFundUnallocatedItem[]
  // "Ví chờ gộp": settle-with-hold settlements still pooled in this goal. Shown as
  // a "đang chờ gộp" chip (with unhold) and preselected in the anchor's merge sheet.
  // transactionId is the held WITHDRAWAL row. Optional for cached payloads.
  heldForMerge?: Array<{ transactionId: string; amount: number; anchorInvId: string | null; name: string | null }>
  // The completion snapshot (#650). Set once the goal has been finished, and
  // frozen from then on: a completed goal reads "Completed · 100%" from these
  // three, never from its (now zero) live balance. Optional for back-compat with
  // cached overview payloads predating the field.
  // What the plan pays into this goal every month (lib/goalForecast). Absent when
  // it could not be read or in a payload cached before the field: then no status.
  plannedLines?: PlannedLine[]
  completedAt?: string | null
  completionValue?: number | null
  completionPercentage?: number | null
}

/** A recorded payment on a debt, split into interest and principal. */
interface DebtPaymentData {
  paymentId: string
  paidDate: string
  amount: number
  interest: number
  principal: number
  balanceAfter: number
  /** Null on a payment recorded before there were kinds. The four are absent in a
   *  payload cached before them. */
  kind?: 'installment' | 'extra_principal' | null
  /** The interest by the lender's statement; null when it is an estimate. */
  statementInterest?: number | null
  closesPeriod?: boolean
  /** The period it went toward; null for extra principal. */
  period?: number | null
}

/** A loan or installment purchase and where it stands today (lib/debts). */
export interface DebtData {
  debtId: string
  debtName: string
  kind: 'loan' | 'installment'
  lender: string | null
  principal: number
  interestMethod: 'none' | 'reducing' | 'flat'
  annualRatePct: number
  termMonths: number
  monthlyPayment: number
  firstDueDate: string
  /** Principal still owed plus interest due and unpaid — net worth's liability. */
  outstanding: number
  /** Interest that fell due and a short payment left unpaid (part of outstanding). */
  unpaidInterest: number
  principalPaid: number
  interestPaid: number
  /** Periods settled. A part payment settles none. */
  paidCount: number
  /** The period being paid now, what went toward it and what it still lacks.
   *  Absent in a payload cached before them. */
  currentPeriod?: number
  periodPaid?: number
  periodShort?: number
  nextDueDate: string | null
  daysUntilDue: number | null
  status: 'on_track' | 'due_soon' | 'overdue' | 'paid_off'
  progressPct: number
  /** Newest first. */
  payments: DebtPaymentData[]
}

/** Money received back on a loan the user gave, split by the loan's proportion. */
interface LoanReceiptData {
  receiptId: string
  receivedDate: string
  amount: number
  principal: number
  interest: number
  /** What is still to be received after this one. */
  remainingAfter: number
}

/** Money the user lent to someone, and where it stands today (lib/loansGiven). */
export interface LoanGivenData {
  loanId: string
  borrowerName: string
  note: string | null
  principal: number
  annualRatePct: number
  termMonths: number
  /** Agreed total to get back: principal plus simple interest, editable. */
  totalDue: number
  lentDate: string
  dueDate: string
  received: number
  /** totalDue − received. */
  remaining: number
  principalRecovered: number
  interestReceived: number
  /** Principal not yet back — what net worth counts as an asset. */
  principalOutstanding: number
  daysUntilDue: number | null
  status: 'on_track' | 'due_soon' | 'overdue' | 'paid_off'
  progressPct: number
  /** Newest first. */
  receipts: LoanReceiptData[]
}

export interface InsuranceData {
  insuranceId: string
  insuranceName: string
  coverageType: string | null
  annualPremium: number
  amountSaved: number
  savingsProgressPercentage: number
  status: 'on_track' | 'upcoming' | 'overdue' | 'completed' | 'ready'
  nextPaymentDate: string | null
  // The next due date the status is judged against (lib/finance
  // insuranceNextDueDate). Optional for cached payloads predating the field.
  dueDate?: string | null
  /** The day the last premium was paid. */
  lastPaymentDate: string | null
  /** The period that payment settled, by its due date (lib/finance insurancePaidPeriod). */
  paidPeriod?: string | null
}

export interface NonFundUnallocatedItem {
  transactionId: string
  type: string
  amount: number
  // The part of `amount` that is interest earlier cycles earned and a renewal
  // rolled in: held as principal, but not money the user put in (#855). Use
  // lib/unallocatedSummary investedIn for profit figures. Optional for cached
  // payloads predating the field.
  rolledInterest?: number
  /** Made by the part already sold or withdrawn. Optional for cached payloads. */
  realized?: number
  currentValue: number
  interestRate: number | null
  expiryDate: string | null
  investmentDate: string
  notes: string | null
  units: number | null
  // Set on a tranche of an accumulating book — keeps the book out of the
  // maturity "needs attention" card (it isn't renewed via the single-row flow).
  depositGroupId?: string | null
  // Every tranche of a book rolled up into one row (unallocatedBooks).
  trancheIds?: string[]
  // Structured bank (FK) + currency + pledged flag — null/false on legacy
  // deposits. Drive the merge destination-bank default and the eligibility
  // "same currency" / "not pledged" rules (see lib/mergeEligibility).
  bankCode?: string | null
  currency?: string | null
  isPledged?: boolean | null
  // The book this one was promised to at maturity (#638), carried so the sheet
  // opened from the dashboard's needs-attention card makes the same decision as
  // the one opened from goal detail (#659). Set on a book anchor only.
  successorDepositTxId?: string | null
  // A single term deposit's fund for when it is not renewed at maturity
  // (20261001000001). Optional for cached payloads predating the field.
  targetFundId?: string | null
  /** bar / ring / other; the brand is in `notes`. Unset on gold recorded before it was asked. */
  goldKind?: string | null
}

export interface DashboardData {
  netWorth: {
    totalAssets: number
    totalLiabilities: number
    /** Principal lent out and not yet back — part of totalAssets. Optional for cached payloads. */
    totalLent?: number
    netWorth: number
    totalInvested: number
    currentValue: number
    overallProfitLoss: number
    overallProfitLossPercentage: number
    /** How the overall figure is made up (lib/profit). Optional for cached payloads. */
    profit?: Profit
    /** Closed deposit cycles with no recorded interest, whose growth reads as money put in. */
    unknownInterestCycles?: number
    navStale: boolean
    hasGold: boolean
    navUpdatedAt: string | null
  }
  goals: GoalData[]
  unallocated: { totalValue: number; profit?: Profit; funds: FundBreakdownItem[]; nonFunds: NonFundUnallocatedItem[] }
  byType: { bank: number; gold: number; stock: number }
  /** What sales of each fund have made, funds no longer held included. */
  realizedByFund?: Record<string, number>
  goldUnits?: number
  // When the gold price was read; null when there is none and gold sits at cost.
  // Optional for cached payloads predating the field.
  goldPriceUpdatedAt?: string | null
  insurance: InsuranceData[]
  // Loans and installment purchases, open first (lib/debts). Their outstanding
  // principal is netWorth.totalLiabilities. Optional for cached payloads
  // predating the field.
  debts?: DebtData[]
  // Money the user lent out, open first (lib/loansGiven). The principal not yet
  // back is netWorth.totalLent. Optional for cached payloads predating it.
  loansGiven?: LoanGivenData[]
  // Fund purchases whose units are still an estimate (a deposit moved to its
  // fund at the NAV the app knew), within the week the order takes to fill.
  // The "needs attention" card asks the user to correct them. Optional for
  // cached payloads predating the field.
  estimatedPurchases?: EstimatedPurchase[]
}

export interface EstimatedPurchase {
  transactionId: string
  fundId: string
  fundName: string
  fundCode: string | null
  goalId: string | null
  amount: number
  units: number
  unitPrice: number | null
  investmentDate: string
}

// A holding as the goal-detail views and the maturity flows render it: one row
// per fund position / deposit / book, already valued. Declared here rather than
// in `goalDetailShared.tsx` because the maturity grouping (a pure module) and
// the nav badge read it too (#600).
export interface InvRow {
  id: string
  name: string
  type: string
  value: number
  gainPct: number | null
  /** What gainPct is of, in money, and what the part already sold made. */
  gain?: number | null
  realized?: number
  units: number | null
  principal: number | null
  interestRate: number | null
  // Bank deposit maturity (YYYY-MM-DD); null for non-bank holdings or no term.
  expiryDate: string | null
  // When the (current) cycle was opened — used to derive the original term
  // length on renewal. null for fund holdings.
  investmentDate: string | null
  fund: FundBreakdownItem | null
  // Set for an accumulating ("Loại 2") book — the deposit_group_id its tranches
  // share. Keeps the whole book out of the single-row term renew path and tells
  // the UI to offer a top-up. null for term / one-off holdings.
  depositGroupId?: string | null
  // Structured bank reference (FK to banks.code) for a bank deposit; null for a
  // non-bank holding or a deposit with no bank set yet. Drives the multi-source
  // merge destination-bank default and the "N nguồn · M ngân hàng" provenance.
  bankCode?: string | null
  // Currency (default 'VND') + collateral flag. Carried for the merge eligibility
  // rules ("same currency" / "not pledged"). null/false on legacy deposits.
  currency?: string | null
  isPledged?: boolean | null
  /** Optional inclusive pre-maturity lock window for adding a new book tranche. */
  topUpLockDays?: number | null
  // The book this one is planned to be folded into at maturity, once it stopped
  // accepting top-ups and its contributions moved on (#638).
  successorDepositTxId?: string | null
  // ...and what that book is called, so the promise can be stated in the user's
  // own words rather than as an anonymous "a successor book".
  successorName?: string | null
  // A single term deposit's fund for when it is not renewed at maturity.
  targetFundId?: string | null
  // The book's tranches (top-ups), newest first, for the detail view. Each is one
  // underlying row; present only on an accumulating book row.
  tranches?: InvTranche[] | null
  // A rolled-up recurring saving: real value in the goal, but backed by a plan
  // definition instead of an investment_transactions row. There is no transaction
  // to withdraw, sell, unassign or renew — every surface must withhold those
  // actions rather than post the synthesized id the API rejects (#640).
  isRecurring?: boolean
}

// One top-up of an accumulating book: an underlying investment_transactions row,
// already net of any withdrawal parented to it.
export interface InvTranche {
  id: string
  date: string
  amount: number
  rate: number | null
  value: number
  // The name of the book this tranche's cash was folded in from, when it was
  // credited by a merge (#638). The source is dissolved by then and gone from
  // the holdings list, so without this the new book simply grows by an
  // unexplained amount on a date nothing else marks.
  mergedFrom?: string | null
}

// What a sell/withdraw sheet is handed: the holding being closed, plus the
// identifiers the API needs. Built by `dashboardModel` and by the goal-detail
// views, so it lives with the contracts rather than in the sheet (#602).
export interface SellItem {
  type: 'fund' | 'bank' | 'gold' | 'stock'
  name: string
  currentValue: number
  units?: number
  navPerUnit?: number
  gainPct?: number
  interestRate?: number
  // API identifiers
  fundId?: string
  transactionId?: string
  purchasePrice?: number
  /** Fund only: remaining cost basis of the bucket, which a sale draws from (#587). */
  costBasis?: number
  // Set when this bank item is an accumulating book (its anchor id). Switches the
  // sheet to a FULL close: every tranche is withdrawn at once (no partial amount).
  depositGroupId?: string | null
  /** The goal's name, for the asset card. */
  source?: string
  fundCode?: string | null
  fundType?: string | null
  /** When the fund's price was last set (FundBreakdownItem.navUpdatedAt). */
  navUpdatedAt?: string | null
  expiryDate?: string | null
  investmentDate?: string | null
  goldKind?: string | null
}
