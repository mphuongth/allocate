'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Download } from 'lucide-react'
import PendingButton from '@/components/ui/PendingButton'
import { fmt, fmtNav, fmtUnits } from '@/lib/formatters'
import { guessMapping, IMPORT_FIELDS, parseExcelPaste, type ColumnMapping, type ImportField, type ImportKind, type ParsedRow } from '@/lib/parseExcelPaste'
import { downloadTemplate, templateText } from '@/lib/importTemplate'
import { findDuplicates } from '@/lib/importDuplicates'
import LoadError from './LoadError'
import type { LedgerTransaction } from '@/features/dashboard/transactionUtils'
import { fmtFundUnits, fundUnitRule } from '@/lib/fundUnits'
import UnitsCheck from './UnitsCheck'

interface Props {
  funds: { id: string; name: string; code: string; fund_type?: string }[]
  /** Active goals only: a finished one takes no new money. */
  goals: { goal_id: string; goal_name: string }[]
  locale: string
  /** Side by side in a table, or a card for each row where a table would run off the screen. */
  desktop?: boolean
  onCancel: () => void
  /** The transactions it created, so the caller can offer to take them back. */
  onImported: (ids: string[]) => void
}

const KINDS = ['fund', 'bank', 'gold'] as const
const KIND_LABELS = { fund: 'assetFund', bank: 'assetBank', gold: 'assetGold' } as const

/** The purchases already recorded between two dates, every page of them. */
async function fetchRecorded(kind: ImportKind, fundId: string, from: string, to: string): Promise<LedgerTransaction[]> {
  const rows: LedgerTransaction[] = []
  for (let page = 1; ; page++) {
    const params = new URLSearchParams({ asset_type: kind, from_date: from, to_date: to, limit: '1000', page: String(page) })
    if (kind === 'fund') params.set('fund_id', fundId)
    // A renewed deposit keeps its first terms only in its history.
    if (kind === 'bank') params.set('include_history', 'true')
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
export default function ImportForm({ funds, goals, locale, desktop = true, onCancel, onImported }: Props) {
  const t = useTranslations('transactions')
  const tc = useTranslations('common')
  const [kind, setKind] = useState<ImportKind>('fund')
  const [fundId, setFundId] = useState('')
  const [goalId, setGoalId] = useState('')
  const [raw, setRaw] = useState('')
  // The columns as the user set them; null while the guess stands.
  const [ownMapping, setOwnMapping] = useState<ColumnMapping | null>(null)
  const mapping = ownMapping ?? guessMapping(raw, kind)
  const picked = funds.find((f) => f.id === fundId)
  const fundKind = { code: picked?.code, type: picked?.fund_type }
  const unitRule = fundUnitRule(kind === 'fund' ? fundKind : {})
  const rows = parseExcelPaste(raw, kind, mapping, unitRule)
  // Only the rows the user decided on; the rest follow the duplicate check.
  const [chosen, setChosen] = useState<Record<number, boolean>>({})
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')

  const dates = rows.filter((r) => !r.error).map((r) => r.investment_date).sort()
  const from = dates[0]
  const to = dates[dates.length - 1]
  // The ledger rows to compare with, and the question they answer. The page of
  // the ledger behind this form is not enough: it holds the newest 20.
  const ready = kind !== 'fund' || fundId !== ''
  const question = ready && from ? [kind, fundId, from, to].join('|') : ''
  const [recorded, setRecorded] = useState<{ question: string; rows: LedgerTransaction[] | null } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const checking = question !== '' && recorded?.question !== question
  const checkFailed = !checking && question !== '' && recorded?.rows === null

  useEffect(() => {
    if (!question) return
    let current = true
    fetchRecorded(kind, fundId, from, to)
      .catch(() => null)
      .then((found) => { if (current) setRecorded({ question, rows: found }) })
    return () => { current = false }
  }, [question, kind, fundId, from, to, attempt])

  const duplicates = findDuplicates(rows, question && !checking ? recorded?.rows ?? [] : [], 10 ** -unitRule.decimals)
  const isChosen = (i: number) => !rows[i].error && (chosen[i] ?? !duplicates[i])
  const toImport = rows.filter((_, i) => isChosen(i))
  const duplicateCount = duplicates.filter(Boolean).length

  function handlePaste(text: string) {
    setRaw(text)
    // Another table: columns set for the last one say nothing about it.
    if (guessMapping(text, kind).length !== mapping.length || !raw.trim()) setOwnMapping(null)
    setChosen({})
    setError('')
  }

  function handleKind(next: ImportKind) {
    setKind(next)
    setOwnMapping(null)
    setChosen({})
    setError('')
  }

  function mapColumn(column: number, field: ImportField | null) {
    // One column per field: choosing it here takes it from where it was.
    setOwnMapping(mapping.map((f, i) => (i === column ? field : f === field ? null : f)))
    setChosen({})
  }

  const label = (field: ImportField) => t(`importField_${kind === 'gold' && (field === 'price' || field === 'units' || field === 'note') ? `gold_${field}` : field}` as 'importField_date')
  const header = IMPORT_FIELDS[kind].map(label)

  /** A field of one row, or what was pasted there when it could not be read. */
  function shown(row: ParsedRow, field: ImportField): string {
    const read = {
      date: row.investment_date,
      amount: isNaN(row.amount_vnd) ? '' : Math.round(row.amount_vnd).toLocaleString('vi-VN'),
      price: row.unit_price == null || isNaN(row.unit_price) ? '' : fmtNav(row.unit_price),
      units: row.units == null || isNaN(row.units) ? '' : kind === 'fund' ? fmtFundUnits(row.units, unitRule) : fmtUnits(row.units),
      rate: row.interest_rate == null ? '' : `${row.interest_rate.toLocaleString('vi-VN')}%`,
      maturity: row.expiry_date ?? '',
      note: row.notes ?? '',
    }[field]
    return read || row.cells[mapping.indexOf(field)] || '—'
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
          asset_type: kind,
          investment_date: r.investment_date,
          amount_vnd: r.amount_vnd,
          ...(kind === 'fund' ? { fund_id: fundId } : { notes: r.notes }),
          ...(kind === 'bank'
            ? { interest_rate: r.interest_rate, expiry_date: r.expiry_date }
            : { unit_price: r.unit_price, units: r.units }),
        })),
      }),
    }).catch(() => null)
    setImporting(false)
    const answer = await res?.json().catch(() => null)
    if (res?.ok) {
      const refused = answer?.errors?.length ?? 0
      if (refused > 0) toast.error(t('importRefused', { count: refused }))
      onImported(answer?.ids ?? [])
      return
    }
    setError(t(answer?.code === 'goal_completed' ? 'importGoalFinished' : 'importFailed'))
    // A lost connection does not say whether the rows were saved. Compare with
    // the ledger again, so that a second try marks them instead of doubling them.
    setRecorded(null)
    setAttempt((n) => n + 1)
  }

  // Beside the row's first value, so it is in view on a phone, where the table scrolls.
  const verdict = (i: number) => {
    const { error: reason } = rows[i]
    if (reason) return <div style={{ color: reason === 'header' ? 'var(--c-muted)' : 'var(--c-neg)', fontSize: 11, whiteSpace: 'normal' }}>{t(`importError_${reason}`)}</div>
    if (duplicates[i]) return <div style={{ color: 'var(--c-warn)', fontSize: 11, whiteSpace: 'normal' }}>{t(`importDuplicate_${duplicates[i]}`)}</div>
    return <><span style={{ color: 'var(--c-pos)', marginLeft: 6 }}>✓</span>{kind === 'fund' && <> <UnitsCheck units={rows[i].units} fund={fundKind} brief /></>}</>
  }
  const total = toImport.length > 0 && (
    <span data-testid="import-total" className="tabular">{t('importTotal', { count: toImport.length, amount: fmt(toImport.reduce((sum, r) => sum + r.amount_vnd, 0)) })}</span>
  )
  const tick = (i: number) => (
    <input
      type="checkbox"
      checked={isChosen(i)}
      onChange={(e) => setChosen((c) => ({ ...c, [i]: e.target.checked }))}
      aria-label={t('importRow', { row: i + 1 })}
    />
  )
  const tint = (i: number) => (rows[i].error === 'header' ? 'var(--c-card-2)' : rows[i].error ? 'var(--c-neg-tint)' : duplicates[i] ? 'var(--c-warn-tint)' : 'var(--c-card)')
  // A row whose columns can't be told apart shows as one line.
  const unread = (r: ParsedRow) => r.error === 'header' || r.error === 'tooFewColumns'
  const pasted = (r: ParsedRow) => r.cells.filter(Boolean).join(' | ')

  /** Every column of the row under its name: on a phone the table hid the last ones. */
  const card = (r: ParsedRow, i: number) => {
    const status = r.error ? t(`importError_${r.error}`) : duplicates[i] ? t(`importDuplicate_${duplicates[i]}`) : t('importOk')
    const color = r.error === 'header' ? 'var(--c-muted)' : r.error ? 'var(--c-neg)' : duplicates[i] ? 'var(--c-warn)' : 'var(--c-pos)'
    return (
      <label key={i} data-testid="import-preview-row" className="cn-card" style={{ display: 'grid', gridTemplateColumns: '28px minmax(0, 1fr)', padding: '10px 12px 10px 8px', background: tint(i), cursor: r.error ? undefined : 'pointer', fontSize: 13 }}>
        <span style={{ paddingTop: 1 }}>{!r.error && tick(i)}</span>
        <span style={{ display: 'grid', gap: 4, minWidth: 0 }}>
          {unread(r) ? <span style={{ color: 'var(--c-muted)', overflowWrap: 'anywhere' }}>{pasted(r)}</span> : <>
            <span className="tabular" style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontWeight: 600 }}>
              <span>{shown(r, 'date')}</span>
              <span>{shown(r, 'amount')}{r.computed === 'amount' && <span style={{ fontWeight: 400, color: 'var(--c-muted)' }}> ({t('importComputed')})</span>}</span>
            </span>
            <span className="tabular" style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 14px', fontSize: 12.5 }}>
              {IMPORT_FIELDS[kind].filter((f) => f !== 'date' && f !== 'amount').map((f) => (
                <span key={f} style={{ overflowWrap: 'anywhere' }}><span style={{ color: 'var(--c-muted)' }}>{label(f)}</span> {shown(r, f)}{r.computed === f && <span style={{ color: 'var(--c-muted)' }}> ({t('importComputed')})</span>}</span>
              ))}
            </span>
          </>}
          <span style={{ fontSize: 12, color }}>{status}{!r.error && kind === 'fund' && <> <UnitsCheck units={r.units} fund={fundKind} brief /></>}</span>
        </span>
      </label>
    )
  }
  const cell = { padding: '7px 10px', textAlign: 'right' } as const

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
      <Field label={t('importKind')}>
        <select value={kind} onChange={(e) => handleKind(e.target.value as ImportKind)} className="cn-input" style={{ cursor: 'pointer' }}>
          {KINDS.map((k) => <option key={k} value={k}>{t(KIND_LABELS[k])}</option>)}
        </select>
      </Field>
      {kind === 'fund' && <Field label={t('assetFund')}>
        <select value={fundId} onChange={(e) => { setFundId(e.target.value); setChosen({}) }} className="cn-input" style={{ cursor: 'pointer' }}>
          <option value="">{t('selectFund')}</option>
          {funds.map((f) => <option key={f.id} value={f.id}>{f.code} - {f.name}</option>)}
        </select>
      </Field>}
      <Field label={t('importGoal')}>
        <select value={goalId} onChange={(e) => setGoalId(e.target.value)} className="cn-input" style={{ cursor: 'pointer' }}>
          <option value="">{t('noGoal')}</option>
          {goals.map((g) => <option key={g.goal_id} value={g.goal_id}>{g.goal_name}</option>)}
        </select>
      </Field>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 12px' }}>
        <div style={{ flex: '1 1 220px', fontSize: 12, lineHeight: 1.5, color: 'var(--c-muted)' }}>{t('importHint', { columns: header.join(', ') })}{kind !== 'bank' && ` ${t('importTwoOfThree')}`}</div>
        <button type="button" onClick={() => downloadTemplate(kind, header)} className="cn-btn" style={{ fontSize: 12 }}>
          <Download size={14} />{t('importTemplate')}
        </button>
      </div>
      <Field label={t('pasteFromExcel')}>
        <textarea value={raw} onChange={(e) => handlePaste(e.target.value)} rows={5} className="cn-input tabular" style={{ resize: 'vertical', fontFamily: 'monospace' }}
          placeholder={kind === 'fund' ? '7/2023\t10,000,000\t23,375.28\t422.52\n8/2023\t10,000,000\t24,100.00\t409.81' : templateText(kind, header).split('\r\n')[1]} />
      </Field>

      {rows.length > 0 && (
        <div role="group" aria-label={t('importColumns')}>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-muted)', marginBottom: 6 }}>{t('importColumns')}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 8 }}>
            {mapping.map((field, i) => (
              <label key={i} style={{ minWidth: 0, fontSize: 11, color: 'var(--c-muted)' }}>
                <span style={{ display: 'block', marginBottom: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t('importColumn', { column: i + 1, sample: rows[0].cells[i] || '—' })}</span>
                <select value={field ?? ''} onChange={(e) => mapColumn(i, (e.target.value || null) as ImportField | null)} className="cn-input" style={{ cursor: 'pointer', padding: '8px 10px', fontSize: 13 }}>
                  <option value="">{t('importIgnore')}</option>
                  {IMPORT_FIELDS[kind].map((f) => <option key={f} value={f}>{label(f)}</option>)}
                </select>
              </label>
            ))}
          </div>
        </div>
      )}

      {rows.length > 0 && (
        <div>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-muted)', marginBottom: 6 }}>
            <span>{t('importPreview', { valid: rows.filter((r) => !r.error).length, total: rows.length })}</span>
            {desktop && total && <> · {total}</>}
          </div>
          {duplicateCount > 0 && (
            <div data-testid="import-duplicates" style={{ fontSize: 12, lineHeight: 1.5, padding: '8px 10px', borderRadius: 8, marginBottom: 8, background: 'var(--c-warn-tint)', color: 'var(--c-warn)' }}>
              {t('importDuplicates', { count: duplicateCount })}
            </div>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            {([['importAll', {}], ['importNone', Object.fromEntries(rows.map((_, i) => [i, false]))]] as const).map(([key, next]) => (
              <button key={key} type="button" className="cn-btn" onClick={() => setChosen(next)} style={{ fontSize: 12, minHeight: desktop ? undefined : 44 }}>{t(key)}</button>
            ))}
          </div>
          {!desktop && <div style={{ display: 'grid', gap: 8 }}>{rows.map(card)}</div>}
          {desktop && <div className="cn-card" style={{ overflow: 'auto', maxHeight: 220 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ background: 'var(--c-card-2)' }}>
                  {['', ...header].map((h, i) => (
                    <th key={i} style={{ padding: '7px 10px', textAlign: i <= 1 ? 'left' : 'right', fontSize: 11, fontWeight: 600, textTransform: 'uppercase', color: 'var(--c-muted)', letterSpacing: '0.05em' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} data-testid="import-preview-row" style={{ borderTop: '1px solid var(--c-line)', background: tint(i) }}>
                    <td style={{ padding: 0, width: 36 }}>
                      {!r.error && (
                        <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minWidth: 36, minHeight: 36, cursor: 'pointer' }}>
                          {tick(i)}
                        </label>
                      )}
                    </td>
                    {/* A value that could not be read shows what was pasted instead. */}
                    {unread(r) ? (
                      <td colSpan={header.length} style={{ padding: '7px 10px', color: 'var(--c-muted)', overflowWrap: 'anywhere' }}>{pasted(r)}{verdict(i)}</td>
                    ) : (
                      IMPORT_FIELDS[kind].map((f) => (
                        <td key={f} className="tabular" style={{ ...cell, textAlign: f === 'date' ? 'left' : 'right', whiteSpace: 'nowrap' }}>{shown(r, f)}{r.computed === f && <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>{t('importComputed')}</div>}{f === 'date' && verdict(i)}</td>
                      ))
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
        </div>
      )}

      {/* Unchecked rows are not offered for import: the check is what stops a
          table pasted twice from counting twice. */}
      {checkFailed && <LoadError compact isVI={locale === 'vi'} onRetry={() => { setRecorded(null); setAttempt((n) => n + 1) }} />}
      {error && <div role="alert" style={{ fontSize: 13, color: 'var(--c-neg)' }}>{error}</div>}

      {/* The button, and on a phone what it will record, stay in view over the dialog's own padding. */}
      <div data-testid="import-footer" style={{
        display: 'flex', flexWrap: 'wrap', gap: 8, position: 'sticky', background: 'var(--c-card)', borderTop: '1px solid var(--c-line)',
        ...(desktop ? { bottom: -18, margin: '0 -20px -18px', padding: '12px 20px 16px' } : { bottom: -24, margin: '0 -16px -24px', padding: '10px 16px calc(12px + env(safe-area-inset-bottom, 0px))' }),
      }}>
        {!desktop && total && <div className="first-letter:uppercase" style={{ flex: '1 0 100%', fontSize: 13, fontWeight: 600 }}>{total}</div>}
        <button type="button" onClick={onCancel} className="cn-btn" style={{ flex: 1, justifyContent: 'center' }}>{tc('cancel')}</button>
        <PendingButton onClick={handleImport} pending={importing || checking} pendingLabel={t(importing ? 'importing' : 'importChecking')} className="cn-btn primary" style={{ flex: 2, justifyContent: 'center' }} disabled={!ready || toImport.length === 0 || checkFailed}>
          {t('importCount', { count: toImport.length })}
        </PendingButton>
      </div>
    </div>
  )
}
