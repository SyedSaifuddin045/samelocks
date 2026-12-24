import { expect, test, type Page } from '@playwright/test'

const h1 = (p: Page) => p.locator('h1'), LINK = 'postgresql://postgres.abc:not-a-real-password@db.example.com:5432/postgres'
const DB = { kind: 'supabase', name: 'postgres', tables: 1, files: [{ path: 'supabase/migrations/20260101000000_your_database.sql', sql: 'create table public.bills (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id));' }] }
const open = async (p: Page, tab: string) => { await p.goto('/'); await p.waitForLoadState('networkidle'); await p.locator('#own').getByRole('tab', { name: tab }).click() }

test('a database link: checked, compared, and the link is nowhere afterwards', async ({ page }) => {
  let sent = ''; const urls: string[] = []; page.on('request', (r) => urls.push(r.url())); await page.route('**/api/database', (r) => { sent = r.request().postData()!; return r.fulfill({ json: DB }) })
  await open(page, 'Database link'); const field = page.getByLabel('Link to your database'); await expect(field).toHaveAttribute('type', 'password'); await field.fill(LINK); await page.getByRole('button', { name: 'Check this database' }).click()
  await expect(h1(page)).toHaveText('Anyone can change your bills.'); expect(JSON.parse(sent)).toEqual({ link: LINK }); await expect(page).toHaveURL(/\/check\?db=\w{8}&view=today$/); expect(urls.join()).not.toContain('not-a-real'); expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, history.state]))).not.toContain('not-a-real')
  await page.getByRole('button', { name: 'Move it and compare' }).click(); await page.getByRole('button', { name: 'See every detail' }).click(); await expect(h1(page)).toHaveText('Your locks still match. One is tighter.'); await expect(page.locator('main')).toContainText('We saw your database, not your app’s code.'); await expect(page.getByRole('button', { name: 'Share this result' })).toHaveCount(0)
  await page.reload(); await expect(page.getByRole('alert').filter({ hasText: 'We no longer have your database’s layout.' })).toBeVisible(); await expect(page.getByLabel('Link to your database')).toHaveValue('')
})
test('a database link that does not work says why, and keeps what was typed', async ({ page }) => {
  await page.route('**/api/database', (r) => r.fulfill({ status: 422, json: { code: 'wrong_password', message: '' } })); await open(page, 'Database link'); const field = page.getByLabel('Link to your database'), go = page.getByRole('button', { name: 'Check this database' })
  for (const [typed, says] of [['https://abc.supabase.co', 'web address, not its database link'], ['postgresql://a:[YOUR-PASSWORD]@b.example.com/c', 'still has a blank'], [LINK, 'did not accept that name and password']] as const) { await field.fill(typed); await go.click(); await expect(page.getByRole('alert').filter({ hasText: says })).toBeVisible(); await expect(field).toBeFocused(); await expect(field).toHaveValue(typed) }
})
test('the real route refuses a private address', async ({ request }) => {
  const r = await request.post('/api/database', { data: { link: 'postgresql://a:b@127.0.0.1:5432/c' } }); expect(r.status()).toBeGreaterThanOrEqual(400); expect(await r.json()).toMatchObject({ code: 'private_host' })
})
test('copy and paste: nothing is sent', async ({ page }) => {
  const sent: string[] = []; page.on('request', (r) => { if (r.method() === 'POST') sent.push(r.url()) }); await open(page, 'Copy and paste'); const box = page.getByLabel('Paste the answer here'), go = page.getByRole('button', { name: 'Check this database' })
  await box.fill('nonsense'); await go.click(); await expect(page.getByRole('alert').filter({ hasText: 'That is not the whole answer.' })).toBeVisible(); await expect(box).toBeFocused()
  await box.fill(JSON.stringify({ samelocks: 1, kind: 'supabase', tables: 1, sql: DB.files[0]!.sql })); await go.click(); await expect(h1(page)).toHaveText('Anyone can change your bills.'); expect(sent).toEqual([])
})
test('step by step: every step, one try at a time, then the same result', async ({ page }) => {
  test.setTimeout(90_000); await page.goto('/'); await page.getByRole('link', { name: 'Watch a check, step by step' }).click(); const now = page.locator('.steps .now')
  await expect(now).toHaveText('Read your app'); await expect(page.locator('.found')).toContainText('invoices'); await expect(now).toHaveText('Make two copies'); await expect(now).toHaveText('Try the original'); await expect(page.locator('.try-got')).toContainText(/Got in|Kept out/)
  await expect(page.locator('.try-what')).toHaveText('A stranger tries to read invoices', { timeout: 20_000 }); await expect(page.locator('.try-got')).toContainText('Got in'); await expect(page.getByRole('button', { name: 'Skip to the result' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'See every detail' })).toBeVisible({ timeout: 60_000 }); await expect(h1(page)).toHaveText('Your locks still match. One is tighter.'); await page.getByRole('button', { name: 'Watch it again' }).click(); await expect(now).toHaveText('Read your app')
  await page.getByRole('button', { name: 'Stop', exact: true }).or(page.getByRole('button', { name: 'Skip to the result' })).first().waitFor()
})
test('a quick check can be watched again slowly', async ({ page }) => {
  await page.goto('/check?sample=crewboard'); await page.getByRole('button', { name: 'Watch it step by step' }).click(); await expect(page).toHaveURL(/slow=1/); await expect(page.locator('.steps .now')).toHaveText('Read your app'); await expect(page.locator('.steps .now')).toHaveText('Try the original')
})
