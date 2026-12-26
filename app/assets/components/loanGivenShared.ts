import type { LoanGivenData } from '@/features/dashboard/contracts'
import { fmt } from '@/lib/formatters'

// Shared by the loan-given form and detail dialogs: the body the create/edit
// route takes, and the user's-language reading of its refusals.

/** The PUT/POST body for a loan's terms — the routes always take all of them. */
export function loanBody(l: Pick<LoanGivenData, 'borrowerName' | 'principal' | 'annualRatePct' | 'termMonths' | 'totalDue' | 'lentDate'> & { note: string | null }) {
  return {
    borrower_name: l.borrowerName, note: l.note, principal_vnd: l.principal, annual_rate_pct: l.annualRatePct,
    term_months: l.termMonths, total_due_vnd: l.totalDue, lent_date: l.lentDate,
  }
}

type Translate = (key: string, values?: Record<string, string | number>) => string

/**
 * A refused write, said in the user's language: money past the total (with how
 * much — `excessKey` names which message fits the action), money dated before
 * the loan, or the route's own text.
 */
export function loanErrorMessage(t: Translate, body: { excess_vnd?: unknown; code?: unknown; error?: unknown }, excessKey: 'overReceived' | 'termsOverReceived'): string {
  if (typeof body?.excess_vnd === 'number') return t(excessKey, { amount: fmt(body.excess_vnd) })
  if (body?.code === 'received_before_lent') return t('receivedBeforeLent')
  if (body?.code === 'terms_contradict_split') return t('termsContradictSplit')
  return typeof body?.error === 'string' && body.error ? body.error : t('error')
}
