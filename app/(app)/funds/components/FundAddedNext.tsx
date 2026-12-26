'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import DialogShell from '@/components/ui/DialogShell'
import { SHEET_FILL } from '@/components/ui/sheetFill'
import AddTransactionSheet from '@/app/assets/components/AddTransactionSheet'
import type { Fund } from './useFundsData'

const TITLE_ID = 'fund-added-title'

/**
 * After a fund is added. The library entry holds no money, which new users read as
 * "I have invested"; this says so and offers the purchase, with the fund chosen.
 */
export default function FundAddedNext({ fund, onDone }: { fund: Fund; onDone: () => void }) {
  const t = useTranslations('funds')
  const [recording, setRecording] = useState(false)
  // Read once: this opens from a tap, so the layout is known and does not change under it.
  const [desktop] = useState(() => window.matchMedia('(min-width: 48rem)').matches)
  const [prefill] = useState({ asset_type: 'fund', fund_id: fund.id })

  if (recording) {
    return (
      <AddTransactionSheet
        open desktop={desktop} prefill={prefill}
        onClose={onDone}
        onSaved={() => { toast.success(t('addedRecorded')); onDone() }}
      />
    )
  }
  return (
    <DialogShell
      onClose={onDone}
      labelledBy={TITLE_ID}
      overlayStyle={{ zIndex: 200, ...(desktop ? { padding: 24 } : { alignItems: 'flex-end' }) }}
      panelStyle={{
        width: '100%', maxWidth: desktop ? 420 : undefined, boxSizing: 'border-box', background: 'var(--c-card)',
        borderRadius: desktop ? 16 : '20px 20px 0 0', boxShadow: desktop ? undefined : SHEET_FILL,
        padding: desktop ? 20 : '20px 16px calc(20px + env(safe-area-inset-bottom, 0px))',
      }}
      panelProps={{ 'data-testid': 'fund-added-next' }}
    >
      <h2 id={TITLE_ID} style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--c-ink)' }}>{t('addedTitle', { code: fund.code })}</h2>
      <p style={{ margin: '8px 0 16px', fontSize: 14, lineHeight: 1.5, color: 'var(--c-ink-2)' }}>{t('addedBody')}</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button type="button" onClick={onDone} className="cn-btn" style={{ flex: '1 1 100px', justifyContent: 'center', minHeight: 44 }}>{t('addedLater')}</button>
        <button type="button" onClick={() => setRecording(true)} className="cn-btn primary" style={{ flex: '2 1 180px', justifyContent: 'center', minHeight: 44 }}>{t('addedRecord')}</button>
      </div>
    </DialogShell>
  )
}
