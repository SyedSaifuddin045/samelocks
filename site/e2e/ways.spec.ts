import { expect, test, type Page } from '@playwright/test'

const h1 = (page: Page) => page.locator('h1')
const on = (page: Page) => page.evaluate(() => { const e = document.activeElement as HTMLElement; return (e?.getAttribute('aria-label') ?? e?.textContent ?? '').trim() })
/** Presses Tab until the wanted thing has focus, as a person without a mouse would. */
async function tabTo(page: Page, want: RegExp, most = 90) { for (let i = 0; i < most; i++) { await page.keyboard.press('Tab'); if (want.test(await on(page))) return } throw new Error(`Tab never reached ${want}`) }

test('keyboard only: from the first page to the zip', async ({ page }) => {
  await page.goto('/'); await page.keyboard.press('Tab'); expect(await on(page)).toBe('Skip to the content'); await tabTo(page, /^Check Crewboard$/)
  // The focused control can be seen.
  expect(await page.evaluate(() => { const s = getComputedStyle(document.activeElement!); return parseFloat(s.outlineWidth) >= 2 && s.outlineStyle !== 'none' })).toBe(true)
  await page.keyboard.press('Enter'); await expect(page.getByRole('button', { name: 'See every detail' })).toBeVisible(); await tabTo(page, /^See every detail$/); await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/view=result/); await expect(h1(page)).toBeFocused()
  await tabTo(page, /^Stranger/); await page.keyboard.press('ArrowRight'); await expect(page.locator('.band-foot')).toContainText('another user'); await expect(page.getByRole('tab', { name: /Another user/ }).first()).toHaveAttribute('aria-selected', 'true')
  await tabTo(page, /^Stranger, read invoices/); await page.keyboard.press('Enter'); const panel = page.getByRole('dialog'); await expect(panel).toContainText('Stricter'); await tabTo(page, /^Next change$/); await page.keyboard.press('Enter'); await expect(panel).toContainText('Change 2 of 12')
  for (let i = 0; i < 12; i++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))).toBe(true) }
  await page.keyboard.press('Escape'); await expect(panel).toBeHidden(); expect(await on(page)).toMatch(/^Stranger, read invoices/)
  await tabTo(page, /^Changed/); await page.keyboard.press('Enter'); await expect(page.getByRole('button', { name: /^Changed/ })).toHaveAttribute('aria-expanded', 'true')
  await page.evaluate(() => (document.querySelector('.take') as HTMLElement).focus()); await tabTo(page, /^Download the zip$/); const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]); expect(file.suggestedFilename()).toBe('crewboard-amplify.zip')
})
test('keyboard only: Tab gets out of the SQL box', async ({ page }) => { await page.goto('/change?sample=crewboard&try=1'); await expect(page.locator('.cm-editor')).toBeVisible(); await page.getByRole('textbox', { name: 'Your migration' }).focus(); await page.keyboard.press('Tab'); expect(await on(page)).toBe('Test this change'); await page.keyboard.press('Enter'); await expect(page.getByRole('heading', { name: 'This lets someone new in.' })).toBeVisible() })
test('results are read out', async ({ page }) => { await page.goto('/check?sample=crewboard'); await expect(page.locator('.band [role=status]').first()).toContainText('Your locks still match. One is tighter. 51 permissions are the same.') })
test('reduced motion: the end state at once, and nothing moves', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.goto('/check?sample=crewboard'); await page.getByRole('button', { name: 'See every detail' }).waitFor()
  const moving = () => page.evaluate(() => document.getAnimations().filter((a) => { const f = (a.effect as KeyframeEffect).getKeyframes(); return a.playState === 'running' && Number(a.effect!.getTiming().duration) > 20 && f.some((k) => 'transform' in k || 'height' in k) }).length)
  expect(await moving()).toBe(0); await page.getByRole('button', { name: 'See every detail' }).click(); await page.locator('.cell:visible').first().click(); await expect(page.getByRole('dialog')).toBeVisible(); expect(await moving()).toBe(0)
})
for (const width of [390, 1440]) test(`nothing jumps while a check runs, at ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 })
  await page.addInitScript(() => { const w = window as never as { jumps: string[]; sum: number }; w.jumps = []; w.sum = 0; new PerformanceObserver((l) => { for (const e of l.getEntries() as never as { value: number; hadRecentInput: boolean; sources: { node?: Element }[] }[]) if (!e.hadRecentInput) { w.sum += e.value; w.jumps.push(`${e.value.toFixed(3)} ${e.sources.map((s) => s.node?.className || s.node?.nodeName).join(',')}`) } }).observe({ type: 'layout-shift', buffered: true }) })
  const read = () => page.evaluate(() => { const w = window as never as { jumps: string[]; sum: number }; return { sum: w.sum, jumps: w.jumps } })
  await page.goto('/'); await page.waitForTimeout(400); const home = await read(); expect(home.sum, home.jumps.join('\n')).toBeLessThan(0.02)
  await page.goto('/check?sample=crewboard'); await page.getByRole('button', { name: 'See every detail' }).waitFor(); await page.waitForTimeout(500); const run = await read(); expect(run.sum, run.jumps.join('\n')).toBeLessThan(0.05)
})
test('nothing heavy is loaded before a check starts, and nothing comes from elsewhere', async ({ page }) => {
  const got: { url: string; size: number }[] = []; page.on('response', async (r) => got.push({ url: r.url(), size: Number(r.headers()['content-length'] ?? 0) })); await page.goto('/'); await page.waitForLoadState('networkidle')
  expect(got.filter((r) => /\.wasm|\.data|\.bin|pglite/i.test(r.url))).toEqual([]); expect(got.filter((r) => !r.url.startsWith('http://localhost:4311'))).toEqual([])
  const res = await page.request.get('/'); expect(res.headers()['content-security-policy']).toContain("default-src 'self'"); expect(res.headers()['x-frame-options']).toBe('DENY'); expect((await page.request.get('/parts')).status()).toBe(404)
})
