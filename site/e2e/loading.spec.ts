import { createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { gunzipSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'
import sizes from '../generated/sizes.json' with { type: 'json' }

const BIG = /(pglite|libpg-query)[^/]*\.(bin|wasm|data)$/, TOTAL = Object.values(sizes).reduce((n, f) => n + f.packed, 0), mb = (n: number) => Number((n / 1e6).toFixed(1))
/** Counts what the server is asked for, by any page or worker. */
function counted(page: Page) { const asked: string[] = []; page.context().on('request', (r) => { if (BIG.test(r.url())) asked.push(r.url().split('/').pop()!) }); return asked }
/** Holds each big file until it is let go. */
async function held(page: Page) { let go = () => {}; const gate = new Promise<void>((r) => { go = r }); await page.context().route(BIG, async (r) => { if (!/pglite-data/.test(r.request().url())) return r.continue(); await gate; await r.continue() }); return go }
const crewboard = (page: Page) => page.locator('#own').getByRole('link', { name: 'Check Crewboard' })
const amount = async (page: Page) => parseFloat((await page.locator('.load p').innerText()).match(/^[\d.]+/)?.[0] ?? '0')

for (const reducedMotion of ['no-preference', 'reduce'] as const) test(`shows blank keys and what has really arrived (${reducedMotion})`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion }); const go = await held(page); await page.goto('/check?sample=crewboard')
  await expect(page.locator('h1')).toHaveText('Loading the check'); await expect(page.locator('.band [role=status]')).toHaveText('Loading the check'); await expect(page.locator('.band .key-pair:visible')).toHaveCount(1); await expect(page.locator('.band .key-label')).toHaveCount(0)
  // Everything but the held file is here, and the page does not claim more than that.
  const bar = page.getByRole('progressbar'); await expect(bar).toHaveAttribute('aria-valuenow', /^6\d$/); await page.waitForTimeout(700); await expect(bar).toHaveAttribute('aria-valuenow', /^6\d$/); expect(await amount(page)).toBe(mb(TOTAL - sizes['pglite-data'].packed))
  const before = (await page.locator('.band .key-pair:visible').boundingBox())!; go(); await expect(page.locator('.band .key-label').first()).toBeAttached(); const after = (await page.locator('.band .key-pair:visible').boundingBox())!
  expect([Math.round(after.width - before.width), Math.round(after.height - before.height), Math.round(after.y - before.y)]).toEqual([0, 0, 0]); await expect(page.getByRole('button', { name: 'See every detail' })).toBeVisible()
})
test('it can be stopped while it loads', async ({ page }) => { await held(page); await page.goto('/check?sample=crewboard'); await expect(page.locator('h1')).toHaveText('Loading the check'); await page.getByRole('button', { name: 'Stop', exact: true }).click(); await expect(page.locator('h1')).toHaveText('Stopped.') })
test('a file that breaks off while loading is loaded again', async ({ page }) => {
  let n = 0; await page.context().route(/pglite-data/, (r) => (++n === 1 ? r.abort() : r.continue())); await page.goto('/check?sample=crewboard'); await expect(page.getByText(/Loading it again by ourselves/)).toBeVisible(); await expect(page.getByRole('button', { name: 'See every detail' })).toBeVisible()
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
interface Line { speed?: number; /** Changes a big file on the way. */ change?: (file: Buffer, url: string) => Buffer }
/** The same site through a server of our own, which counts every byte. Tools inside the browser do not reach workers, so this works on the way. */
async function line({ speed, change }: Line = {}) {
  const sent = { all: 0, big: [] as string[] }
  const server = createServer((req, res) => void request({ port: 4311, path: req.url, method: req.method, headers: req.headers }, async (from) => {
    const big = BIG.test(req.url ?? '')
    if (big) sent.big.push(req.url!.split('/').pop()!)
    if (big && change) {
      const parts: Buffer[] = []
      for await (const part of from as AsyncIterable<Buffer>) parts.push(part)
      const body = change(Buffer.concat(parts), req.url!)
      sent.all += body.length; res.writeHead(from.statusCode ?? 502, { ...from.headers, 'content-length': body.length }); return res.end(body)
    }
    res.writeHead(from.statusCode ?? 502, from.headers)
    for await (const part of from as AsyncIterable<Buffer>) for (let i = 0; i < part.length; i += 16_384) { const bit = part.subarray(i, i + 16_384); sent.all += bit.length; res.write(bit); if (big && speed) await new Promise((r) => setTimeout(r, (bit.length / speed) * 1000)) }
    res.end()
  }).end())
  await new Promise<void>((r) => server.listen(0, r)); return { url: `http://localhost:${(server.address() as AddressInfo).port}`, sent, close: () => server.close() }
}
const done = (page: Page) => expect(page.getByRole('button', { name: 'See every detail' })).toBeVisible({ timeout: 25_000 })

for (const width of [390, 1440]) test(`on a slow connection the amount grows step by step, at ${width}`, async ({ page }) => {
  const l = await line({ speed: 300_000 }); await page.setViewportSize({ width, height: 900 }); await page.goto(`${l.url}/check?sample=crewboard`); await expect(page.locator('h1')).toHaveText('Loading the check'); const seen: number[] = []
  await expect(page.locator('.load p')).toHaveText(new RegExp(`^[\\d.]+ of ${mb(TOTAL).toFixed(1)} MB is here\\.$`))
  for (let i = 0; await page.locator('.load').count(); i++) { seen.push(await page.locator('.load p').innerText({ timeout: 500 }).then(parseFloat, () => NaN)); if (i === 8 && process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/slow-${width}.png` }); await page.waitForTimeout(150) }
  const real = seen.filter((x) => !Number.isNaN(x)); expect(real).toEqual([...real].sort((a, b) => a - b)); expect(new Set(real).size).toBeGreaterThan(9); expect(Math.max(...real)).toBeLessThanOrEqual(mb(TOTAL)); await done(page); l.close()
})
test('a first visit and a first check take less than 5.5 MB, and each file comes once', async ({ page }, info) => {
  const l = await line(); await page.goto(l.url); await page.waitForLoadState('networkidle'); const home = l.sent.all; await crewboard(page).click(); await done(page)
  info.annotations.push({ type: 'bytes', description: `${home} for the home page, ${l.sent.all} in all` }); console.log(`BYTES home ${home}, all ${l.sent.all}`)
  expect(l.sent.all).toBeLessThan(5_500_000); expect(l.sent.big.map((f) => f.split('.')[0]).sort()).toEqual(['libpg-query', 'pglite-data', 'pglite-program']); expect(l.sent.big.every((f) => f.endsWith('.bin'))).toBe(true); l.close()
})
const flip = (f: Buffer) => { const b = Buffer.from(f); b[b.length >> 1]! ^= 0xff; return b }
for (const [how, harm] of Object.entries({ damaged: flip, 'cut short': (f: Buffer) => f.subarray(0, f.length >> 1), 'an error page': () => Buffer.from('<!doctype html><p>Sorry'), empty: () => Buffer.alloc(0) })) {
  test(`a file that arrives ${how} once is loaded again`, async ({ page }) => {
    let bad = 1; const l = await line({ change: (f, url) => (url.includes('pglite-program') && bad-- > 0 ? harm(f) : f) }); await page.goto(`${l.url}/check?sample=crewboard`); await expect(page.getByText(/Loading it again by ourselves/)).toBeVisible(); await done(page)
    // The browser had kept the bad copy, so the second one had to come from the server.
    expect(l.sent.big.filter((f) => f.startsWith('pglite-program'))).toHaveLength(2); l.close()
  })
}
test('files that always arrive damaged: it could not start, and nothing is a pass', async ({ page }) => {
  const l = await line({ change: flip }); await page.goto(`${l.url}/check?sample=crewboard`); await expect(page.locator('h1')).toHaveText('The check could not start in this browser.'); await expect(page.locator('main')).not.toContainText('still match'); l.close()
})
test('a server that unpacks the files on the way: it works, and shows no total', async ({ page }) => {
  const l = await line({ change: (f) => gunzipSync(f) }); let late = () => {}; const gate = new Promise<void>((r) => { late = r })
  await page.context().route(/pglite-data/, async (r) => { await gate; await r.continue() }); await page.goto(`${l.url}/check?sample=crewboard`); await expect(page.locator('.load p')).toHaveText('10.0 MB is here.'); await expect(page.getByRole('progressbar')).toHaveCount(0); late(); await done(page); l.close()
})
test('unpacked on the way and cut short: loaded again, never trusted', async ({ page }) => {
  let bad = 1; const l = await line({ change: (f, url) => { const full = gunzipSync(f); return url.includes('pglite-data') && bad-- > 0 ? full.subarray(0, 4_000_000) : full } }); await page.goto(`${l.url}/check?sample=crewboard`); await expect(page.getByText(/Loading it again by ourselves/)).toBeVisible(); await done(page); l.close()
})
test('an older browser that cannot unpack is told at once, and gets the recorded result', async ({ page }) => {
  // The database needs this to open its own extensions, so the original files would not help.
  await page.addInitScript(() => { Reflect.deleteProperty(window, 'DecompressionStream') }); const asked = counted(page); await page.goto('/check?sample=crewboard'); await expect(page.locator('h1')).toHaveText('The check could not start in this browser.'); expect(asked).toEqual([])
  await page.getByRole('button', { name: 'See the recorded result' }).click(); await expect(page.locator('.band')).toContainText(/Recorded on/)
})
