'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import PendingButton from '@/components/ui/PendingButton'
import { fmtNav, fmtUnits } from '@/lib/formatters'
import { parseExcelPaste, type ParsedRow } from '@/lib/parseExcelPaste'
import { findDuplicates } from '@/lib/importDuplicates'
import LoadError from './LoadError'
import type { LedgerTransaction } from './transactionUtils'

interface Props {
  funds: { id: string; name: string; code: string }[]
  /** Active goals only: a finished one takes no new money. */
  goals: { goal_id: string; goal_name: string }[]
  locale: string
  onCancel: () => void
  onImported: () => void
}

/** The purchases already recorded for a fund between two dates, every page of them. */
async function fetchRecorded(fundId: string, from: string, to: string): Promise<LedgerTransaction[]> {
  const rows: LedgerTransaction[] = []
  for (let page = 1; ; page++) {
    const params = new URLSearchParams({ fund_id: fundId, from_date: from, to_date: to, limit: '1000', page: String(page) })
    const res = await fetch(`/api/v1/investment-transactions?${params}`)
    if (!res.ok) throw new Error('lookup failed')
    const { transactions, total } = await res.json()
    rows.push(...transactions)
    if (transactions.length === 0 || rows.length >= total) return rows.filter((tx) => tx.transaction_type !== 'withdrawal')
  }
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'block', minWidth: 0 }}>
      <span style={{ display: 'block', fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--c-muted)', marginBottom: 6 }}>{label}</span>
      {children}
    </label>
  )
}

/** Paste rows from a spreadsheet, check them, and record them in one go. */
export default function ImportForm({ funds, goals, locale, onCancel, onImported }: Props) {
  const t = useTranslations('transactions')
  const tc = useTranslations('common')
  const [fundId, setFundId] = useState('')
  const [goalId, setGoalId] = useState('')
  const [raw, setRaw] = useState('')
  const [rows, setRows] = useState<ParsedRow[]>([])
  // Only the rows the user decided on; the rest follow the duplicate check.
  const [chosen, setChosen] = useState<Record<number, boolean>>({})
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')

  const dates = rows.filter((r) => !r.error).map((r) => r.investment_date).sort()
  const from = dates[0]
  const to = dates[dates.length - 1]
  // The ledger rows to compare with, and the question they answer. The page of
  // the ledger behind this form is not enough: it holds the newest 20.
  const question = fundId && from ? [fundId, from, to].join('|') : ''
  const [recorded, setRecorded] = useState<{ question: string; rows: LedgerTransaction[] | null } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const checking = question !== '' && recorded?.question !== question
  const checkFailed = !checking && question !== '' && recorded?.rows === null

  useEffect(() => {
    if (!question) return
    let current = true
    fetchRecorded(fundId, from, to)
      .catch(() => null)
      .then((found) => { if (current) setRecorded({ question, rows: found }) })
    return () => { current = false }
  }, [question, fundId, from, to, attempt])

  const duplicates = findDuplicates(rows, question && !checking ? recorded?.rows ?? [] : [])
  const isChosen = (i: number) => !rows[i].error && (chosen[i] ?? !duplicates[i])
  const toImport = rows.filter((_, i) => isChosen(i))
  const duplicateCount = duplicates.filter(Boolean).length

  function handlePaste(text: string) {
    setRaw(text)
    setRows(text.trim() ? parseExcelPaste(text) : [])
    setChosen({})
    setError('')
  }

  async function handleImport() {
    setImporting(true)
    setError('')
    const res = await fetch('/api/v1/investment-transactions/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        goal_id: goalId || null,
        transactions: toImport.map((r) => ({
          fund_id: fundId,
          investment_date: r.investment_date,
          amount_vnd: r.amount_vnd,
          unit_price: r.unit_price,
          units: r.units,
        })),
      }),
    }).catch(() => null)
    setImporting(false)
    const answer = await res?.json().catch(() => null)
    if (res?.ok) {
      const refused = answer?.errors?.length ?? 0
      if (refused > 0) toast.error(t('importRefused', { count: refused }))
      onImported()
      return
    }
    setError(t(answer?.code === 'goal_completed' ? 'importGoalFinished' : 'importFailed'))
    // A lost connection does not say whether the rows were saved. Compare with
    // the ledger again, so that a second try marks them instead of doubling them.
    setRecorded(null)
    setAttempt((n) => n + 1)
  }

  const cell = { padding: '7px 10px', textAlign: 'right' } as const

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
      <Field label={t('assetFund')}>
        <select value={fundId} onChange={(e) => { setFundId(e.target.value); setChosen({}) }} className="cn-input" style={{ cursor: 'pointer' }}>
          <option value="">{t('selectFund')}</option>
          {funds.map((f) => <option key={f.id} value={f.id}>{f.code} - {f.name}</option>)}
        </select>
      </Field>
      <Field label={t('importGoal')}>
        <select value={goalId} onChange={(e) => setGoalId(e.target.value)} className="cn-input" style={{ cursor: 'pointer' }}>
          <option value="">{t('noGoal')}</option>
          {goals.map((g) => <option key={g.goal_id} value={g.goal_id}>{g.goal_name}</option>)}
        </select>
      </Field>
      <Field label={t('pasteFromExcel')}>
        <div style={{ fontSize: 11, color: 'var(--c-muted)', marginBottom: 6 }}>Tháng | Tiền chuyển | (skip) | NAV | CCQ</div>
        <textarea value={raw} onChange={(e) => handlePaste(e.target.value)} rows={5} className="cn-input tabular" style={{ resize: 'vertical', fontFamily: 'monospace' }}
          placeholder={'7/2023\t10,000,000\t9,876,543\t23,375.28\t422.52\n8/2023\t10,000,000\t9,876,543\t24,100.00\t409.81'} />
      </Field>

      {rows.length > 0 && (
        <div>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-muted)', marginBottom: 6 }}>
            {t('importPreview', { valid: rows.filter((r) => !r.error).length, total: rows.length })}
          </div>
          {duplicateCount > 0 && (
            <div data-testid="import-duplicates" style={{ fontSize: 12, lineHeight: 1.5, padding: '8px 10px', borderRadius: 8, marginBottom: 8, background: 'var(--c-warn-tint)', color: 'var(--c-warn)' }}>
              {t('importDuplicates', { count: duplicateCount })}
            </div>
          )}
          <div className="cn-card" style={{ overflow: 'auto', maxHeight: 220 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ background: 'var(--c-card-2)' }}>
                  {['', t('colImportDate'), t('colImportAmount'), t('colImportNav'), t('colImportUnits'), ''].map((h, i) => (
                    <th key={i} style={{ padding: '7px 10px', textAlign: i <= 1 ? 'left' : 'right', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', color: 'var(--c-muted)', letterSpacing: '0.05em' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} data-testid="import-preview-row" style={{ borderTop: '1px solid var(--c-line)', background: r.error === 'header' ? 'var(--c-card-2)' : r.error ? 'var(--c-neg-tint)' : duplicates[i] ? 'var(--c-warn-tint)' : 'var(--c-card)' }}>
                    <td style={{ padding: 0, width: 36 }}>
                      {!r.error && (
                        <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minWidth: 36, minHeight: 36, cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={isChosen(i)}
                            onChange={(e) => setChosen((c) => ({ ...c, [i]: e.target.checked }))}
                            aria-label={t('importRow', { row: i + 1 })}
                          />
                        </label>
                      )}
                    </td>
                    {/* A value that could not be read shows what was pasted instead. A row whose
                        columns can't be told apart shows as one line. */}
                    {r.error === 'header' || r.error === 'tooFewColumns' ? (
                      <td colSpan={4} style={{ padding: '7px 10px', color: 'var(--c-muted)', overflowWrap: 'anywhere' }}>{r.cells.filter(Boolean).join(' | ')}</td>
                    ) : (
                      <>
                        <td style={{ padding: '7px 10px', color: 'var(--c-ink)' }}>{r.investment_date || r.cells[0] || '—'}</td>
                        <td className="tabular" style={cell}>{isNaN(r.amount_vnd) ? r.cells[1] || '—' : Math.round(r.amount_vnd).toLocaleString('vi-VN')}</td>
                        <td className="tabular" style={cell}>{isNaN(r.unit_price) ? r.cells[3] || '—' : fmtNav(r.unit_price)}</td>
                        <td className="tabular" style={cell}>{isNaN(r.units) ? r.cells[4] || '—' : fmtUnits(r.units)}</td>
                      </>
                    )}
                    <td style={cell}>
                      {r.error ? <span style={{ color: r.error === 'header' ? 'var(--c-muted)' : 'var(--c-neg)', fontSize: 11 }}>{t(`importError_${r.error}`)}</span>
                        : duplicates[i] ? <span style={{ color: 'var(--c-warn)', fontSize: 11 }}>{t(`importDuplicate_${duplicates[i]}`)}</span>
                        : <span style={{ color: 'var(--c-pos)' }}>✓</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Unchecked rows are not offered for import: the check is what stops a
          table pasted twice from counting twice. */}
      {checkFailed && <LoadError compact isVI={locale === 'vi'} onRetry={() => { setRecorded(null); setAttempt((n) => n + 1) }} />}
      {error && <div role="alert" style={{ fontSize: 13, color: 'var(--c-neg)' }}>{error}</div>}

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={onCancel} className="cn-btn" style={{ flex: 1, justifyContent: 'center' }}>{tc('cancel')}</button>
        <PendingButton onClick={handleImport} pending={importing || checking} pendingLabel={t(importing ? 'importing' : 'importChecking')} className="cn-btn primary" style={{ flex: 2, justifyContent: 'center' }} disabled={!fundId || toImport.length === 0 || checkFailed}>
          {t('importCount', { count: toImport.length })}
        </PendingButton>
      </div>
    </div>
  )
}
