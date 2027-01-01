'use client'

import { useId, useState, type CSSProperties } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronRight, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { bonusCashFlow, netReceived, type Bonus } from '@/lib/bonuses'
import { fmt } from '@/lib/formatters'
import PendingButton from '@/components/ui/PendingButton'
import { DebtDialog, dialogFooter, fmtIsoDate } from './debtShared'
import { FigureRow, signedVnd, tone } from './saleFigures'
import { TaxStatus, bonusBody, writeBonus } from './bonusForm'

const row: CSSProperties = {
  width: '100%', minHeight: 52, display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', border: 'none', background: 'transparent',
  textAlign: 'left', fontFamily: 'inherit', fontSize: 13, color: 'inherit', outlineOffset: -3,
}

/** One bonus: what was kept, and every move of money behind it by date. Rendered only while open. */
export default function BonusDetailDialog({ bonus, desktop, onClose, onEdit, onLine, onSaved }: {
  bonus: Bonus
  desktop: boolean
  onClose: () => void
  onEdit: () => void
  /** Opens the tax line form: for a new line, or for the one given. */
  onLine: (lineId?: string) => void
  onSaved: () => Promise<void>
}) {
  const t = useTranslations('bonuses')
  const uid = useId()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const net = netReceived(bonus)

  async function toggle() {
    setBusy(true)
    const ok = await writeBonus(`/api/v1/bonuses/${bonus.id}`, 'PUT', bonusBody({ ...bonus, taxSettled: !bonus.taxSettled }))
    if (ok) {
      toast.success(t(bonus.taxSettled ? 'reopened' : 'markedDone'))
      await onSaved()
    }
    setFailed(!ok)
    setBusy(false)
  }

  return (
    <DebtDialog desktop={desktop} titleId={`${uid}-title`} title={bonus.name} closeLabel={t('close')} onClose={onClose} dismissOnClickAway={!busy} gap={14}>
      <div data-testid="bonus-net" style={{ display: 'grid', justifyItems: 'start', gap: 4 }}>
        <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{t(bonus.taxSettled ? 'net' : 'netProvisional')}</span>
        <span className="tabular" style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.01em', overflowWrap: 'anywhere' }}>{net < 0 ? signedVnd(net) : fmt(net)}</span>
        <TaxStatus settled={bonus.taxSettled} />
      </div>
      {net < 0 && <p role="status" style={{ margin: 0, padding: '8px 10px', borderRadius: 10, background: 'var(--c-warn-tint)', color: 'var(--c-warn)', fontSize: 12, lineHeight: 1.4 }}>{t('overDeducted')}</p>}
      <div style={{ display: 'grid', gap: 6 }}>
        <FigureRow label={t('year')} value={bonus.year} />
        <FigureRow label={t('taxAtReceipt')} value={t(`tax_${bonus.taxAtReceipt}`)} />
        {bonus.taxAtReceipt === 'withheld' && bonus.taxLines.length === 0 && <p style={{ margin: 0, fontSize: 12, color: 'var(--c-muted)', lineHeight: 1.4 }}>{t('withheldHint')}</p>}
        {bonus.note && <p style={{ margin: 0, fontSize: 13, lineHeight: 1.45, overflowWrap: 'anywhere' }}>{bonus.note}</p>}
      </div>
      <div>
        <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 600 }}>{t('cashFlow')}</h4>
        <ul data-testid="bonus-cash-flow" style={{ listStyle: 'none', margin: 0, padding: 0, border: '1px solid var(--c-line)', borderRadius: 12, overflow: 'hidden' }}>
          {bonusCashFlow(bonus).map((m, i) => {
            const inside = <>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontWeight: 500 }}>{t(m.kind)}</span>{' '}
                <span style={{ display: 'block', fontSize: 11, color: 'var(--c-muted)', marginTop: 2, overflowWrap: 'anywhere' }}>{fmtIsoDate(m.date)}{m.note && ` · ${m.note}`}</span>
              </span>
              <span className="tabular" style={{ fontWeight: 600, flexShrink: 0, color: m.kind === 'received' ? undefined : tone(m.amount) }}>{signedVnd(m.amount)}</span>
            </>
            return (
              <li key={m.id} style={{ borderTop: i === 0 ? undefined : '1px solid var(--c-line)' }}>
                {m.kind === 'received'
                  ? <div style={{ ...row, paddingRight: 38 }}>{inside}</div>
                  : <button type="button" onClick={() => onLine(m.id)} style={{ ...row, cursor: 'pointer' }}>{inside}<ChevronRight size={16} aria-hidden style={{ flexShrink: 0, color: 'var(--c-muted)' }} /></button>}
              </li>
            )
          })}
        </ul>
        <button type="button" onClick={() => onLine()} className="cn-btn" style={{ width: '100%', minHeight: 44, marginTop: 8, justifyContent: 'center' }}>
          <Plus size={14} strokeWidth={2.2} aria-hidden />
          {t('addLine')}
        </button>
      </div>
      {failed && <div role="alert" style={{ fontSize: 12, color: 'var(--c-neg)' }}>{t('saveFailed')}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, ...dialogFooter(desktop), minHeight: 'auto' }}>
        <button type="button" onClick={onEdit} disabled={busy} className="cn-btn ghost" style={{ flex: '1 1 auto', minHeight: 44, justifyContent: 'center', border: '1px solid var(--c-line)' }}>{t('edit')}</button>
        <PendingButton pending={busy} pendingLabel={t('saving')} onClick={toggle} className={`cn-btn${bonus.taxSettled ? '' : ' primary'}`} style={{ flex: '1 1 auto', minHeight: 44, justifyContent: 'center' }}>{t(bonus.taxSettled ? 'reopen' : 'markDone')}</PendingButton>
      </div>
    </DebtDialog>
  )
}
