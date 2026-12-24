import { expect, test, type Page } from '@playwright/test'
import plan from '../data/probe-plan.json' with { type: 'json' }

const h1 = (page: Page) => page.locator('h1')
const share = async (page: Page) => { await page.goto('/check?sample=crewboard&view=result'); await page.getByRole('button', { name: 'Share this result' }).click(); await expect(page.getByRole('dialog')).toContainText('It does not save your SQL or code.') }
const save = (page: Page) => page.getByRole('button', { name: 'Save and get a link' }).click()
test.describe('sharing a result', () => {
  test('saves once, and the link opens for someone else', async ({ page, browser }) => {
    const sent: string[] = []; page.on('request', (r) => { if (r.url().endsWith('/api/receipt')) sent.push(r.postData() ?? '') })
    await share(page); await save(page); const link = page.getByRole('dialog').getByLabel('Link', { exact: true }); await expect(link).toHaveValue(/\/r\/[\w-]{12}$/); expect(sent).toHaveLength(1); expect(sent[0]).not.toMatch(/create policy|create table/i)
    const url = await link.inputValue(), other = await browser.newPage(); const res = await other.goto(url); expect(res!.status()).toBe(200)
    // The result is in the page itself, before any script runs.
    expect(await res!.text()).toContain('Your locks still match. One is tighter.')
    await expect(h1(other)).toHaveText('Your locks still match. One is tighter.'); await expect(other.locator('.band')).toContainText('Crewboard, checked on 23 December 2026.'); await expect(other.locator('main')).toContainText('This is what the visitor’s browser reported'); await expect(other.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/)
    await other.getByRole('link', { name: 'Run this check yourself' }).click(); await expect(other).toHaveURL('/check?sample=crewboard'); await other.close()
  })
  test('too many today: the zip still works', async ({ page }) => { let n = 0; await page.route('**/api/receipt', (r) => { n++; return r.fulfill({ status: 429, json: { code: 'full', message: 'Too many results were saved today. Your check still counts; try sharing it tomorrow.' } }) }); await share(page); await save(page); await expect(page.getByRole('dialog')).toContainText('Too many results were saved today.'); expect(n).toBe(1); await page.getByRole('button', { name: 'Back to the result' }).click(); await expect(page.getByRole('button', { name: 'Download the zip' }).first()).toBeEnabled() })
  test('fails twice: says so, and can be tried again', async ({ page }) => { let n = 0; await page.route('**/api/receipt', (r) => { n++; return r.fulfill({ status: 502, json: {} }) }); await share(page); await save(page); await expect(page.getByRole('dialog')).toContainText('That result could not be saved.'); expect(n).toBe(2); await page.unroute('**/api/receipt'); await page.getByRole('button', { name: 'Try again' }).click(); await expect(page.getByLabel('Link', { exact: true })).toHaveValue(/\/r\//) })
  test('a lost connection is never saved twice', async ({ page }) => { let n = 0; await page.route('**/api/receipt', (r) => { n++; return r.abort() }); await share(page); await save(page); await expect(page.getByRole('dialog')).toContainText('The connection was lost.'); await page.waitForTimeout(2000); expect(n).toBe(1) })
  test('the clipboard is refused: the text is selected instead', async ({ page }) => {
    await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('no')) } }) }); await share(page); await save(page); const link = page.getByLabel('Link', { exact: true }); await expect(link).toHaveValue(/\/r\//); await page.getByRole('button', { name: 'Copy', exact: true }).click()
    await expect(page.getByRole('dialog')).toContainText('Your browser refused to copy.'); expect(await link.evaluate((e: HTMLInputElement) => e.selectionEnd! - e.selectionStart!)).toBeGreaterThan(20)
  })
  test('a link that leads nowhere', async ({ page }) => { for (const id of ['abcdefabcdef', 'x']) { const res = await page.goto(`/r/${id}`); expect(res!.status()).toBe(404); await expect(h1(page)).toHaveText('There is no result with that link.') } })
  test('the store is down', async ({ page }) => { await page.goto('/r/brokenbroken'); await expect(h1(page)).toHaveText('We could not open this result.'); await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible() })
})

const AT = '2026-12-23T18:42:00Z'
/** A finished run. AWS refuses `off` people it should let in, and lets in `open` people it should refuse. */
const result = (off = 0, open = 0) => { const cells = Object.fromEntries(Object.entries(plan.expected).map(([k, v]) => { const flip = v === 'allow' ? off-- > 0 : open-- > 0; return [k, { result: flip ? (v === 'allow' ? 'deny' : 'allow') : v, expected: v, status: 200 }] })); return { cells, matched: Object.values(cells).filter((c) => c.result === c.expected).length, total: 60, ms: 17_200 } }
const last = (off = 0, open = 0) => ({ finished_at: AT, result: result(off, open) }), soon = () => new Date(Date.now() + 6 * 60_000 - 5000).toISOString()
const probe = (page: Page, ...states: object[]) => page.route('**/api/probe', (r) => r.fulfill({ json: states.length > 1 ? states.shift() : states[0] }))
test.describe('the live check', () => {
  test('the last run', async ({ page }) => { await probe(page, { state: 'done', last: last(), next_at: null }); await page.goto('/aws'); await expect(h1(page)).toHaveText('60 of 60 matched on AWS.'); await expect(page.locator('.band')).toContainText('17 seconds'); await expect(page.getByRole('button', { name: 'Attack it again now' })).toBeEnabled(); await expect(page.locator('.legend')).toContainText('Does not match') })
  test('starts one, follows it, and shows the answer', async ({ page }) => {
    const said: string[] = []; let n = 0
    await page.route('**/api/probe', (r) => { said.push(r.request().method()); n++; return r.request().method() === 'POST' ? r.fulfill({ json: { state: 'running', last: null, next_at: soon() } }) : r.fulfill({ json: n < 5 ? { state: n < 3 ? 'never' : 'running', last: null, next_at: null } : { state: 'done', last: last(), next_at: soon() } }) })
    await page.goto('/aws'); await expect(h1(page)).toHaveText('No check has finished yet.'); await page.getByRole('button', { name: 'Attack it now' }).click(); await expect(h1(page)).toHaveText('Attacking the deployed app.'); await expect(h1(page)).toHaveText('60 of 60 matched on AWS.'); expect(said.filter((m) => m === 'POST')).toHaveLength(1); await expect(page.getByRole('button', { name: /Next check in 6 minutes/ })).toBeDisabled()
  })
  test('someone else just ran it', async ({ page }) => { await probe(page, { state: 'done', last: last(), next_at: null }, { state: 'done', last: last(), next_at: soon() }); await page.goto('/aws'); await page.getByRole('button', { name: 'Attack it again now' }).click(); await expect(page.locator('.band')).toContainText('A new check can start every 10 minutes, for everyone together.') })
  test('it did not finish, with and without an earlier one', async ({ page }) => { await probe(page, { state: 'failed', last: last(), next_at: soon() }); await page.goto('/aws'); await expect(h1(page)).toHaveText('The live check did not finish.'); await expect(page.locator('.band')).toContainText('60 of 60 matched'); await page.unrouteAll(); await probe(page, { state: 'failed', last: null, next_at: soon() }); await page.reload(); await expect(page.locator('.band')).toContainText('No earlier check finished either') })
  test('one does not match', async ({ page }) => { await probe(page, { state: 'done', last: last(1), next_at: null }); await page.goto('/aws'); await expect(h1(page)).toHaveText('59 of 60 matched on AWS.'); await expect(page.locator('.band')).toContainText('AWS refused it. Trust AWS over our simulation.'); await expect(page.locator('.band.stopped')).toHaveCount(0) })
  test('AWS lets in someone it should refuse: red, and said first', async ({ page }) => {
    await probe(page, { state: 'done', last: last(2, 1), next_at: null }); await page.goto('/aws'); await expect(h1(page)).toHaveText('AWS let someone in who should have been kept out.'); await expect(page.locator('.band.stopped')).toContainText('57 of 60 matched.')
    await expect(page.locator('.legend')).toContainText('AWS let someone in'); await expect(page.locator('.legend')).toContainText('Does not match'); const cell = page.getByRole('button', { name: /Expected: stays shut\. AWS: opens\. AWS let someone in\./ }); await expect(cell).toBeVisible(); await cell.click(); await expect(page.getByRole('dialog')).toContainText('the browser check expected a refusal')
    // An unfinished newer run must not hide it.
    await page.unrouteAll(); await probe(page, { state: 'failed', last: last(0, 1), next_at: null }); await page.reload(); await expect(h1(page)).toHaveText('The live check did not finish.'); await expect(page.locator('.band')).toContainText('AWS let someone in who should have been kept out')
  })
  test('no answer: asks again by itself, then says so', async ({ page }) => { let n = 0; await page.route('**/api/probe', (r) => { n++; return r.abort() }); await page.goto('/aws'); await expect(h1(page)).toHaveText('We could not reach the live check.', { timeout: 20_000 }); expect(n).toBe(4) })
  test('not set up on this copy', async ({ page }) => { await page.goto('/aws'); await expect(h1(page)).toHaveText('The live check is not set up here.'); await expect(page.getByRole('link', { name: 'Check Crewboard' })).toBeVisible() })
})

test('each public page has its own words and address, and a missing one has neither', async ({ page }) => {
  const seen = new Set<string>(), read = (name: string) => page.locator(`meta[property="${name}"], meta[name="${name}"]`).first().getAttribute('content'), paths = ['/', '/check', '/change', '/agents', '/aws', '/how-we-know']
  for (const path of paths) {
    await page.goto(path); expect(new URL((await page.locator('link[rel=canonical]').getAttribute('href'))!).pathname, path).toBe(path); expect(new URL((await read('og:url'))!).pathname, path).toBe(path); expect(await read('twitter:title'), path).toBe(await read('og:title')); expect(await read('og:image'), path).toContain('opengraph-image'); expect(await read('twitter:image'), path).toContain('opengraph-image'); seen.add((await read('og:title'))!)
  }
  expect(seen.size).toBe(paths.length)
  const map = await (await page.request.get('/sitemap.xml')).text(); expect(map.match(/<loc>/g)).toHaveLength(paths.length); expect(map).not.toContain('/r/'); expect(await (await page.request.get('/robots.txt')).text()).toContain('Sitemap:'); expect((await page.request.get('/favicon.ico')).headers()['content-type']).toMatch(/icon/)
  for (const path of ['/nothing-here', '/r/nothing-here']) { await page.goto(path); await expect(page.locator('link[rel=canonical]')).toHaveCount(0); await expect(page.locator('.top nav a')).toHaveText('Check your app') }
})
