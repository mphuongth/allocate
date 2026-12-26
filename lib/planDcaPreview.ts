// What `seed_and_sync_plan_dca` (the RPC that runs when the plan page opens a
// month) would leave in plan_dca_amounts, worked out without writing. The
// dashboard asks how the month stands, and looking at it must not change it.

interface Amount { fund_id: string; goal_id: string | null; amount_vnd: number; is_override?: boolean | null }
interface Fund { id: string; name: string; is_dca?: boolean | null; dca_monthly_amount_vnd?: number | null; dca_goal_id?: string | null }
interface Purchase { fund_id: string | null; goal_id: string | null; amount_vnd: number; units: number | null; is_dca_seeded?: boolean | null }

export function previewPlanDca<A extends Amount, P extends Purchase>(input: {
  amounts: A[]; funds: Fund[]; skippedFundIds: string[]; purchases: P[]; goalNames: Map<string, string>
}): { amounts: (A | Amount)[]; purchases: P[] } {
  const { amounts, funds, purchases, goalNames } = input
  const bought = purchases.filter((p) => p.units != null)
  const active = new Map(funds.filter((f) => f.is_dca && (f.dca_monthly_amount_vnd ?? 0) > 0).map((f) => [f.id, f]))
  const named = (goalId: string | null) => ({
    savings_goals: goalId && goalNames.has(goalId) ? { goal_name: goalNames.get(goalId)! } : null,
  })

  const out: (A | Amount)[] = []
  for (const a of amounts) {
    const fund = active.get(a.fund_id)
    // A fund that stopped its DCA is planned no more — unless this month was bought.
    if (!fund) { if (bought.some((p) => p.fund_id === a.fund_id)) out.push(a); continue }
    const settled = bought.some((p) => p.fund_id === a.fund_id && (p.is_dca_seeded || p.goal_id === a.goal_id))
    if (settled) { out.push(a); continue }
    const goalId = fund.dca_goal_id ?? null
    out.push({ ...a, amount_vnd: a.is_override ? a.amount_vnd : fund.dca_monthly_amount_vnd!, goal_id: goalId, ...named(goalId) })
  }
  const known = new Set(amounts.map((a) => a.fund_id))
  const add = (id: string, goalId: string | null, amount: number) => {
    if (known.has(id)) return
    known.add(id)
    const fund = funds.find((f) => f.id === id)
    const line = {
      fund_id: id, goal_id: goalId, amount_vnd: amount, is_override: false, ...named(goalId),
      funds: fund ? { name: fund.name, dca_monthly_amount_vnd: fund.dca_monthly_amount_vnd ?? null } : null,
    }
    out.push(line)
  }
  // Bought before its planned amount was kept: planned at what it was.
  for (const p of bought) if (p.fund_id && p.is_dca_seeded) add(p.fund_id, p.goal_id, p.amount_vnd)
  for (const f of active.values()) {
    if (!input.skippedFundIds.includes(f.id)) add(f.id, f.dca_goal_id ?? null, f.dca_monthly_amount_vnd!)
  }
  // Pending rows are the plan's own placeholders; the amounts above stand for them.
  return { amounts: out, purchases: purchases.filter((p) => !(p.is_dca_seeded && p.units == null)) }
}
