import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateAmount, validateBankCode, validateDate, validateEnum, validateNotes, validateRate, validateUUID, validateYearMonth } from '@/lib/validation'
import { monthStart, movedYm } from '@/lib/planPeriod'
import { parseTradeDetails } from '@/lib/tradeInput'
import { readJsonBody, type JsonBody } from '@/lib/apiBody'
import { bonusRefusal } from '@/lib/bonuses'
import { editWithBonusPart, type Client } from '@/lib/bonusesServer'
import { completedGoalError } from '@/lib/assertOwned'
import { isFutureInvestmentDate } from '@/lib/dates'
import { subtypeResetFields } from '@/lib/assetTypeFields'
import { contentionError } from '@/lib/contention'
import { openingBalanceRefusal, partAt, recordedProblem } from '@/lib/openingBalances'
import { loadRecordedBalance } from '@/lib/openingBalanceData'

const ASSET_TYPES = ['fund', 'bank', 'stock', 'gold'] as const

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  let txId: string
  try {
    txId = validateUUID(id, 'transaction_id')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: transaction, error } = await supabase
    .from('investment_transactions')
    .select('*, savings_goals(goal_name)')
    .eq('transaction_id', txId)
    .eq('user_id', user.id)
    .single()

  if (error || !transaction) return NextResponse.json({ error: 'Transaction not found' }, { status: 404 })
  return NextResponse.json(transaction)
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  const { bonus_vnd: bonusPart, ...body } = parsed.body
  const edit = () => editTransaction(supabase, user, id, body)
  return bonusPart === undefined ? edit() : editWithBonusPart(supabase, user.id, 'transaction_id', id, bonusPart, edit)
}

async function editTransaction(supabase: Client, user: { id: string }, id: string, body: JsonBody): Promise<NextResponse> {
  const { goal_id, asset_type, investment_date, amount_vnd, unit_price, units, interest_rate, expiry_date, notes, fund_id, bank_code, target_fund_id, accumulating, top_up_lock_days, affects_progress, plan_month, opening_part_vnd } = body

  let txId: string
  let cleanAssetType: typeof ASSET_TYPES[number] | undefined
  let cleanInvestmentDate: string | undefined
  let cleanAmount: number | undefined
  let cleanUnitPrice: number | null | undefined
  let cleanUnits: number | null | undefined
  let cleanInterestRate: number | null | undefined
  let cleanExpiryDate: string | null | undefined
  let cleanNotes: string | null | undefined
  let cleanGoalId: string | null | undefined
  let cleanFundId: string | null | undefined
  let cleanBankCode: string | null | undefined
  let cleanTargetFundId: string | null | undefined
  // "Tích luỹ" chosen on a term deposit: it becomes an accumulating book.
  let toBook = false
  let cleanLockDays: number | null = null
  let cleanAffectsProgress: boolean | undefined
  let namedYm: string | null = null
  let openingPart: number | null = null
  let details: ReturnType<typeof parseTradeDetails> = {}

  try {
    txId = validateUUID(id, 'transaction_id')

    if (asset_type !== undefined) {
      cleanAssetType = validateEnum(asset_type, ASSET_TYPES, 'asset_type')
    }
    if (cleanAssetType === 'fund' && fund_id === undefined) {
      throw new ValidationError('Fund selection is required for fund transactions.')
    }
    if (investment_date !== undefined && investment_date !== null && investment_date !== '') {
      cleanInvestmentDate = validateDate(investment_date, 'investment_date')
    }
    if (amount_vnd !== undefined) {
      const amt = validateAmount(amount_vnd, 'amount_vnd')
      if (amt <= 0) throw new ValidationError('Amount must be greater than 0.')
      cleanAmount = amt
    }
    if (unit_price !== undefined) {
      cleanUnitPrice = unit_price === null || unit_price === '' ? null : validateAmount(unit_price, 'unit_price')
    }
    if (units !== undefined) {
      cleanUnits = units === null || units === '' ? null : validateAmount(units, 'units')
    }
    if (interest_rate !== undefined) {
      cleanInterestRate = interest_rate === null || interest_rate === '' ? null : validateRate(interest_rate, 'interest_rate')
    }
    if (expiry_date !== undefined) {
      cleanExpiryDate = expiry_date === null || expiry_date === '' ? null : validateDate(expiry_date, 'expiry_date')
    }
    if (notes !== undefined) {
      cleanNotes = validateNotes(notes)
    }
    if (goal_id !== undefined) {
      cleanGoalId = goal_id === null || goal_id === '' ? null : validateUUID(goal_id, 'goal_id')
    }
    if (fund_id !== undefined) {
      cleanFundId = fund_id === null || fund_id === '' ? null : validateUUID(fund_id, 'fund_id')
    }
    if (bank_code !== undefined) {
      cleanBankCode = bank_code === null || bank_code === '' ? null : validateBankCode(bank_code, 'bank_code')
    }
    if (target_fund_id !== undefined) {
      cleanTargetFundId = target_fund_id === null || target_fund_id === '' ? null : validateUUID(target_fund_id, 'target_fund_id')
    }
    details = parseTradeDetails(body)
    if (opening_part_vnd != null) openingPart = validateAmount(opening_part_vnd, 'opening_part_vnd', { integer: true })
    if (plan_month) namedYm = validateYearMonth(plan_month, 'plan_month')
    if (affects_progress !== undefined) {
      if (typeof affects_progress !== 'boolean') throw new ValidationError('affects_progress must be a boolean')
      cleanAffectsProgress = affects_progress
    }
    if (accumulating !== undefined && accumulating !== null) {
      if (typeof accumulating !== 'boolean') throw new ValidationError('accumulating must be a boolean')
      toBook = accumulating
    }
    if (toBook && top_up_lock_days != null && top_up_lock_days !== '') {
      const days = Number(top_up_lock_days)
      if (!Number.isInteger(days) || days < 0) throw new ValidationError('top_up_lock_days must be a whole number of days')
      cleanLockDays = days
    }
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  // The same business-day check POST uses. Comparing `new Date(date) > new Date()`
  // parsed the plain date at UTC midnight, so between 00:00 and 06:59 Vietnam time
  // an edit was refused for the very date creation had just accepted (#591).
  if (cleanInvestmentDate && isFutureInvestmentDate(cleanInvestmentDate)) {
    return NextResponse.json({ error: 'Investment date cannot be in the future.' }, { status: 400 })
  }

  if (cleanGoalId) {
    const { data: goal } = await supabase
      .from('savings_goals')
      .select('goal_id')
      .eq('goal_id', cleanGoalId)
      .eq('user_id', user.id)
      .single()
    if (!goal) return NextResponse.json({ error: "You don't have permission to access this goal." }, { status: 403 })
  }

  // Verify fund ownership if provided — a valid UUID isn't proof of ownership,
  // so a known foreign fund_id can't be linked to this user's transaction (#474).
  if (cleanFundId) {
    const { data: fund } = await supabase
      .from('funds')
      .select('id')
      .eq('id', cleanFundId)
      .eq('user_id', user.id)
      .single()
    if (!fund) return NextResponse.json({ error: "You don't have permission to access this fund." }, { status: 403 })
  }

  // The target fund is a fund reference like fund_id, and is owned the same way.
  if (cleanTargetFundId) {
    const { data: fund } = await supabase
      .from('funds')
      .select('id')
      .eq('id', cleanTargetFundId)
      .eq('user_id', user.id)
      .single()
    if (!fund) return NextResponse.json({ error: "You don't have permission to access this fund." }, { status: 403 })
  }

  // An accumulating book shares goal + maturity across all tranches. Editing it
  // must update the whole group atomically — doing the row update and the cascade
  // as two separate statements risks a partial failure that splits the book across
  // goals/maturities. Route a book through the single-transaction RPC, which
  // cascades the book-level fields to every tranche and applies tranche-level
  // fields to the edited row together. Non-book holdings use the generic path below.
  const { data: existing } = await supabase
    .from('investment_transactions')
    .select('deposit_group_id, asset_type, transaction_type, investment_date, expiry_date, renewed_from_transaction_id, held_for_merge, consumed_by_inv_id, goal_id, fund_id, is_dca_seeded, recurring_saving_id, units, plan_month, amount_vnd, units_withdrawn, moved_to_fund_tx_id')
    .eq('transaction_id', txId)
    .eq('user_id', user.id)
    .single()
  if (!existing) return NextResponse.json({ error: 'Transaction not found' }, { status: 404 })

  // A sale's amount follows from its quantity and price, and money that moved into
  // another asset is one figure on two rows. Either is put right as a whole, in
  // PATCH …/sale: changed here alone, the rest would no longer agree with it.
  const movesMoney = (cleanAmount !== undefined && cleanAmount !== existing.amount_vnd)
    || (cleanInvestmentDate !== undefined && cleanInvestmentDate !== existing.investment_date)
    || (cleanAssetType !== undefined && cleanAssetType !== existing.asset_type)
  if (movesMoney) {
    let partOfSale = existing.transaction_type === 'withdrawal' && Boolean(existing.moved_to_fund_tx_id || (Number(existing.units_withdrawn) > 0 && cleanAmount !== undefined && cleanAmount !== existing.amount_vnd))
    if (existing.transaction_type !== 'withdrawal') {
      const { data: paidBy, error: paidErr } = await supabase
        .from('investment_transactions')
        .select('transaction_id')
        .eq('moved_to_fund_tx_id', txId)
        .eq('user_id', user.id)
      if (paidErr) return NextResponse.json({ error: 'Failed to update transaction' }, { status: 500 })
      partOfSale = (paidBy ?? []).length > 0
    }
    if (partOfSale) {
      return NextResponse.json({ error: 'This amount belongs to a sale or an internal move. Edit the whole move instead.', code: 'part_of_sale' }, { status: 409 })
    }
  }

  // "Count toward goal progress" is a withdrawal's flag, and the user's to
  // correct (#342): OFF keeps the money on the goal bar, which is right when it
  // was spent on the goal and double-counts it when it was re-deposited into the
  // goal. A held or consumed settlement is not offered the choice — the merge
  // pool already adds its cash to the bar, so it must always count (the table
  // refuses anything else, 20260731000001 / 20260815000005).
  if (cleanAffectsProgress !== undefined && (
    existing.transaction_type !== 'withdrawal'
    || existing.held_for_merge
    || existing.consumed_by_inv_id
  )) {
    return NextResponse.json(
      { error: 'Only a plain withdrawal can change whether it counts toward goal progress.', code: 'not_a_progress_withdrawal' },
      { status: 400 },
    )
  }

  // A deposit that becomes a book must be one a book can be made of: a live bank
  // deposit (20260815000002) — not a withdrawal, not a closed cycle, not cash
  // waiting to be merged into another deposit. A row that already is a book has
  // nothing to become, and is edited through the book RPC below.
  const becomesBook = toBook && !existing.deposit_group_id
  if (becomesBook && (
    (cleanAssetType ?? existing.asset_type) !== 'bank'
    || existing.transaction_type !== 'investment'
    || existing.renewed_from_transaction_id
    || existing.held_for_merge
  )) {
    return NextResponse.json(
      { error: 'Only a live bank deposit can become an accumulating book.', code: 'not_a_book_candidate' },
      { status: 400 },
    )
  }

  // The plan month it counts for moves with its day, both months recounted; one
  // the user named keeps it (lib/planPeriod). The table keeps plan_id in step.
  const movedTo = movedYm(existing, { date: cleanInvestmentDate, named: namedYm, units: cleanUnits })

  const changesAssetType = Boolean(cleanAssetType && existing.asset_type && cleanAssetType !== existing.asset_type)

  // A deposit matures after it opens, as on create (#927). Each date falls back to
  // the stored one, since a request may send only one. A row already stored the
  // wrong way round stays editable as long as the edit leaves its dates alone.
  const startDate = cleanInvestmentDate ?? existing.investment_date
  const maturity = cleanExpiryDate === undefined ? existing.expiry_date : cleanExpiryDate
  const movesTerm = changesAssetType || startDate !== existing.investment_date || maturity !== existing.expiry_date
  if (movesTerm && existing.transaction_type !== 'withdrawal'
      && (cleanAssetType ?? existing.asset_type) === 'bank'
      && startDate && maturity && maturity <= startDate) {
    return NextResponse.json(
      { error: 'expiry_date must be after investment_date', code: 'maturity_not_after_deposit' },
      { status: 400 },
    )
  }

  // Money that was in the opening balance is on two sides: the deposit, and what is
  // left of its month. They change together, in edit_over_opening_balance. Anything
  // that would make it another month's or another goal's money is undone first instead.
  const recorded = existing.asset_type === 'bank' && existing.transaction_type === 'investment'
    ? await loadRecordedBalance(supabase, user.id, txId) : null
  if (recorded === 'failed') return NextResponse.json({ error: 'Failed to update transaction' }, { status: 500 })
  const next = { amount: cleanAmount ?? existing.amount_vnd, rate: null, date: startDate, expiry: maturity }
  const resplit = !!recorded && next.amount !== recorded.deposit.amount
  if (recorded) {
    if (changesAssetType || (cleanGoalId !== undefined && cleanGoalId !== existing.goal_id) || (namedYm && namedYm !== recorded.countedYm)) {
      return NextResponse.json(openingBalanceRefusal({ message: 'opening balance: linked' }), { status: 409 })
    }
    const blocked = recordedProblem(recorded, next)
    if (blocked) {
      return NextResponse.json({ error: 'Transactions recorded since rest on this deposit. Change those first.', code: 'opening_balance_dependents' }, { status: 409 })
    }
    // Which money it now is was answered on figures that may have changed since.
    if (resplit && (openingPart === null || ![partAt(recorded, next.amount, false), partAt(recorded, next.amount, true)].includes(openingPart))) {
      return NextResponse.json(openingBalanceRefusal({ message: 'opening balance: changed' }), { status: 409 })
    }
  }
  const overBalance = recorded && { p_balance_id: recorded.balanceId, p_transaction_id: txId, p_part_vnd: resplit ? openingPart : recorded.part }
  const newYm = recorded ? null : movedTo

  // A book is a group of bank tranches sharing a goal, a maturity and a bank.
  // Converting one row out of `bank` would leave its siblings describing a
  // deposit that no longer exists — and the book RPC has no asset_type argument,
  // so the change would silently do nothing. Refuse it instead (#593).
  if (existing.deposit_group_id && changesAssetType) {
    return NextResponse.json(
      { error: 'An accumulating deposit book cannot be changed to another asset type.', code: 'book_type_change' },
      { status: 400 },
    )
  }

  // Only a single bank deposit has a target fund (20261001000001). A book's
  // tranches are settled by the book flows — and update_deposit_book has no
  // such field, so accepting one here would promise a change that never lands.
  if (cleanTargetFundId && (existing.deposit_group_id || (cleanAssetType ?? existing.asset_type) !== 'bank')) {
    return NextResponse.json({ error: 'Only a single bank deposit can have a target fund.' }, { status: 400 })
  }

  if (existing.deposit_group_id) {
    const change = {
      set_goal: goal_id !== undefined, goal_id: cleanGoalId ?? null,
      set_expiry: expiry_date !== undefined, expiry_date: cleanExpiryDate ?? null,
      set_amount: cleanAmount !== undefined, amount_vnd: cleanAmount ?? null,
      set_rate: interest_rate !== undefined, interest_rate: cleanInterestRate ?? null,
      set_investment: cleanInvestmentDate !== undefined, investment_date: cleanInvestmentDate ?? null,
      set_notes: notes !== undefined, notes: cleanNotes ?? null,
      // bank_code is book-level: the RPC cascades it to every tranche.
      set_bank: bank_code !== undefined, bank_code: cleanBankCode ?? null,
    }
    const { data: row, error: bookErr } = await (overBalance
      ? supabase.rpc('edit_over_opening_balance', { ...overBalance, p_book: change })
      : supabase.rpc('update_deposit_book', { p_tx_id: txId, ...Object.fromEntries(Object.entries(change).map(([key, value]) => [`p_${key}`, value])) }))
      .single()
    // A tranche is a holding like any other, so shrinking one below what has been
    // withdrawn from it is refused at the table (#608) — and this branch returns
    // before the mapping further down ever runs. Without its own check the same
    // conflict answers 400 for a plain deposit and 500 for a book tranche, which
    // tells the user the app broke rather than what to do about it.
    if (bookErr?.message?.includes('withdrawal invariant:')) {
      return NextResponse.json(
        {
          error: 'A withdrawal is recorded against this deposit. Remove it before changing the deposit this way.',
          code: 'withdrawal_invariant',
        },
        { status: 400 },
      )
    }
    if (bookErr || !row) {
      const refusal = openingBalanceRefusal(bookErr) ?? bonusRefusal(bookErr)
      if (refusal) return NextResponse.json(refusal, { status: 409 })
      if (bookErr?.message?.startsWith('accumulating top-up: ')) {
        return NextResponse.json(
          { error: bookErr.message.slice('accumulating top-up: '.length), code: 'top_up_locked_near_maturity' },
          { status: 400 },
        )
      }
      // An edit that breaks the handover — clearing a maturity, moving the
      // source's past its successor's — is the user's to correct (#638), and
      // the message says which rule it broke.
      if (bookErr?.message?.startsWith('successor book: ')) {
        return NextResponse.json(
          { error: bookErr.message.slice('successor book: '.length), code: 'successor_pairing' },
          { status: 409 },
        )
      }
      // The book changed between the unlocked read and the ordered lock the RPC
      // takes over the group (#653) — dissolved, or this tranche gone. It aborts
      // rather than write to a book that no longer exists, which is a reload,
      // not a fault: the collapse and merge-successor routes answer the same
      // message the same way.
      if (bookErr?.message?.includes('book changed since load')) {
        return NextResponse.json({ error: 'This deposit changed — please reload and try again.' }, { status: 409 })
      }
      console.error('update_deposit_book: atomic book edit failed', bookErr?.message)
      return NextResponse.json({ error: 'Failed to update deposit book' }, { status: 500 })
    }
    // The book RPC knows nothing of plans.
    if (newYm) {
      const { error: monthErr } = await supabase
        .from('investment_transactions')
        .update({ plan_month: monthStart(newYm) })
        .eq('transaction_id', txId)
        .eq('user_id', user.id)
      if (monthErr) {
        console.error('investment-transactions PUT: book tranche month not moved', monthErr.message)
        return NextResponse.json({ error: 'The deposit was saved, but its plan month was not updated. Save it again.' }, { status: 500 })
      }
    }
    return NextResponse.json(row)
  }

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
  // A type change drops the previous subtype's columns FIRST, so anything the
  // request restates for the new type overwrites the null below and anything it
  // omits is genuinely gone (#593). Without this the row kept contradictory
  // metadata — a "fund" holding still carrying a maturity and a bank code.
  if (changesAssetType && cleanAssetType) {
    Object.assign(updates, subtypeResetFields(existing.asset_type, cleanAssetType))
  }
  if (goal_id !== undefined) updates.goal_id = cleanGoalId
  if (cleanAssetType) updates.asset_type = cleanAssetType
  if (cleanInvestmentDate) updates.investment_date = cleanInvestmentDate
  if (newYm) updates.plan_month = monthStart(newYm)
  if (cleanAmount !== undefined) updates.amount_vnd = cleanAmount
  if (unit_price !== undefined) updates.unit_price = cleanUnitPrice
  if (units !== undefined) updates.units = cleanUnits
  if (interest_rate !== undefined) updates.interest_rate = cleanInterestRate
  if (expiry_date !== undefined) updates.expiry_date = cleanExpiryDate
  if (notes !== undefined) updates.notes = cleanNotes
  if (cleanAffectsProgress !== undefined) updates.affects_progress = cleanAffectsProgress
  if (fund_id !== undefined) updates.fund_id = cleanAssetType === 'fund' ? cleanFundId : null
  // Scope bank_code to bank deposits (mirror POST): a stray bank_code on a
  // fund/gold edit is forced to null. Effective type = the edit's asset_type if
  // provided, else the row's existing type.
  if (bank_code !== undefined) {
    const effType = cleanAssetType ?? existing.asset_type
    updates.bank_code = effType === 'bank' ? cleanBankCode : null
  }
  if (target_fund_id !== undefined) updates.target_fund_id = cleanTargetFundId
  // The anchor of a book is the row whose group is its own id — what POST
  // writes for a new one. A book has no target fund: its tranches are settled
  // by the book flows, and the table refuses the pair (20261001000001).
  if (becomesBook) {
    updates.deposit_group_id = txId
    updates.target_fund_id = null
    if (cleanLockDays != null) updates.top_up_lock_days = cleanLockDays
  }
  // The plan line a row stands for goes by its fund and goal. Turned to another
  // fund, another goal or another kind of asset, it is that one's money: it stops
  // being the line it was planned as, which then waits for its own purchase. A row
  // with no goal that is given one is only being filed.
  const leavesGoal = existing.goal_id != null && cleanGoalId !== undefined && cleanGoalId !== existing.goal_id
  if (existing.is_dca_seeded && (changesAssetType || leavesGoal
      || (updates.fund_id !== undefined && updates.fund_id !== existing.fund_id))) {
    updates.is_dca_seeded = false
  }
  if (existing.recurring_saving_id && (changesAssetType || leavesGoal)) updates.recurring_saving_id = null
  // A trade recorded before its NAV was matched is priced at the NAV the app knew and
  // flagged as estimated (20261001000001). Saving it here is the user's
  // correction, so the flag goes unless they say it still waits; and a row that stops being a fund cannot
  // carry an estimate of fund units at all.
  const { units_estimated: stillEstimated, ...costs } = details
  Object.assign(updates, costs)
  updates.units_estimated = stillEstimated === true && (cleanAssetType ?? existing.asset_type) === 'fund'

  const { data: transaction, error } = overBalance
    ? await supabase.rpc('edit_over_opening_balance', { ...overBalance, p_changes: updates }).single()
    : await supabase
      .from('investment_transactions')
      .update(updates)
      .eq('transaction_id', txId)
      .eq('user_id', user.id)
      .select()
      .single()
  const refusal = openingBalanceRefusal(error) ?? bonusRefusal(error)
  if (refusal) return NextResponse.json(refusal, { status: 409 })

  // A deposit that has already been settled for merge cannot have its amount or
  // goal changed: the settlement is a statement about that balance, and moving it
  // underneath would revive the deposit in net worth while its cash still sits in
  // the pool (#588). A conflict the user resolves — "Bỏ chờ gộp" removes the
  // settlement and restores the deposit — not a missing row, so 404 would
  // misdescribe it. The prefix marks a rule this codebase authored.
  // The book rules the table enforces (20260802000002). The guard above reads
  // deposit_group_id before the write, so a deposit that becomes a book in
  // between — a recurring top-up self-groups its anchor — is caught here
  // instead. It is the same refusal, and 404 would call it a missing row.
  if (error?.message?.startsWith('deposit book: ')) {
    return NextResponse.json(
      { error: 'An accumulating deposit book cannot be changed to another asset type.', code: 'book_type_change' },
      { status: 400 },
    )
  }

  if (error?.message?.startsWith('held settlement: ')) {
    return NextResponse.json(
      {
        error: 'A settlement is recorded against this deposit. Remove that settlement before changing it.',
        code: 'held_settlement_parked',
      },
      { status: 409 },
    )
  }

  // The withdrawal invariant refused the edit. An asset-type change can create the
  // shape a withdrawal may not wear — a holding becoming a fund purchase while a
  // withdrawal that is not keyed by a fund draws on it (#606) — and the row is
  // right there on screen, so 404 'not found' would describe it as something else
  // entirely. Matched on the family prefix, exactly as POST does, so a refusal
  // added later cannot fall through as the wrong status.
  if (error?.message?.includes('withdrawal invariant:')) {
    return NextResponse.json(
      {
        error: 'A withdrawal is recorded against this holding. Remove it before changing the holding this way.',
        code: 'withdrawal_invariant',
      },
      { status: 400 },
    )
  }

  // A settled transaction of a finished goal is refused by the ledger freeze —
  // not missing, which is what the catch-all below would claim (#650).
  const doneErr = completedGoalError(error)
  if (doneErr) return doneErr

  // Contention is not a missing row either. Raising principal_withdrawn on a
  // tranche makes the unlinker wait for the book's anchor, which a concurrent
  // close holds (#650) — reported as 404 it would read as "that transaction is
  // gone", for a row sitting right there on screen.
  const busy = contentionError(error, 'This holding was being changed at the same time. Nothing was saved — try again.', 'holding_busy')
  if (busy) return busy

  if (error || !transaction) return NextResponse.json({ error: 'Transaction not found' }, { status: 404 })

  // (Accumulating books took the atomic update_deposit_book path above; only
  // non-book holdings reach here, so there's no goal/maturity cascade to do.)
  return NextResponse.json(transaction)
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  let txId: string
  try {
    txId = validateUUID(id, 'transaction_id')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // A merge folds a source's cash into the anchor's principal and closes the source
  // with a withdrawal stamped consumed_by_inv_id = the anchor. Deleting that
  // withdrawal would re-open the source at full value while its cash still sits in
  // the anchor → double-count. This applies to BOTH fold paths:
  //   • held ("Để dành gộp"): the held withdrawal, consumed when the merge runs;
  //   • live: the plain withdrawal the merge RPC opens for a sibling source.
  // Both carry consumed_by_inv_id, so the guard keys on that marker alone (not on
  // held_for_merge). The UI hides the affordances once consumed, but a stale tab or
  // the ledger's per-row delete (shown on every row) must not get through.
  //
  // The guard is the DELETE's own WHERE clause, not a SELECT before it (#526).
  // As two statements there was a window a merge could commit into, and the
  // SELECT's dropped error fell through to an unguarded DELETE. As one statement
  // there is nothing to race: a concurrent merge either commits first — Postgres
  // re-evaluates the predicate against the updated row and deletes nothing — or
  // finds the row already gone.
  const { data: deleted, error } = await supabase
    .from('investment_transactions')
    .delete()
    .eq('transaction_id', txId)
    .eq('user_id', user.id)
    .is('consumed_by_inv_id', null)
    .select('transaction_id')

  if (error) {
    // The deposit still has a settlement parked against it (#588). Deleting it
    // nulls the settlement's only link back to what it closed, and the deferred
    // source check refuses that at the end of the transaction — another conflict
    // the user resolves ("Bỏ chờ gộp" removes the settlement and restores the
    // deposit), not a fault. The prefix marks a rule this codebase authored;
    // anything else the database says is not quoted back.
    if (error.message?.startsWith('held settlement: ')) {
      return NextResponse.json(
        {
          error: 'A settlement is parked against this deposit. Remove that settlement before deleting it.',
          code: 'held_settlement_parked',
        },
        { status: 409 },
      )
    }
    // The anchor of an accumulating book that still holds top-ups (20260903000003).
    // deposit_group_id has no foreign key, so nothing else would have stopped it,
    // and the damage only surfaces at maturity when the book can no longer be
    // collapsed. A conflict with a remedy — remove the top-ups, or dissolve the
    // book — not a fault. This is the only 'deposit book: ' refusal a DELETE can
    // reach: the other two in that family are both UPDATE-side (20260802000002).
    if (error.message?.startsWith('deposit book: ')) {
      return NextResponse.json(
        {
          error: 'This deposit is the first instalment of an accumulating book, and the later instalments are filed under it. Remove them first, or delete the whole book.',
          code: 'book_anchor',
        },
        { status: 409 },
      )
    }
    // A renewal — and a book collapse — rolls the SAME row forward and appends a
    // history snapshot pointing back at it, so the row Recent Activity shows
    // dated "the day I renewed" IS the deposit, not a record of the renewal.
    // Deleting it removes the holding and, because the link is ON DELETE SET
    // NULL, hands every closed cycle back as a live holding at its old principal
    // and old maturity. 20260903000001 refuses that; this says so in terms the
    // user can act on, because a 500 would call an ordinary ledger click a server
    // fault. The prefix marks a rule this codebase authored.
    if (error.message?.startsWith('renewal history: ')) {
      return NextResponse.json(
        {
          error: 'This deposit has been renewed, so its past cycles are recorded against it. Delete those cycles from the goal history first if you really mean to remove it.',
          code: 'renewal_history',
        },
        { status: 409 },
      )
    }
    // The mirror image of the guard above. Two columns reference this table with
    // no ON DELETE action, so deleting a deposit that either one points at raises
    // a foreign-key violation — a conflict the user can resolve, not a server
    // fault, so it must not read as a 500.
    //
    // The two need different remedies, which is why this doesn't collapse into
    // one message: consumed_by_inv_id means a merge already happened and must be
    // undone, while merge_anchor_inv_id is stamped when a settlement is HELD —
    // before any merge — so telling that caller to undo a merge sends them
    // looking for something that doesn't exist. Postgres names the violated
    // constraint in the error, which is where the distinction comes from.
    if (error.code === '23503') {
      const violation = `${error.message ?? ''} ${error.details ?? ''}`
      if (violation.includes('consumed_by_inv_id')) {
        return NextResponse.json(
          { error: 'Another settlement has been merged into this deposit, so it cannot be removed.', code: 'merge_target' },
          { status: 409 },
        )
      }
      if (violation.includes('merge_anchor_inv_id')) {
        return NextResponse.json(
          { error: 'A settlement is waiting to be merged into this deposit. Cancel that pending settlement before removing it.', code: 'settlement_pending' },
          { status: 409 },
        )
      }
      return NextResponse.json(
        { error: 'Another record still references this transaction. Remove that reference before deleting it.', code: 'referenced' },
        { status: 409 },
      )
    }
    // A withdrawal is still drawn on this holding (#608). Deleting it would leave
    // that cash filed under no holding at all — the ledger owes what nothing backs
    // — so the invariant refuses it. A conflict the user resolves by removing the
    // withdrawal first, not a fault, and 500 would call it one. Matched on the
    // family prefix exactly as PUT and POST do, so a refusal added later cannot
    // fall through as the wrong status.
    if (error.message?.includes('withdrawal invariant:')) {
      return NextResponse.json(
        {
          error: 'A withdrawal is recorded against this holding. Remove it before deleting the holding.',
          code: 'withdrawal_invariant',
        },
        { status: 409 },
      )
    }
    if (error.message?.startsWith('move to fund: ')) {
      return NextResponse.json(
        { error: 'This money bought another asset. Delete that purchase to undo both.', code: 'transfer_linked' },
        { status: 409 },
      )
    }
    if (error.message?.startsWith('undo move: ')) {
      return NextResponse.json(
        { error: 'The deposit this money came from was renewed since, so the move cannot be undone.', code: 'source_renewed' },
        { status: 409 },
      )
    }
    // A book promised to a successor is deliberately undeletable (#638): losing
    // the plan is the failure the link exists to prevent. Say what to do about
    // it rather than reporting a server fault.
    if (error.message?.startsWith('successor book: ')) {
      return NextResponse.json(
        { error: error.message.slice('successor book: '.length), code: 'successor_planned' },
        { status: 409 },
      )
    }
    const doneErr = completedGoalError(error)
    if (doneErr) return doneErr
    console.error('investment-transactions delete: statement failed', error.message)
    return NextResponse.json({ error: 'Failed to delete transaction', code: 'delete_failed' }, { status: 500 })
  }
  if (deleted && deleted.length > 0) {
    return NextResponse.json({ message: 'Transaction deleted.' })
  }

  // Nothing matched: either the row is gone, or it survived the guard. Only a
  // read can tell those apart, and it runs strictly AFTER the delete — it can no
  // longer influence whether anything is removed.
  const { data: surviving, error: lookupErr } = await supabase
    .from('investment_transactions')
    .select('transaction_id')
    .eq('transaction_id', txId)
    .eq('user_id', user.id)
    .maybeSingle()

  if (lookupErr) {
    // Don't guess: 404 would claim the settlement is gone when it may still be
    // there, and 409 would block a delete that legitimately found nothing.
    console.error('investment-transactions delete: could not classify a no-op delete', lookupErr.message)
    return NextResponse.json({ error: 'Failed to delete transaction', code: 'delete_failed' }, { status: 500 })
  }
  if (!surviving) return NextResponse.json({ error: 'Transaction not found', code: 'not_found' }, { status: 404 })

  // The row is still there, so the guard is what stopped the delete.
  return NextResponse.json(
    { error: 'This settlement is part of a completed merge, so it cannot be removed.', code: 'settlement_consumed' },
    { status: 409 },
  )
}
