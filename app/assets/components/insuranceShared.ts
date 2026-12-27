// Shared helpers for the insurance views — DesktopInsuranceDetail and
// DesktopInsuranceList (desktop) plus InsuranceCard (mobile). They render the
// same member data with different chrome, so the status colours, the
// "paid this year → completed" rule and the desktop status labels live here to
// stay in sync.

import { isPremiumPaid } from '@/lib/finance'
import { daysUntilIso } from '@/lib/dates'

// Relationship / coverage options for the add & edit member forms — the single
// source of truth so both stay in sync. "Spouse" covers husband/wife (the old
// separate Husband/Wife options were folded into it).
export const COVERAGE_OPTIONS: { value: string; label: string; labelVi: string }[] = [
  { value: 'Self', label: 'Self', labelVi: 'Bản thân' },
  { value: 'Spouse', label: 'Spouse', labelVi: 'Vợ/Chồng' },
  { value: 'Child', label: 'Child', labelVi: 'Con' },
  { value: 'Parent', label: 'Parent', labelVi: 'Cha/Mẹ' },
  { value: 'Other', label: 'Other', labelVi: 'Khác' },
]

// Localized label for a stored relationship/coverage value (Self/Spouse/…),
// reusing COVERAGE_OPTIONS as the single source of truth. Falls back to the raw
// value for anything not in the option list, and to '' for empty.
export function relationshipLabel(value: string | null | undefined, isVi: boolean): string {
  if (!value) return ''
  const opt = COVERAGE_OPTIONS.find((o) => o.value === value)
  return opt ? (isVi ? opt.labelVi : opt.label) : value
}

// Dot / badge colour by status — identical across all insurance views.
export const STATUS_COLOR: Record<string, string> = {
  on_track:  'var(--c-muted)',
  upcoming:  'var(--c-warn)',
  overdue:   'var(--c-neg)',
  completed: 'var(--c-pos)',
  ready:     'var(--c-navy)',
}

// Progress-bar colour. Saving up on time is plain navy progress, not a warning;
// amber starts when the due date is near. The compact list/card paint a "ready" member amber to
// nudge action; the detail view paints it navy to match its richer
// "ready to pay" note (BAR_COLOR_DETAIL overrides only the ready key).
export const BAR_COLOR: Record<string, string> = {
  on_track:  'var(--c-progress)',
  upcoming:  'var(--c-warn)',
  overdue:   'var(--c-neg)',
  completed: 'var(--c-pos)',
  ready:     'var(--c-warn)',
}

export const BAR_COLOR_DETAIL: Record<string, string> = { ...BAR_COLOR, ready: 'var(--c-progress)' }

// What a card says about the last payment. The status is about the NEXT due date,
// so "paid" stands in for it only while that date is not near.
export function insurancePaidState(ins: {
  status: string
  lastPaymentDate?: string | null
  paidPeriod?: string | null
}) {
  const paidPeriod = ins.paidPeriod ?? null
  const paid = isPremiumPaid(ins.lastPaymentDate ?? null, paidPeriod)
  const showsPaid = paid && (ins.status === 'on_track' || ins.status === 'completed')
  return { paid, showsPaid, paidPeriod, effectiveStatus: showsPaid ? 'completed' : ins.status }
}

/** "Đã đóng kỳ 15/04/2027" — the period by its due date, never the year it was paid in. */
export function insurancePaidLabel(paidPeriod: string | null, isVi: boolean): string {
  if (!paidPeriod) return isVi ? 'Đã đóng phí' : 'Paid'
  return isVi ? `Đã đóng kỳ ${formatInsuranceDueDate(paidPeriod)}` : `Paid for ${formatInsuranceDueDate(paidPeriod)}`
}

/** The premium falls due today and is not paid. Its own status: "due soon" hid it. */
export function insuranceDueToday(status: string, due: string | null | undefined): boolean {
  return !!due && (status === 'upcoming' || status === 'ready') && daysUntilIso(due.slice(0, 10)) === 0
}

/** Premium money still to set aside; 0 once it is all there. */
export function insuranceShort(annualPremium: number, amountSaved: number): number {
  return Math.max(0, Math.round(annualPremium - amountSaved))
}

// A YYYY-MM-DD (or timestamptz) due date as dd/mm/yyyy — the card's "Hạn đóng"
// line. Built from the string's parts so it never shifts across a timezone.
export function formatInsuranceDueDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

// Due-date colour: red once the premium is missed, muted otherwise.
export function insuranceDueColor(effectiveStatus: string): string {
  return effectiveStatus === 'overdue' ? 'var(--c-neg)' : 'var(--c-muted)'
}

// Hardcoded status labels for the desktop views. The mobile InsuranceCard uses
// next-intl instead, so it intentionally does not share this.
export function insuranceStatusLabel(status: string, isVi: boolean): string {
  const labels: Record<string, string> = isVi
    ? { on_track: 'Chưa đến hạn', completed: 'Đã thanh toán', overdue: 'Quá hạn', upcoming: 'Sắp đến hạn', ready: 'Đã tích lũy đủ' }
    : { on_track: 'Not due', completed: 'Paid', overdue: 'Overdue', upcoming: 'Due soon', ready: 'Ready to pay' }
  return labels[status] ?? status
}
