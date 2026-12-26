'use client'

// Shared field primitives + the withdraw/hold workflow section for the
// maturity-resolve flow (#467). Split out of MaturityResolveSheet so the money
// fields and the hold-vs-cash fork live in a focused module; the sheet keeps the
// state and passes it in. The renew/combine sections still live in the sheet and
// import the field primitives from here.
import { PiggyBank, ArrowDownToLine, Check, GitMerge } from 'lucide-react'
import { fmtCompact } from '@/lib/formatters'
import AmountInput from '@/components/ui/AmountInput'

export const fieldLabel: React.CSSProperties = {
  fontSize: 11, fontWeight: 600, letterSpacing: '0.05em',
  textTransform: 'uppercase', color: 'var(--c-muted)', marginBottom: 6,
}

export const moneyInput: React.CSSProperties = {
  display: 'block', width: '100%', boxSizing: 'border-box',
  padding: '10px 12px', fontFamily: 'inherit', fontSize: 16,
  fontVariantNumeric: 'tabular-nums', fontWeight: 600,
  background: 'var(--c-canvas,#faf9f7)', border: '1.5px solid var(--c-line)',
  borderRadius: 10, color: 'var(--c-ink)', outline: 'none',
}

// A native <input type=date> on iOS Safari sizes to its intrinsic content width and
// ignores width:100%, so maxWidth:100% + minWidth:0 pin it to its cell.
export const dateInput: React.CSSProperties = {
  ...moneyInput, maxWidth: '100%', minWidth: 0,
  WebkitAppearance: 'none', appearance: 'none',
}

// Where the new cycle is deposited. Offered on every renewal, not only when
// sibling deposits are folded in — moving a matured deposit to another bank is
// the ordinary reason to re-deposit it, and it used to be reachable only through
// the merge section (#640). Sending an unchanged pick is a no-op server-side.
export function DestinationBankField({ banks, value, onChange, label, noneLabel, hint }: {
  banks: { code: string; name: string }[]
  value: string
  onChange: (v: string) => void
  label: string
  noneLabel: string
  hint?: string
}) {
  return (
    <div>
      <div style={fieldLabel}>{label}</div>
      <select aria-label={label}
        data-testid="dest-bank"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{ ...moneyInput, fontWeight: 600 }}
      >
        <option value="">{noneLabel}</option>
        {banks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
      </select>
      {hint && <p style={{ margin: '6px 0 0', fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.4 }}>{hint}</p>}
    </div>
  )
}

export function MoneyInputCore({ value, onChange, testId, style, compact, label }: {
  value: string; onChange: (v: string) => void; testId?: string;
  style?: React.CSSProperties; compact?: boolean; label?: string
}) {
  return (
    <div style={{ position: 'relative', ...(compact ? { flex: 1 } : null) }}>
      <AmountInput
        data-testid={testId}
        aria-label={label}
        value={value}
        onChange={onChange}
        style={compact ? { ...moneyInput, padding: '7px 24px 7px 10px', fontSize: 16, ...style } : { ...moneyInput, ...style }}
      />
      <span style={{ position: 'absolute', right: compact ? 9 : 12, top: '50%', transform: 'translateY(-50%)', fontSize: compact ? 12 : 13, color: 'var(--c-muted)', pointerEvents: 'none' }}>₫</span>
    </div>
  )
}

export function MoneyField({ label, value, onChange, testId }: { label: string; value: string; onChange: (v: string) => void; testId?: string }) {
  return (
    <div>
      <div style={fieldLabel}>{label}</div>
      <MoneyInputCore value={value} onChange={onChange} testId={testId} label={label} />
    </div>
  )
}

// The withdraw resolution: an optional hold-vs-cash fork (when a later-maturing
// eligible anchor exists) plus the total payout. The sheet routes hold → the
// held-settlement write and cash → its existing Sell/Withdraw flow.
export function WithdrawSection({
  t, canHold, holdAnchor, holdChoice, setHoldChoice, holdReceived, setHoldReceived, payout, setPayout,
}: {
  t: {
    holdForkPrompt: string
    holdCardTitle: string
    holdCardSub: (name: string) => string
    cashCardTitle: string
    cashCardSub: string
    holdReceivedLabel: string
    totalPayout: string
  }
  canHold: boolean
  holdAnchor: { name: string } | null
  holdChoice: 'hold' | 'cash'
  setHoldChoice: (v: 'hold' | 'cash') => void
  holdReceived: string
  setHoldReceived: (v: string) => void
  payout: string
  setPayout: (v: string) => void
}) {
  return (
        <div style={{ display: 'grid', gap: 12 }}>
          {/* Hold fork — only when a later-maturing eligible anchor exists. Two
              clear cards (hold preselected), per the owner's design. */}
          {canHold && holdAnchor && (
            <div data-testid="maturity-hold-fork" style={{ display: 'grid', gap: 8 }}>
              <div style={fieldLabel}>{t.holdForkPrompt}</div>
              {([
                { id: 'hold' as const, icon: <PiggyBank size={16} />, title: t.holdCardTitle, sub: t.holdCardSub(holdAnchor.name) },
                { id: 'cash' as const, icon: <ArrowDownToLine size={16} />, title: t.cashCardTitle, sub: t.cashCardSub },
              ]).map((c) => {
                const active = holdChoice === c.id
                const accent = c.id === 'cash' ? 'var(--c-neg)' : 'var(--c-navy)'
                return (
                  <button key={c.id} type="button" data-testid={`maturity-hold-card-${c.id}`} onClick={() => setHoldChoice(c.id)} style={{
                    width: '100%', textAlign: 'left', padding: '11px 12px',
                    background: active ? (c.id === 'cash' ? 'var(--c-neg-tint)' : 'var(--c-navy-tint)') : 'var(--c-card)',
                    border: `1.5px solid ${active ? accent : 'var(--c-line)'}`, borderRadius: 12, cursor: 'pointer',
                    fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 11,
                  }}>
                    <div style={{ width: 34, height: 34, borderRadius: 9, background: active ? 'var(--c-card)' : 'var(--c-card-2)', color: accent, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{c.icon}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: active ? accent : 'var(--c-ink)' }}>{c.title}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--c-muted)', marginTop: 1, lineHeight: 1.4 }}>{c.sub}</div>
                    </div>
                    <div style={{ width: 18, height: 18, borderRadius: 9, border: `1.5px solid ${active ? accent : 'var(--c-line-strong)'}`, background: active ? accent : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {active && <Check size={11} strokeWidth={3} color="var(--c-card)" />}
                    </div>
                  </button>
                )
              })}
              {/* Cash received when holding — defaults to current value; edit down
                  if early settlement was penalised. */}
              {holdChoice === 'hold' && (
                <div style={{ paddingTop: 2 }}>
                  <MoneyField label={t.holdReceivedLabel} value={holdReceived} onChange={setHoldReceived} testId="maturity-hold-received" />
                </div>
              )}
            </div>
          )}

          {/* The payout is an ESTIMATE — principal plus the interest accrued to
              today. Closing early, a fee, or a bank that rounds its own way all
              make the slip say something else, and this used to be a read-only
              row with nowhere to put the real figure (#705). It is the field the
              withdraw sheet then opens with. Hidden while holding: that fork has
              its own received field just above. */}
          {!(canHold && holdChoice === 'hold') && (
            <MoneyField label={t.totalPayout} value={payout} onChange={setPayout} testId="maturity-payout-input" />
          )}
        </div>
  )
}

// The "Ví chờ gộp" held-settlement pool inside the combine flow (#467): pick which
// parked settlements to fold into this re-deposit. Rendered only when the deposit
// isn't a book and the pool is non-empty (the sheet guards that).
export function HeldPoolSection({
  pooledHeld, isHeldSelected, setHeldSel, isVi, t,
}: {
  pooledHeld: { id: string; name: string | null; amount: number }[]
  isHeldSelected: (id: string) => boolean
  setHeldSel: (updater: (prev: Record<string, boolean>) => Record<string, boolean>) => void
  isVi: boolean
  t: { heldSectionTitle: string; heldSectionHint: string; heldUnholdHint: string }
}) {
  const locale = isVi ? 'vi' : 'en'
  return (
            <div data-testid="merge-held-pool" style={{ border: '1px solid var(--c-line)', borderRadius: 12, padding: '11px 13px', display: 'grid', gap: 9 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <GitMerge size={14} color="var(--c-navy)" style={{ flexShrink: 0 }} />
                  <div style={{ ...fieldLabel, marginBottom: 0 }}>{t.heldSectionTitle}</div>
                </div>
                <p style={{ margin: '4px 0 0', fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.45 }}>{t.heldSectionHint}</p>
              </div>
              <div style={{ display: 'grid', gap: 7 }}>
                {pooledHeld.map((h) => {
                  const sel = isHeldSelected(h.id)
                  return (
                    <button key={h.id} type="button" data-testid={`merge-held-${h.id}`} onClick={() => setHeldSel((prev) => ({ ...prev, [h.id]: !sel }))}
                      style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 11px', borderRadius: 10, cursor: 'pointer', textAlign: 'left',
                        border: `1.5px solid ${sel ? 'var(--c-navy)' : 'var(--c-line)'}`, background: sel ? 'var(--c-navy-tint)' : 'var(--c-card)', fontFamily: 'inherit' }}>
                      <span style={{ width: 18, height: 18, borderRadius: 9, flexShrink: 0, border: `1.5px solid ${sel ? 'var(--c-btn-primary)' : 'var(--c-line-strong)'}`, background: sel ? 'var(--c-btn-primary)' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {sel && <Check size={11} color="#fff" strokeWidth={3} />}
                      </span>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.name ?? (isVi ? 'Sổ chờ gộp' : 'Held deposit')}</span>
                      <span style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmtCompact(h.amount, locale)}</span>
                    </button>
                  )
                })}
              </div>
              <p style={{ margin: 0, fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.45 }}>{t.heldUnholdHint}</p>
            </div>
  )
}
