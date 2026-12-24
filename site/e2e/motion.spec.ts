import { expect, test, type Page } from '@playwright/test'

const top = (p: Page) => p.locator('.k-l .key-top > .key-metal').first()
const watchJumps = (p: Page) => p.addInitScript(() => { const w = window as never as { sum: number }; w.sum = 0; new PerformanceObserver((l) => { for (const e of l.getEntries() as never as { value: number }[]) w.sum += e.value }).observe({ type: 'layout-shift', buffered: true }) })
const jumps = (p: Page) => p.evaluate(() => (window as never as { sum: number }).sum)

test('home: another person has another key, and pointing at a name says what it opens', async ({ page }) => {
  await watchJumps(page); await page.goto('/'); const said = page.locator('.hero .swap > .on')
  await expect(said).toContainText('These are a stranger’s keys'); const before = await top(page).getAttribute('d')
  await page.locator('.k-l .key-place').first().hover(); await expect(said).toHaveText('In the original, a stranger can read, add, change and delete invoices. On Amplify, a stranger gets nothing from invoices.'); await expect(page.locator('.k-l .apart')).toBeVisible()
  await page.mouse.move(2, 2); await expect(said).toContainText('These are a stranger’s keys'); await expect(page.locator('.apart')).toHaveCount(0)
  await page.getByRole('tab', { name: 'Owner' }).click(); await expect(said).toContainText('the owner could'); await page.waitForTimeout(900)
  const after = await top(page).getAttribute('d'); expect(after!.length).toBeGreaterThan(before!.length); expect(after).not.toContain('NaN')
  expect(await jumps(page)).toBeLessThan(0.01)
})
test('home: only the part pointed at is picked out', async ({ page }) => {
  await page.goto('/'); const keys = page.locator('.k-l .key-pair').first(), places = page.locator('.k-l .key-place'), n = await places.count(); expect(n).toBeGreaterThan(3); await expect(keys.locator('.key-bracket')).toHaveCount(n)
  await expect(keys.locator('.key-piece')).toHaveCount(0)
  for (const i of [0, 2]) {
    await places.nth(i).hover(); await expect(keys.locator('.key-piece')).toHaveCount(2); await expect(keys.locator('.key-label.hot')).toHaveCount(1); await expect(keys.locator('.key-label.dim')).toHaveCount(n - 1); await expect(keys.locator('.key-body').first()).toHaveCSS('opacity', '0.34')
    const under = (await places.nth(i).boundingBox())!; for (const piece of await keys.locator('.key-piece').all()) { const at = (await piece.boundingBox())!, mid = at.x + at.width / 2; expect(mid).toBeGreaterThan(under.x); expect(mid).toBeLessThan(under.x + under.width) }
  }
})
test('home: a tap works as pointing does', async ({ browser }) => {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true }), p = await c.newPage(); await p.goto('/')
  await p.locator('.k-s .key-place').first().tap(); await expect(p.locator('.hero .swap > .on')).toContainText('nothing from invoices'); await c.close()
})
test('home: a lock is tried when it is reached, and again on request', async ({ page }) => {
  await page.goto('/'); const locks = page.locator('.story .lock-cut'); await expect(locks.first()).toHaveClass(/away/)
  await locks.last().scrollIntoViewIfNeeded(); await expect(locks.last()).toHaveClass(/jams/); await expect(locks.last()).not.toHaveClass(/jams|away/)
  await page.getByRole('button', { name: 'Try the key again' }).first().click(); await expect(locks.first()).toHaveClass(/away/); await expect(locks.first()).toHaveClass(/turns/)
})
test('result: a name on the key opens its first change', async ({ page }) => {
  await page.goto('/check?sample=crewboard&view=result'); await page.locator('.k-l .key-place').first().click({ timeout: 40_000 })
  await expect(page.getByRole('dialog')).toContainText('Stricter'); await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0)
})
test('reduced motion: nothing on the first page moves or hides', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.goto('/'); await page.waitForTimeout(300)
  expect(await page.locator('.away').count()).toBe(0); await page.getByRole('tab', { name: 'Owner' }).click(); await page.locator('.sample .btn').first().hover(); await page.waitForTimeout(60)
  expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)).toBe(0)
  const at = await top(page).getAttribute('d'); await page.waitForTimeout(150); expect(await top(page).getAttribute('d')).toBe(at)
})
test('without scripts, every page part is there', async ({ browser }) => {
  const c = await browser.newContext({ javaScriptEnabled: false }), p = await c.newPage(); await p.goto('/'); await expect(p.locator('.away')).toHaveCount(0); await expect(p.locator('.hero .swap > .on')).toBeVisible(); await c.close()
})
