import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateUUID } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'
import { archivedGoalError, completedGoalError, ownershipError } from '@/lib/assertOwned'
import { contentionError } from '@/lib/contention'

const MAX_HOLDINGS = 100

function idList(value: unknown, field: string): string[] {
  if (value == null) return []
  if (!Array.isArray(value)) throw new ValidationError(`${field} must be a list`)
  if (value.length > MAX_HOLDINGS) throw new ValidationError(`${field} accepts at most ${MAX_HOLDINGS} ids`)
  return value.map((id, i) => validateUUID(id, `${field}[${i}]`))
}

// Assign several Unallocated holdings to one goal (#863). All of them move or
// none does: the move is one database function, not one request per holding.
export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response

  let goalId: string
  let fundIds: string[]
  let transactionIds: string[]
  try {
    goalId = validateUUID(parsed.body.goal_id, 'goal_id')
    fundIds = idList(parsed.body.fund_ids, 'fund_ids')
    transactionIds = idList(parsed.body.transaction_ids, 'transaction_ids')
    if (fundIds.length + transactionIds.length === 0) throw new ValidationError('Choose at least one holding')
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  const refused = await ownershipError(supabase, 'savings_goals', 'goal_id', goalId, user.id, 'goal')
    ?? await archivedGoalError(supabase, goalId, user.id)
  if (refused) return refused

  const { error } = await supabase.rpc('assign_holdings_to_goal', {
    p_goal_id: goalId,
    p_fund_ids: fundIds,
    p_transaction_ids: transactionIds,
  })
  if (!error) return NextResponse.json({ assigned: fundIds.length + transactionIds.length })

  if (error.code === 'P0002') {
    return NextResponse.json({
      error: 'One of these holdings has already been moved, so none was assigned. Refresh and try again.',
      code: 'holding_moved',
    }, { status: 409 })
  }
  const known = completedGoalError(error)
    ?? contentionError(error, 'These holdings were being changed at the same time. Try again.', 'holdings_busy')
  if (known) return known
  console.error('assign holdings: failed', error.message)
  return NextResponse.json({ error: 'Failed to assign. No holding was moved.' }, { status: 500 })
}
