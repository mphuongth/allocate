import { test, expect } from '@playwright/test'
import * as api from './helpers/api'

// Recent activity card on the dashboard + the "View all" transaction ledger.
// Replaces the legacy Settings → Transactions tab. The card is the headline
// surface; "View all" opens the full ledger (filters + add/import/edit/delete).

test.beforeEach(async ({ page }) => {
  const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000'
  const hostname = new URL(baseURL).hostname
  await page.context().addCookies([{ name: 'locale', value: 'en', domain: hostname, path: '/' }])
})

// ─── Desktop (default 1280×800 viewport from config) ─────────────────────────

test.describe('Recent activity — desktop', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard')
    await page.waitForLoadState('networkidle')
  })

  test('recent activity card is visible with heading and View all', async ({ page }) => {
    const card = page.getByTestId('recent-activity')
    await expect(card).toBeVisible({ timeout: 10_000 })
    await expect(card.getByText(/recent activity|hoạt động gần đây/i).first()).toBeVisible()
    await expect(page.getByTestId('recent-activity-view-all')).toBeVisible()
  })

  test('View all opens the transaction ledger with Add and Import', async ({ page }) => {
    await page.getByTestId('recent-activity-view-all').click()
    const ledger = page.getByTestId('tx-ledger')
    await expect(ledger).toBeVisible({ timeout: 5_000 })
    await expect(page.getByTestId('tx-ledger-add')).toBeVisible()
    await expect(page.getByTestId('tx-ledger-import')).toBeVisible()
  })
})

// ─── Mobile ──────────────────────────────────────────────────────────────────

test.describe('Recent activity — mobile', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard')
    await page.waitForLoadState('networkidle')
  })

  test('recent activity card is visible with View all', async ({ page }) => {
    await expect(page.getByTestId('recent-activity')).toBeVisible({ timeout: 10_000 })
    await expect(page.getByTestId('recent-activity-view-all')).toBeVisible()
  })

  test('View all opens the transaction ledger', async ({ page }) => {
    await page.getByTestId('recent-activity-view-all').click()
    await expect(page.getByTestId('tx-ledger')).toBeVisible({ timeout: 5_000 })
  })

  // Issue #362: on iOS an empty <input type="date"> renders fully blank (no
  // "mm/dd/yyyy" placeholder like Chrome), so the date filters looked like two
  // empty boxes "off UI". They must carry visible From/To labels like desktop.
  test('mobile date filters show visible From/To labels', async ({ page }) => {
    // Several rows, with names long enough to be worth eliding. The overflow this test
    // guards is driven by the ROWS' min-content, so a single short-named transaction does
    // not reproduce it — the assertion below used to pass or fail purely on how much data
    // earlier specs happened to leave behind on the shared user. Seeding the condition
    // makes it deterministic.
    const txs = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        api.createTransaction({
          asset_type: 'bank',
          amount_vnd: 5_000_000 + i,
          investment_date: new Date().toISOString().slice(0, 10),
          interest_rate: 5,
          notes: `E2E 362 filter — long transaction label ${i}`,
        }),
      ),
    )
    try {
      await page.goto('/dashboard')
      await page.waitForLoadState('networkidle')
      await page.getByTestId('recent-activity-view-all').click()

      const ledger = page.getByTestId('tx-ledger')
      await expect(ledger).toBeVisible({ timeout: 5_000 })
      await ledger.getByTestId('tx-ledger-filters').click()
      // The filter row (gated on having transactions) renders both date inputs…
      const dateInputs = ledger.locator('input[type="date"]')
      await expect(dateInputs).toHaveCount(2)
      // …each labeled, so a blank iOS date field is still identifiable.
      await expect(ledger.getByText('From', { exact: true })).toBeVisible()
      await expect(ledger.getByText('To', { exact: true })).toBeVisible()
      // …and an overlaid placeholder fills the otherwise-blank iOS empty state.
      // Both fields start empty → two placeholders; pick one and it disappears.
      await expect(ledger.locator('[data-date-text="dd/mm/yyyy"]')).toHaveCount(2)
      await dateInputs.first().fill('2026-06-19')
      await expect(ledger.locator('[data-date-text="dd/mm/yyyy"]')).toHaveCount(1)
      // …and nothing in the sheet overflows to the right.
      //
      // Widened past the two date fields on purpose. The regression this caught clipped
      // the Add button and the goal select too: the sheet's grids had no explicit column,
      // so the implicit `auto` track was floored at the ledger rows' min-content (~445px
      // against a 358px sheet) and every sibling inherited that width. Measuring only the
      // date fields understated it, and would miss the same class of break next time.
      const ledgerBox = await ledger.boundingBox()
      const rightEdge = ledgerBox!.x + ledgerBox!.width + 1
      const mustFit = [
        ledger.getByTestId('tx-ledger-add'),
        ledger.getByTestId('tx-ledger-import'),
        ledger.locator('select').nth(0),
        ledger.locator('select').nth(1),
        dateInputs.nth(0),
        dateInputs.nth(1),
      ]
      for (const el of mustFit) {
        const box = await el.boundingBox()
        expect(box!.x + box!.width).toBeLessThanOrEqual(rightEdge)
      }
    } finally {
      for (const tx of txs) await api.deleteTransactionCascade(tx.transaction_id)
    }
  })
})

// ─── Data-backed: the card renders what the API returns ──────────────────────
//
// This test used to assert the SIGN of a specific row: seed an investment dated
// today, then find "+7.7M" in the card. The card shows the five most recent rows,
// and ~200 specs run ahead of this file in the full lane, each seeding its own
// same-day data — so once that pile passed five, the row was real and off the bottom
// of the card. Two consecutive full runs failed here, 238 passed / 1 failed, while
// the file passed alone (#660). Matching by amount instead of `.first()` had already
// been tried once; it fixed WHICH row was asserted, not WHETHER it was on screen.
//
// The sign moved down a layer, to
// app/assets/components/__tests__/RecentActivityCard.test.tsx, where the card is
// given exactly the rows it renders and nothing can push the assertion off screen.
//
// What CANNOT move down is this: that the card, mounted in a browser against the
// real API, renders rows at all. A failed fetch is swallowed into the empty state
// (`r.ok ? r.json() : { transactions: [] }`, plus a `.catch`), so a broken endpoint
// URL, a broken auth path or a changed response shape produces a silently empty
// card — and every other test in this file passes on the section header and the
// "View all" button, which render either way. The component test cannot see it
// either: it supplies the response itself.
//
// So the assertion that stays is the one that does not depend on position: seed a
// row, and require the card to be showing rows. Whichever five it picks, there is
// data behind them and the fetch worked.
test.describe('Recent activity — rendered rows', () => {
  const NOTE = 'E2E recent activity bank'
  let txId: string

  test.beforeAll(async () => {
    const tx = await api.createTransaction({
      asset_type: 'bank',
      amount_vnd: 7_654_321,
      investment_date: new Date().toISOString().slice(0, 10),
      interest_rate: 5.2,
      notes: NOTE,
    })
    txId = tx.transaction_id
  })

  test.afterAll(async () => {
    if (txId) await api.deleteTransactionCascade(txId)
  })

  test('the card lists transactions fetched from the API', async ({ page }) => {
    await page.goto('/dashboard')
    await page.waitForLoadState('networkidle')

    const card = page.getByTestId('recent-activity')
    await expect(card).toBeVisible({ timeout: 10_000 })

    // At least one row, never the empty state: the ledger has data (this file just
    // seeded some) so an empty card means the fetch did not arrive. Not "my row",
    // which is what made this flaky — only that the card is showing the API's.
    await expect(card.getByTestId('recent-activity-row').first()).toBeVisible({ timeout: 5_000 })
  })
})

// ─── Ledger CRUD: delete from "View all" ─────────────────────────────────────
// Replaces the legacy Settings-tab delete test now that the tab is removed.
// Default viewport is desktop, so the ledger opens as the desktop table modal.

test.describe('Recent activity — delete from ledger', () => {
  const NOTE = 'E2E Ledger Delete'

  test.beforeEach(async () => { await api.deleteAllTransactionsByNotes(NOTE) })
  test.afterEach(async () => { await api.deleteAllTransactionsByNotes(NOTE) })

  test('a transaction can be deleted from the View all ledger', async ({ page }) => {
    await api.createTransaction({
      asset_type: 'bank',
      amount_vnd: 3_210_000,
      investment_date: new Date().toISOString().slice(0, 10),
      notes: NOTE,
    })

    await page.goto('/dashboard')
    await page.waitForLoadState('networkidle')

    await page.getByTestId('recent-activity-view-all').click()
    await expect(page.getByTestId('tx-ledger')).toBeVisible({ timeout: 5_000 })

    const row = page.getByTestId('tx-ledger-row').filter({ hasText: NOTE })
    await expect(row).toBeVisible({ timeout: 10_000 })

    await row.getByTestId('tx-ledger-delete').click()
    await page.getByTestId('tx-ledger-delete-confirm').click()

    await expect(page.getByTestId('tx-ledger-row').filter({ hasText: NOTE })).toHaveCount(0, { timeout: 10_000 })
  })
})

// ─── iPad: date fields stay inside the transaction modals ────────────────────
// iOS/iPadOS Safari draws a native date control at its own intrinsic width and
// ignores width/max-width until -webkit-appearance is reset (#447). That reset
// was scoped to `max-width: 768px`, so an iPad (820–1366px) kept the native
// control and the NGÀY field spilled out of the transaction modals. Chromium
// cannot draw Safari's control, so the witness here is the computed appearance
// on a touch device at iPad width — plus the field still fitting its modal.
test.describe('Transaction modals — iPad date fields', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })

  const NOTE = 'E2E iPad date field'
  test.beforeEach(async () => { await api.deleteAllTransactionsByNotes(NOTE) })
  test.afterEach(async () => { await api.deleteAllTransactionsByNotes(NOTE) })

  async function expectDateFieldsFit(dialog: import('@playwright/test').Locator) {
    const fields = dialog.locator('input[type="date"]')
    await expect(fields.first()).toBeVisible()
    const box = (await dialog.boundingBox())!
    for (const field of await fields.all()) {
      if (!(await field.isVisible())) continue
      expect(await field.evaluate((el) => getComputedStyle(el).webkitAppearance || getComputedStyle(el).appearance)).toBe('none')
      const f = (await field.boundingBox())!
      expect(f.x + f.width).toBeLessThanOrEqual(box.x + box.width + 1)
    }
  }

  test('ledger filters, add and edit keep the date field inside the modal', async ({ page }) => {
    await api.createTransaction({
      asset_type: 'bank',
      amount_vnd: 4_321_000,
      investment_date: '2026-11-20',
      interest_rate: 5,
      notes: NOTE,
    })
    await page.goto('/dashboard')
    await page.waitForLoadState('networkidle')
    await page.getByTestId('recent-activity-view-all').click()

    const ledger = page.getByTestId('tx-ledger')
    await expect(ledger).toBeVisible({ timeout: 5_000 })
    await expectDateFieldsFit(ledger)

    await ledger.getByTestId('tx-ledger-add').click()
    const addSheet = page.getByRole('dialog').filter({ hasText: /record a fund purchase|ghi nhận mua quỹ/i }).last()
    await expectDateFieldsFit(addSheet)
    await page.keyboard.press('Escape')

    const row = ledger.getByTestId('tx-ledger-row').filter({ hasText: NOTE }).first()
    await row.getByRole('button', { name: /edit/i }).click()
    await expectDateFieldsFit(page.getByRole('dialog').last())
  })
})
