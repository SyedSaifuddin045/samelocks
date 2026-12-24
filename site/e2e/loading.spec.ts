import { createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, type Page } from '@playwright/test'

const BIG = /pglite\.[^/]*(wasm|data)$|libpg-query\.[^/]*wasm$/
/** Counts what the server is asked for, by any page or worker. */
function counted(page: Page) { const asked: string[] = []; page.context().on('request', (r) => { if (BIG.test(r.url())) asked.push(r.url().split('/').pop()!) }); return asked }
/** Holds each big file until it is let go. */
async function held(page: Page) { let go = () => {}; const gate = new Promise<void>((r) => { go = r }); await page.context().route(BIG, async (r) => { if (!/\.data$/.test(r.request().url())) return r.continue(); await gate; await r.continue() }); return go }
const crewboard = (page: Page) => page.locator('#own').getByRole('link', { name: 'Check Crewboard' })
const amount = async (page: Page) => parseFloat((await page.locator('.load p').innerText()).match(/^[\d.]+/)?.[0] ?? '0')

for (const reducedMotion of ['no-preference', 'reduce'] as const) test(`shows blank keys and what has really arrived (${reducedMotion})`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion }); const go = await held(page); await page.goto('/check?sample=crewboard')
  await expect(page.locator('h1')).toHaveText('Loading the check'); await expect(page.locator('.band [role=status]')).toHaveText('Loading the check'); await expect(page.locator('.band .key-pair:visible')).toHaveCount(1); await expect(page.locator('.band .key-label')).toHaveCount(0)
  // Everything but the held file is here, and the page does not claim more than that.
  const bar = page.getByRole('progressbar'); await expect(bar).toHaveAttribute('aria-valuenow', /^6\d$/); await page.waitForTimeout(700); await expect(bar).toHaveAttribute('aria-valuenow', /^6\d$/); expect(await amount(page)).toBe(10.0)
  const before = (await page.locator('.band .key-pair:visible').boundingBox())!; go(); await expect(page.locator('.band .key-label').first()).toBeAttached(); const after = (await page.locator('.band .key-pair:visible').boundingBox())!
  expect([Math.round(after.width - before.width), Math.round(after.height - before.height), Math.round(after.y - before.y)]).toEqual([0, 0, 0]); await expect(page.getByRole('button', { name: 'See every detail' })).toBeVisible()
})
test('it can be stopped while it loads', async ({ page }) => { await held(page); await page.goto('/check?sample=crewboard'); await expect(page.locator('h1')).toHaveText('Loading the check'); await page.getByRole('button', { name: 'Stop', exact: true }).click(); await expect(page.locator('h1')).toHaveText('Stopped.') })
test('a file that breaks off while loading is loaded again', async ({ page }) => {
  let n = 0; await page.context().route(/pglite\..*data$/, (r) => (++n === 1 ? r.abort() : r.continue())); await page.goto('/check?sample=crewboard'); await expect(page.getByText(/Loading it again by ourselves/)).toBeVisible(); await expect(page.getByRole('button', { name: 'See every detail' })).toBeVisible()
})
test('pointing at a check starts loading, and nothing is loaded twice', async ({ page }) => {
  const asked = counted(page); await page.goto('/'); await page.waitForLoadState('networkidle'); expect(asked).toEqual([])
  const go = await held(page); await crewboard(page).hover(); await expect.poll(() => asked.length).toBe(3)
  // Started while the files are still coming: the same worker goes on.
  await crewboard(page).click(); await expect(page.locator('h1')).toHaveText('Loading the check'); go(); await expect(page.getByRole('button', { name: 'See every detail' })).toBeVisible(); expect(asked).toHaveLength(3)
})
test('the keyboard and touch start it too', async ({ page, browser }) => {
  const asked = counted(page); await page.goto('/'); await crewboard(page).focus(); await expect.poll(() => asked.length).toBe(3)
  const c = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } }), p = await c.newPage(), n = counted(p); await p.goto('http://localhost:4311/'); await crewboard(p).dispatchEvent('touchstart'); await expect.poll(() => n.length).toBe(3); await c.close()
})
test('not when the browser asks to save data', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } })); const asked = counted(page); await page.goto('/'); await crewboard(page).hover(); await page.waitForTimeout(800); expect(asked).toEqual([]); await crewboard(page).click(); await expect(page.getByRole('button', { name: 'See every detail' })).toBeVisible(); expect(asked).toHaveLength(3)
})
/** The same site behind a slow line. Throttling inside the browser does not reach workers, so this does it on the way. */
async function slowLine(bytesPerSecond: number) {
  const server = createServer((req, res) => void request({ port: 4311, path: req.url, method: req.method, headers: req.headers }, async (from) => {
    res.writeHead(from.statusCode ?? 502, from.headers)
    for await (const part of from as AsyncIterable<Buffer>) for (let i = 0; i < part.length; i += 32_768) { const bit = part.subarray(i, i + 32_768); res.write(bit); if (BIG.test(req.url ?? '')) await new Promise((r) => setTimeout(r, (bit.length / bytesPerSecond) * 1000)) }
    res.end()
  }).end())
  await new Promise<void>((r) => server.listen(0, r)); return { url: `http://localhost:${(server.address() as AddressInfo).port}`, close: () => server.close() }
}
for (const width of [390, 1440]) test(`on a slow connection the amount grows step by step, at ${width}`, async ({ page }) => {
  const line = await slowLine(1_000_000); await page.setViewportSize({ width, height: 900 }); await page.goto(`${line.url}/check?sample=crewboard`); await expect(page.locator('h1')).toHaveText('Loading the check'); const seen: number[] = []
  for (let i = 0; await page.locator('.load').count(); i++) { seen.push(await page.locator('.load p').innerText({ timeout: 500 }).then(parseFloat, () => NaN)); if (i === 8 && process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/slow-${width}.png` }); await page.waitForTimeout(150) }
  const real = seen.filter((x) => !Number.isNaN(x)); expect(real).toEqual([...real].sort((a, b) => a - b)); expect(new Set(real).size).toBeGreaterThan(9); expect(Math.max(...real)).toBeLessThanOrEqual(15)
  await expect(page.getByRole('button', { name: 'See every detail' })).toBeVisible(); line.close()
})
