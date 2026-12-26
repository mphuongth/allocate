import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateAmount, validateDate, validateEnum, validateNotes, validateRate, validateUUID } from '@/lib/validation'
import { BULK_MAX_BODY_BYTES, readJsonBody } from '@/lib/apiBody'
import { isFutureInvestmentDate } from '@/lib/dates'
import { archivedGoalError, completedGoalError, ownershipError } from '@/lib/assertOwned'

interface BatchTransaction {
  /** Absent means a fund, the only kind this route took at first. */
  asset_type?: 'fund' | 'bank' | 'gold'
  investment_date: string
  amount_vnd: number
  notes?: string | null
  /** Funds */
  fund_id?: string
  /** Funds and gold */
  unit_price?: number
  units?: number
  /** Deposits: both, or a flexible deposit with at most a rate */
  interest_rate?: number | null
  expiry_date?: string | null
}

interface InsertRow {
  user_id: string
  goal_id: string | null
  asset_type: 'fund' | 'bank' | 'gold'
  investment_date: string
  amount_vnd: number
  notes: string | null
  // Present on every row: a bulk insert takes its columns from all of them.
  fund_id: string | null
  unit_price: number | null
  units: number | null
  interest_rate: number | null
  expiry_date: string | null
}

function depositTerms(tx: BatchTransaction, startDate: string) {
  const interest_rate = tx.interest_rate == null ? null : validateRate(tx.interest_rate, 'interest_rate')
  const expiry_date = tx.expiry_date == null ? null : validateDate(tx.expiry_date, 'expiry_date')
  if (interest_rate != null && interest_rate < 0) throw new ValidationError('interest_rate must not be negative')
  if (expiry_date && expiry_date <= startDate) throw new ValidationError('expiry_date must be after investment_date')
  if (expiry_date && !interest_rate) throw new ValidationError('interest_rate is required with expiry_date')
  return { fund_id: null, unit_price: null, units: null, interest_rate, expiry_date }
}

function unitTerms(tx: BatchTransaction) {
  const unit_price = validateAmount(tx.unit_price, 'unit_price')
  if (unit_price <= 0) throw new ValidationError('unit_price must be > 0')
  const units = validateAmount(tx.units, 'units')
  if (units <= 0) throw new ValidationError('units must be > 0')
  return { unit_price, units, interest_rate: null, expiry_date: null }
}

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // 500 rows is a legitimate body here, so this route opts out of the default
  // limit — see BULK_MAX_BODY_BYTES for the arithmetic.
  const parsed = await readJsonBody(request, { maxBytes: BULK_MAX_BODY_BYTES })
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const { transactions, goal_id } = body as { transactions: BatchTransaction[]; goal_id?: string | null }

  if (!Array.isArray(transactions) || transactions.length === 0) {
    return NextResponse.json({ error: 'transactions must be a non-empty array.' }, { status: 400 })
  }
  if (transactions.length > 500) {
    return NextResponse.json({ error: 'Cannot import more than 500 transactions at once.' }, { status: 400 })
  }

  // One goal for the whole import (#906), checked as a single create checks it.
  let goalId: string | null = null
  if (goal_id) {
    try {
      goalId = validateUUID(goal_id, 'goal_id')
    } catch (e) {
      if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
      throw e
    }
    const refused = await ownershipError(supabase, 'savings_goals', 'goal_id', goalId, user.id, 'goal')
      ?? await archivedGoalError(supabase, goalId, user.id)
    if (refused) return refused
  }

  // Validate each row and collect errors
  const errors: { index: number; message: string }[] = []
  const validRows: InsertRow[] = []

  transactions.forEach((tx, i) => {
    try {
      const assetType = validateEnum(tx.asset_type ?? 'fund', ['fund', 'bank', 'gold'] as const, 'asset_type')
      const investmentDate = validateDate(tx.investment_date, 'investment_date')
      if (isFutureInvestmentDate(investmentDate)) throw new ValidationError('Investment date cannot be in the future.')
      const amount = validateAmount(tx.amount_vnd, 'amount_vnd')
      if (amount <= 0) throw new ValidationError('amount_vnd must be > 0')

      validRows.push({
        user_id: user.id,
        goal_id: goalId,
        asset_type: assetType,
        investment_date: investmentDate,
        amount_vnd: amount,
        notes: validateNotes(tx.notes),
        ...(assetType === 'bank'
          ? depositTerms(tx, investmentDate)
          : { fund_id: assetType === 'fund' ? validateUUID(tx.fund_id, 'fund_id') : null, ...unitTerms(tx) }),
      })
    } catch (e) {
      if (e instanceof ValidationError) {
        errors.push({ index: i, message: e.message })
      } else {
        throw e
      }
    }
  })

  // Verify all fund_ids belong to the user (only ones that passed UUID validation)
  const fundIds = [...new Set(validRows.flatMap((t) => t.fund_id ?? []))]
  if (fundIds.length > 0) {
    const { data: userFunds } = await supabase
      .from('funds')
      .select('id')
      .eq('user_id', user.id)
      .in('id', fundIds)

    const validFundIds = new Set((userFunds ?? []).map((f: { id: string }) => f.id))
    const invalidFunds = fundIds.filter((id) => !validFundIds.has(id))
    if (invalidFunds.length > 0) {
      return NextResponse.json({ error: 'One or more fund IDs are invalid or do not belong to you.' }, { status: 403 })
    }
  }

  if (validRows.length === 0) {
    return NextResponse.json({ inserted: 0, errors }, { status: 400 })
  }

  const { data: created, error } = await supabase.from('investment_transactions').insert(validRows).select('transaction_id')
  const finished = completedGoalError(error)
  if (finished) return finished
  if (error) return NextResponse.json({ error: 'Failed to insert transactions' }, { status: 500 })

  return NextResponse.json({ inserted: validRows.length, ids: (created ?? []).map((r) => r.transaction_id), errors }, { status: 201 })
}
