import { describe, it, expect, vi, beforeEach } from 'vitest'

const priceable = vi.hoisted(() => ({ result: true as boolean | null, etf: true as boolean | null }))

// Only the network call is stubbed; code normalization is pure and is what
// decides whether a code "changed", so the real one has to run here.
vi.mock('@/lib/fmarket-nav', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/fmarket-nav')>()),
  isFundCodePriceable: async () => priceable.result,
}))

vi.mock('@/lib/hose-price', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/hose-price')>()),
  isEtfSymbolPriceable: async () => priceable.etf,
}))

const { parseFundPayload, unpriceableFundCodeError } = await import('../fundPayload')

// POST /api/funds and PUT /api/funds/[id] carried identical copies of this
// validation, so a rule could be tightened on one and missed on the other
// (#572). The create/update difference is real and stays explicit: create always
// writes DCA fields, update only writes them when the caller sends is_dca.

const valid = {
  name: '  VFMVF1 Equity  ',
  code: ' vfmvf1 ',
  fund_type: 'equity',
  nav: 36120,
}

const parse = (body: Record<string, unknown>, mode: 'create' | 'update' = 'create') =>
  parseFundPayload(body, mode)

async function rejection(body: Record<string, unknown>, mode: 'create' | 'update' = 'create') {
  const result = parse(body, mode)
  if (result.ok) throw new Error('expected the payload to be rejected')
  return { status: result.response.status, ...(await result.response.json()) }
}

describe('parseFundPayload — common fields', () => {
  it('normalizes name and code', () => {
    const result = parse(valid)

    expect(result.ok && result.fund).toMatchObject({
      name: 'VFMVF1 Equity',   // trimmed
      code: 'VFMVF1',          // trimmed and upper-cased
      fund_type: 'equity',
      nav: 36120,
    })
  })

  it('requires a name', async () => {
    expect(await rejection({ ...valid, name: '   ' })).toEqual({ status: 400, error: 'Name is required' })
    expect(await rejection({ ...valid, name: undefined })).toEqual({ status: 400, error: 'Name is required' })
    expect(await rejection({ ...valid, name: 42 })).toEqual({ status: 400, error: 'Name is required' })
  })

  it('caps the name at 255 characters, after trimming', async () => {
    expect(parse({ ...valid, name: `  ${'a'.repeat(255)}  ` }).ok).toBe(true)
    expect((await rejection({ ...valid, name: 'a'.repeat(256) })).status).toBe(400)
  })

  it('requires a code and caps it at 50', async () => {
    expect(await rejection({ ...valid, code: '' })).toEqual({ status: 400, error: 'Code is required' })
    expect((await rejection({ ...valid, code: 'a'.repeat(51) })).status).toBe(400)
  })

  it('requires a known fund type', async () => {
    for (const fund_type of ['balanced', 'equity', 'debt', 'gold', 'etf']) {
      expect(parse({ ...valid, fund_type }).ok, fund_type).toBe(true)
    }
    expect(await rejection({ ...valid, fund_type: 'crypto' })).toEqual({ status: 400, error: 'Fund type is required' })
    expect((await rejection({ ...valid, fund_type: undefined })).status).toBe(400)
  })

  // Number('Infinity') is Infinity and would slip past a bare `< 0.01` check,
  // then reach the DB numeric column.
  it('requires a finite NAV of at least 0.01', async () => {
    expect((await rejection({ ...valid, nav: 'Infinity' })).status).toBe(400)
    expect((await rejection({ ...valid, nav: 0 })).status).toBe(400)
    expect((await rejection({ ...valid, nav: -1 })).status).toBe(400)
    expect((await rejection({ ...valid, nav: 'abc' })).status).toBe(400)
    expect(parse({ ...valid, nav: '0.01' }).ok).toBe(true)  // numeric strings still coerce
  })

  // Asking someone to type a price the app is about to fetch anyway is asking
  // them to go and look it up. When automatic pricing is on, the price is the
  // source's to supply — the caller may leave it out and the route resolves it.
  it('lets a priced-automatically fund be created without a price', () => {
    const result = parse({ ...valid, nav: undefined, nav_auto_sync: true })
    expect(result.ok).toBe(true)
    expect(result.ok && result.fund.nav).toBeNull()
  })

  it('treats an empty string the same as absent', () => {
    // The form sends '' for an untouched field, not undefined.
    const result = parse({ ...valid, nav: '', nav_auto_sync: true })
    expect(result.ok && result.fund.nav).toBeNull()
  })

  it('still demands a price when nothing is going to fetch one', async () => {
    expect((await rejection({ ...valid, nav: undefined, nav_auto_sync: false })).status).toBe(400)
    expect((await rejection({ ...valid, nav: undefined })).status).toBe(400)
  })

  it('still rejects a price that was typed and is wrong', async () => {
    // Omission is the only thing that became legal. A value the caller did send
    // is checked exactly as before, whether or not sync is on.
    expect((await rejection({ ...valid, nav: 0, nav_auto_sync: true })).status).toBe(400)
    expect((await rejection({ ...valid, nav: 'Infinity', nav_auto_sync: true })).status).toBe(400)
  })

  it('leaves a stored price alone when an update omits it', () => {
    // Partial-update semantics, the same rule nav_auto_sync already follows: a
    // field the caller did not send is not a field the caller cleared.
    const result = parseFundPayload({ ...valid, nav: undefined }, 'update')
    expect(result.ok).toBe(true)
    expect(result.ok && 'nav' in result.fund).toBe(false)
  })

  it('rejects a dca_goal_id that is not a UUID', async () => {
    expect(await rejection({ ...valid, is_dca: true, dca_goal_id: 'not-a-uuid' }))
      .toEqual({ status: 400, error: 'Invalid goal' })
  })

  it('rejects a non-boolean nav_auto_sync', async () => {
    expect((await rejection({ ...valid, nav_auto_sync: 'yes' })).status).toBe(400)
  })
})

const GOAL = '123e4567-e89b-12d3-a456-426614174000'

describe('parseFundPayload — create mode', () => {
  it('always returns DCA fields, defaulting to off', () => {
    const result = parse(valid, 'create')

    expect(result.ok && result.dca).toEqual({
      is_dca: false,
      dca_monthly_amount_vnd: null,
      dca_goal_id: null,
    })
  })

  it('keeps the amount and goal when DCA is on', () => {
    const result = parse({ ...valid, is_dca: true, dca_monthly_amount_vnd: 2_000_000, dca_goal_id: GOAL }, 'create')

    expect(result.ok && result.dca).toEqual({
      is_dca: true,
      dca_monthly_amount_vnd: 2_000_000,
      dca_goal_id: GOAL,
    })
  })

  it('drops the amount and goal when DCA is off', () => {
    const result = parse({ ...valid, is_dca: false, dca_monthly_amount_vnd: 2_000_000, dca_goal_id: GOAL }, 'create')

    expect(result.ok && result.dca).toEqual({ is_dca: false, dca_monthly_amount_vnd: null, dca_goal_id: null })
  })

  // Checked by *presence*, not truthiness: a sent 0 is a mistake worth a 400,
  // not something to store as null. The column is BIGINT, so a fraction would
  // be a DB type error (500) rather than a validation failure.
  it('rejects a zero or fractional DCA amount', async () => {
    expect((await rejection({ ...valid, is_dca: true, dca_monthly_amount_vnd: 0 })).status).toBe(400)
    expect((await rejection({ ...valid, is_dca: true, dca_monthly_amount_vnd: 1.5 })).status).toBe(400)
    expect((await rejection({ ...valid, is_dca: true, dca_monthly_amount_vnd: -100 })).status).toBe(400)
  })

  it('leaves the amount null when DCA is on but no amount is sent yet', () => {
    const result = parse({ ...valid, is_dca: true }, 'create')

    expect(result.ok && result.dca?.dca_monthly_amount_vnd).toBeNull()
  })
})

describe('parseFundPayload — update mode', () => {
  // The Add/Edit form sends only name/code/type/nav, so a name edit must
  // preserve the existing DCA config rather than silently wiping it.
  it('returns no DCA fields at all when is_dca is absent', () => {
    const result = parse(valid, 'update')

    expect(result.ok && result.dca).toBeNull()
  })

  it('returns DCA fields when is_dca is sent', () => {
    const result = parse({ ...valid, is_dca: true, dca_monthly_amount_vnd: 500_000, dca_goal_id: GOAL }, 'update')

    expect(result.ok && result.dca).toEqual({
      is_dca: true,
      dca_monthly_amount_vnd: 500_000,
      dca_goal_id: GOAL,
    })
  })

  it('rejects a non-boolean is_dca', async () => {
    for (const is_dca of [null, 'false', 0, 1, 'true']) {
      expect((await rejection({ ...valid, is_dca }, 'update')).status, String(is_dca)).toBe(400)
    }
  })

  // Asymmetric with create, which treats any non-`true` value as off rather
  // than rejecting it. Preserved as-is: changing it is a behaviour change, not
  // a refactor.
  it('create does not reject a non-boolean is_dca, matching existing behaviour', () => {
    const result = parse({ ...valid, is_dca: 'yes' }, 'create')

    expect(result.ok && result.dca?.is_dca).toBe(false)
  })
})

describe('parseFundPayload — nav_auto_sync', () => {
  it('create defaults automatic pricing to off', () => {
    const result = parse(valid, 'create')

    expect(result.ok && result.fund.nav_auto_sync).toBe(false)
  })

  it('create stores the flag when it is sent', () => {
    const result = parse({ ...valid, nav_auto_sync: true }, 'create')

    expect(result.ok && result.fund.nav_auto_sync).toBe(true)
  })

  // The important one. A PUT that only edits the name must not carry an implicit
  // "and switch automatic pricing off" — that is the #590 shape, a write wiping
  // configuration the user never touched. Omission leaves the column alone, so
  // the key must be absent rather than false.
  it('update leaves the column untouched when the flag is not sent', () => {
    const result = parse(valid, 'update')

    expect(result.ok && 'nav_auto_sync' in result.fund).toBe(false)
  })

  it('update writes the flag when it is sent, including turning it off', () => {
    expect(parse({ ...valid, nav_auto_sync: true }, 'update')).toMatchObject({
      fund: { nav_auto_sync: true },
    })
    expect(parse({ ...valid, nav_auto_sync: false }, 'update')).toMatchObject({
      fund: { nav_auto_sync: false },
    })
  })
})

// Turning automatic pricing on for a code the feed cannot match produces a fund
// that shows a sync toggle and then never updates — a failure discovered days
// later at the next refresh, with nothing pointing at the cause. The check runs
// at write time so the user is told while still looking at the form.
describe('unpriceableFundCodeError', () => {
  const fields = { name: 'A', code: 'DCDS', fund_type: 'equity' as const, nav: 1 }

  beforeEach(() => { priceable.result = true; priceable.etf = true })

  // An ETF is not listed where an open-ended fund is listed — Fmarket's feed
  // carries no ETF at all — so checking an ETF ticker against it would reject
  // every correct ticker a user could type.
  it('checks an ETF against the exchange, not against the fund feed', async () => {
    priceable.result = false
    priceable.etf = true
    expect(await unpriceableFundCodeError({
      ...fields, code: 'FUEVFVND', fund_type: 'etf', nav_auto_sync: true,
    })).toBeNull()
  })

  it('rejects an ETF ticker the exchange does not list, naming it', async () => {
    priceable.result = true
    priceable.etf = false
    const res = await unpriceableFundCodeError({
      ...fields, code: 'NOTATICKER', fund_type: 'etf', nav_auto_sync: true,
    })

    expect(res?.status).toBe(400)
    expect(await res!.json()).toEqual({ error: expect.stringMatching(/NOTATICKER/), code: 'etf_code_unpriceable' })
  })

  it('fails open for an ETF when the exchange cannot be reached', async () => {
    // Same contract as the fund feed: an unverifiable ticker is no reason to
    // block someone saving their own fund.
    priceable.etf = null
    expect(await unpriceableFundCodeError({
      ...fields, code: 'FUEVFVND', fund_type: 'etf', nav_auto_sync: true,
    })).toBeNull()
  })

  it('allows a code the feed can price', async () => {
    expect(await unpriceableFundCodeError({ ...fields, nav_auto_sync: true })).toBeNull()
  })

  it('rejects a code the feed cannot price, naming it', async () => {
    priceable.result = false
    const res = await unpriceableFundCodeError({ ...fields, code: 'MYSTERY', nav_auto_sync: true })

    expect(res?.status).toBe(400)
    expect(await res!.json()).toEqual({ error: expect.stringMatching(/MYSTERY/), code: 'fund_code_unpriceable' })
  })

  // The code only has to be priceable if it is going to be priced. Someone
  // tracking a fund by hand can call it whatever they like.
  it('does not check the code when automatic pricing is off or unchanged', async () => {
    priceable.result = false
    expect(await unpriceableFundCodeError({ ...fields, nav_auto_sync: false })).toBeNull()
    expect(await unpriceableFundCodeError({ ...fields })).toBeNull()
  })

  // Fails OPEN, unlike the refresh routes. A feed outage is not evidence about
  // the code and must not block someone editing their own fund.
  it('allows the save when the feed cannot be reached', async () => {
    priceable.result = null
    expect(await unpriceableFundCodeError({ ...fields, nav_auto_sync: true })).toBeNull()
  })

  // The regression Codex caught on #644. Every DCA amount / goal / disable write
  // PUTs the fund's current nav_auto_sync back, so gating on the flag's *value*
  // rather than on a transition made those writes 400 for any synced fund whose
  // code the feed doesn't list — including opt-ins migrated from nav_source_url,
  // which were never checked against anything.
  it('skips the check when sync was already on and the code has not moved', async () => {
    priceable.result = false
    const previous = { code: 'MYSTERY', nav_auto_sync: true }

    expect(await unpriceableFundCodeError({ ...fields, code: 'MYSTERY', nav_auto_sync: true }, previous))
      .toBeNull()
  })

  it('ignores how the unchanged code was spelled', async () => {
    priceable.result = false
    const previous = { code: 'VCBF-BCF', nav_auto_sync: true }

    expect(await unpriceableFundCodeError({ ...fields, code: 'vcbfbcf', nav_auto_sync: true }, previous))
      .toBeNull()
  })

  it('still checks when sync is being switched on', async () => {
    priceable.result = false
    const previous = { code: 'MYSTERY', nav_auto_sync: false }

    expect((await unpriceableFundCodeError({ ...fields, code: 'MYSTERY', nav_auto_sync: true }, previous))?.status)
      .toBe(400)
  })

  it('still checks when the code changes on an already-synced fund', async () => {
    priceable.result = false
    const previous = { code: 'DCDS', nav_auto_sync: true }

    expect((await unpriceableFundCodeError({ ...fields, code: 'MYSTERY', nav_auto_sync: true }, previous))?.status)
      .toBe(400)
  })

  it('checks a create, which has no previous state', async () => {
    priceable.result = false

    expect((await unpriceableFundCodeError({ ...fields, code: 'MYSTERY', nav_auto_sync: true }, null))?.status)
      .toBe(400)
  })

  // Omitting the flag on an update means "keep the stored setting", so it is not
  // the same as sending false. Treating the two alike let a rename through on an
  // already-synced fund: the new code was written, the fund stayed opted in, and
  // every later refresh failed with nothing at the write to explain why.
  it('checks a renamed code when the flag is omitted but stored on', async () => {
    priceable.result = false
    const previous = { code: 'DCDS', nav_auto_sync: true }

    expect((await unpriceableFundCodeError({ ...fields, code: 'MYSTERY' }, previous))?.status)
      .toBe(400)
  })

  it('still skips an omitted flag when the code has not moved', async () => {
    priceable.result = false
    const previous = { code: 'MYSTERY', nav_auto_sync: true }

    expect(await unpriceableFundCodeError({ ...fields, code: 'MYSTERY' }, previous)).toBeNull()
  })

  it('still skips an omitted flag on a fund that is not synced', async () => {
    priceable.result = false
    const previous = { code: 'DCDS', nav_auto_sync: false }

    expect(await unpriceableFundCodeError({ ...fields, code: 'MYSTERY' }, previous)).toBeNull()
  })
})
