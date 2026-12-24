import { readFileSync, readdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import recorded from '../data/agent.json' with { type: 'json' }
import { ask, files } from './agents'

const h1 = 'h1', CHANGE = (i: number) => [{ path: recorded.path, sql: recorded.tries[i]!.sql }]
test.describe('the page for agents', () => {
  test('each tag is copied as it is written', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']); await page.goto('/agents')
    for (const [tab, says] of [['Check every migration', 'Before you apply a database migration'], ['Check my app now', 'find out who can get into this app’s data today'], ['Add it as a skill', '/agents/skill.md']] as const) {
      await page.getByRole('tab', { name: tab }).click(); const card = page.locator('.tag-says .on'); await expect(card).toContainText(says)
      await page.getByRole('button', { name: 'Copy this', exact: true }).click(); await expect(page.locator('.tag-card').getByRole('button', { name: 'Copied' })).toBeVisible(); expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await card.textContent()); await page.waitForTimeout(1900)
    }
  })
  test('the clipboard is refused: the words are selected instead', async ({ page }) => {
    await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('no')) } }) }); await page.goto('/agents'); await page.getByRole('button', { name: 'Copy this', exact: true }).click()
    await expect(page.locator('.tag-card')).toContainText('Your browser refused to copy.'); expect(await page.evaluate(() => getSelection()!.toString())).toContain('Before you apply a database migration')
  })
  test('the plain text is what the page points to, and names nothing that does not work', async ({ page, request }) => {
    await page.goto('/agents'); await expect(page.locator('link[rel=alternate][type="text/plain"]')).toHaveAttribute('href', /\/llms\.txt$/)
    for (const [at, type] of [['/llms.txt', 'text/plain'], ['/agents/skill.md', 'text/markdown']] as const) { const r = await request.get(at), text = await r.text(); expect(r.status()).toBe(200); expect(r.headers()['content-type']).toContain(type); expect(text).toContain('not_checked'); expect(text).not.toMatch(/https:\/\/SITE|published|npx|Exit code/) }
    await expect(page.locator('main')).not.toContainText('npx'); expect(await (await request.get('/api/check')).text()).not.toContain('npx')
  })
  test('the site’s address is fixed when it is built, not when it is asked', async () => {
    // On AWS, a page reached by a link is made by a server that has no SITE_URL. This looks for code that would ask for it there.
    const files = readdirSync('.next/server', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.js') && !f.endsWith('.map')); expect(files.length).toBeGreaterThan(20)
    expect(files.filter((f) => readFileSync(`.next/server/${f}`, 'utf8').includes('process.env.SITE_URL'))).toEqual([])
  })
  test('it can be reached from the first page, the footer and a change', async ({ page }) => {
    await page.goto('/'); await page.getByRole('link', { name: 'Set up your agent' }).click(); await expect(page).toHaveURL('/agents'); await expect(page.locator(h1)).toHaveText('Let your AI agent try the locks first.')
    await page.goto('/how-we-know'); await page.locator('.foot').getByRole('link', { name: 'For AI agents' }).click(); await expect(page).toHaveURL('/agents'); await page.goto('/change'); await expect(page.getByRole('link', { name: 'Set up your agent' })).toBeVisible()
  })
})
test.describe('asking as an agent', () => {
  test('two tries, and the answers on the page are the ones the server gives', async ({ request, page }) => {
    for (const i of [0, 1]) { const r = await ask(request, { files, change: CHANGE(i), share: true }); expect(r).toMatchObject(recorded.tries[i]!.answer); expect(r.link).toMatch(/\/r\/[\w-]{12}$/); if (i) { await page.goto(r.link); await expect(page.locator(h1)).toHaveText('Everything was tested and nobody new got in.') } else { await page.goto(r.link); await expect(page.locator(h1)).toHaveText('This lets someone new in.'); await expect(page.locator('.band .k-l .key-label').first()).toHaveText('receipts'); await expect(page.locator('.band .k-l .key-looser')).toHaveCount(4) }
      await expect(page.locator('main')).toContainText('Our server ran this check'); await expect(page.locator('main')).toContainText('63 permissions are the same') }
    await page.getByRole('tab', { name: 'Owner' }).click(); await expect(page.locator('.band .k-l .key-looser')).toHaveCount(0)
  })
  test('who can get in now, as a page', async ({ request, page }) => {
    const r = await ask(request, { files, share: true }); expect(r.status).toBe('problems'); expect(r.problems[0].fix).toContain('enable row level security'); const res = await page.goto(r.link); expect(await res!.text()).toContain('Anyone can change your invoices.')
    await expect(page.locator('.door:not(.head)')).toHaveCount(6); await expect(page).toHaveTitle(/someone can get in/); await expect(page.locator('main')).not.toContainText('create policy')
  })
  test('SQL that does not run is never shown as a pass', async ({ request, page }) => {
    const r = await ask(request, { files, change: 'creat table x', share: true }); expect(r.status).toBe('failed'); await page.goto(r.link); await expect(page.locator(h1)).toHaveText('The SQL did not run, so nothing was tested.'); await expect(page.locator('main')).toContainText('This is not a pass.')
  })
  test('what the command line reports is not called ours', async ({ request, page }) => {
    const cells = { 'notes.select.stranger': ['untested'], 'notes.select.owner': ['allow'] }, things = [{ name: 'notes', kind: 'table', level: 'unknown', stranger: [], other: [], raises: [] }]
    const saved = await request.post('/api/receipt', { data: { source: { kind: 'local', name: 'my-app', commit: null }, version: 2, check: 'today', kind: 'supabase', status: 'clear', complete: true, things, cells } }); expect(saved.status()).toBe(201)
    await page.goto(`/r/${(await saved.json()).id}`); await expect(page.locator(h1)).toHaveText('This list is not complete.'); await expect(page.locator('main')).toContainText('This is what the visitor’s computer reported'); await expect(page.locator('main')).toContainText('Only someone with the project can run it again.'); await expect(page).toHaveTitle(/my-app: not a pass yet/)
  })
  test('a wrong request says how to put it right', async ({ request }) => { const r = await ask(request, { repository: 'x' }); expect(r).toMatchObject({ status: 'not_checked', code: 'bad_request', how: { fields: expect.anything() } }) })
})
test('the day’s share of reading repos is used up', async ({ page }) => {
  await page.route('**/api/repo**', (r) => r.fulfill({ status: 429, json: { code: 'daily_limit', message: "Today's free checks on our server are used up." } })); await page.goto('/check?repo=someone/their-app')
  await expect(page.locator('.trouble').first()).toContainText('Today’s share of reading repos is used up'); await expect(page.locator('.trouble').first()).toContainText('The samples need no download'); await expect(page.locator('.sample').first()).toBeVisible()
})
