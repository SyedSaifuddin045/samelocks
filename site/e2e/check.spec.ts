import { expect, test, type Page } from '@playwright/test'
import { ADDRESS, REPOS, moved, refuse, serve } from './repos'

const h1 = (page: Page) => page.locator('h1')
const MATCH = /still match/
const ask = async (page: Page, typed = ADDRESS) => { await page.goto('/'); await page.getByLabel('Your public GitHub repo').fill(typed); await page.getByRole('button', { name: 'Check this app' }).click() }
const never = async (page: Page) => { await expect(page.locator('main')).not.toContainText(MATCH) }

test.describe('each kind of repo', () => {
  test('Supabase: today first, then the move', async ({ page }) => {
    await serve(page, REPOS.supabase); await ask(page, ' https://github.com/someone/their-app.git ')
    await expect(page).toHaveURL('/check?repo=someone/their-app&view=today'); await expect(h1(page)).toHaveText('Anyone can change your invoices.')
    await page.getByRole('button', { name: 'Move it and compare' }).click(); await page.getByRole('button', { name: 'See every detail' }).click()
    await expect(h1(page)).toHaveText(MATCH); await expect(page.locator('main')).toContainText('2 files were too large to read, so they were not checked.')
    // The suggested rule gives the owner their rows back, and the address remembers it.
    await page.getByRole('button', { name: 'Use this rule and check again' }).click(); await expect(page).toHaveURL(/accept=invoices/)
    await page.getByRole('button', { name: 'See every detail' }).click(); await expect(page.locator('.band')).toContainText('This uses the suggested rule for invoices.')
    await page.reload(); await page.getByRole('button', { name: 'See every detail' }).or(page.getByRole('button', { name: 'Download the zip' }).first()).first().waitFor(); await expect(page).toHaveURL(/accept=invoices/)
  })
  test('Amplify', async ({ page }) => {
    await serve(page, REPOS.amplify); await ask(page)
    await expect(h1(page)).toHaveText('Anyone can change your notes.'); await expect(page.locator('main')).toContainText('Add this as a new migration.'); await expect(page.locator('main')).toContainText('a change made by hand on the live backend does not show')
    await never(page); await page.getByRole('link', { name: 'Try a change' }).click(); await page.getByRole('textbox', { name: 'Your migration' }).fill('create index on public.notes (author_id);'); await page.getByRole('button', { name: 'Test this change' }).click()
    await expect(page.getByRole('heading', { name: 'Everything was tested and nobody new got in.' })).toBeVisible()
  })
  test('any other Postgres app, and the question about its role', async ({ page }) => {
    await serve(page, REPOS.postgres); await ask(page)
    await expect(page.getByRole('heading', { name: 'Which role does your app connect as?' })).toBeVisible(); await expect(page.locator('main')).toContainText('app.user_id'); await expect(page.locator('main')).toContainText('a stranger is a request with no user set'); await never(page)
    await page.getByLabel('Your app connects as').selectOption('owner'); await page.getByRole('button', { name: 'Check again' }).first().click()
    await expect(page).toHaveURL(/as=owner/); await expect(h1(page)).not.toHaveText('Trying to get in.'); await expect(page.locator('main')).toContainText('You chose it.')
  })
  test('already moved, with the original still there', async ({ page }) => {
    await serve(page, { ...REPOS.supabase, moved: await moved() }); await ask(page)
    await expect(page.getByText('This app was already moved to Amplify. Which do you want to check?')).toBeVisible()
    await page.getByRole('button', { name: 'What changed since the move' }).click(); await expect(h1(page)).toHaveText('Nothing new since the move.')
    await page.goBack(); await ask(page); await page.getByRole('button', { name: 'The original again' }).click(); await expect(h1(page)).toHaveText('Anyone can change your invoices.')
  })
  test('already moved, and nothing else', async ({ page }) => { await serve(page, { ...REPOS.supabase, sql: [], moved: await moved() }); await ask(page); await expect(page).toHaveURL('/change?repo=someone/their-app'); await expect(h1(page)).toHaveText('Nothing new since the move.') })
})

test.describe('not a pass', () => {
  test('looser: no download anywhere, and the rules side by side', async ({ page }) => {
    await serve(page, REPOS.looser); await page.goto('/check?repo=someone/their-app'); await page.getByRole('button', { name: 'See every detail' }).click()
    await expect(page.locator('.band')).toContainText('an ordinary user can make themselves an admin'); await expect(page.locator('.band').getByRole('tab', { name: /Another user/ })).toHaveAttribute('aria-selected', 'true')
    await expect(h1(page)).toHaveText('Someone can now make themselves an admin.'); await expect(page.locator('.band.stopped')).toBeVisible(); await expect(page.getByRole('heading', { name: 'Do not use this translation' })).toBeVisible()
    await expect(page.getByRole('button', { name: /Download/ })).toHaveCount(0); await expect(page.getByRole('heading', { name: 'Take it' })).toHaveCount(0); await expect(page.getByRole('heading', { name: 'What changed in the SQL' })).toHaveCount(0); await never(page)
    await expect(page.getByRole('link', { name: 'Report this' })).toHaveAttribute('href', /^https:\/\/github\.com\/.*issues\/new/)
  })
  test('some SQL does not load', async ({ page }) => {
    await serve(page, REPOS.partly); await page.goto('/check?repo=someone/their-app'); await page.getByRole('button', { name: 'See every detail' }).click()
    await expect(h1(page)).toHaveText('Not a pass yet.'); await expect(page.getByRole('heading', { name: 'What did not load' })).toBeVisible(); await expect(page.locator('main')).toContainText('no_such_type'); await expect(page.getByRole('button', { name: 'Download anyway' }).first()).toBeVisible(); await never(page)
    await page.goto('/check?repo=someone/their-app&view=today'); await expect(h1(page)).toHaveText('This list is not complete.')
  })
  test('nothing to test', async ({ page }) => { await serve(page, REPOS.nothing); await page.goto('/check?repo=someone/their-app&view=today'); await expect(h1(page)).toHaveText('Nothing was tested.'); await expect(page.locator('main')).toContainText('This is not a pass.'); await never(page) })
  test('a file name that Amplify refuses', async ({ page }) => { await serve(page, REPOS.refused); await page.goto('/check?repo=someone/their-app&view=today'); await expect(page.getByRole('heading', { name: 'Fix this first' })).toBeVisible(); await expect(page.locator('main')).toContainText('1_notes.sql'); await expect(h1(page)).toHaveText('This list is not complete.') })
})

test.describe('an address that does not work', () => {
  for (const [typed, says] of [['', 'Paste the address'], ['hello there', 'not a web address'], ['gitlab.com/a/b', 'not the address of a GitHub repo']] as const) test(`"${typed}"`, async ({ page }) => {
    await ask(page, typed); const field = page.getByLabel('Your public GitHub repo')
    await expect(page.getByRole('alert').filter({ hasText: says })).toBeVisible(); await expect(field).toBeFocused(); await expect(field).toHaveValue(typed); await expect(field).toHaveAttribute('aria-invalid', 'true')
  })
  for (const [code, says] of [['not_found', 'private or does not exist'], ['too_large', 'too large'], ['no_migrations', 'not in the repo'], ['no_rules', 'no row rules'], ['not_postgres', 'MySQL'], ['no_database', 'no migrations']] as const) test(`${code}: said once, never tried again`, async ({ page }) => {
    let asked = 0; page.on('request', (r) => { if (r.url().includes('/api/repo')) asked++ })
    await refuse(page, code); await ask(page)
    await expect(page.getByRole('alert').filter({ hasText: says })).toBeVisible(); await expect(page.locator('.trouble .drawing')).toBeVisible(); await expect(page.getByLabel('Your public GitHub repo')).toHaveValue(ADDRESS)
    await page.waitForTimeout(2500); expect(asked).toBe(1); await expect(page.getByRole('link', { name: 'Check Chat' })).toBeVisible()
    if (code === 'no_migrations') await expect(page.locator('.trouble')).toContainText('supabase db pull')
  })
  test('opened from a link, the same error stands on the page', async ({ page }) => { await refuse(page, 'not_found'); await page.goto('/check?repo=someone/their-app'); await expect(page.getByRole('alert').filter({ hasText: 'private' })).toBeVisible(); await expect(page.getByLabel('Your public GitHub repo')).toHaveValue(ADDRESS) })
})

test.describe('what the page puts right by itself', () => {
  test('GitHub is down: two more tries, then it works', async ({ page }) => {
    let n = 0; await page.route('**/api/repo?**', (r) => (++n < 3 ? r.fulfill({ status: 502, json: { code: 'github_down', message: '' } }) : r.fulfill({ json: REPOS.amplify })))
    await ask(page); await expect(page.getByText(/Trying again by ourselves, twice at most/)).toBeVisible(); await expect(page.getByText(/one last time/)).toBeVisible(); await expect(h1(page)).toHaveText('Anyone can change your notes.'); expect(n).toBe(3)
  })
  test('GitHub stays down: a button to try again', async ({ page }) => {
    await page.clock.install(); let n = 0; await page.route('**/api/repo?**', (r) => { n++; return r.fulfill({ status: 502, json: { code: 'github_down', message: '' } }) })
    await ask(page); await expect(page.getByText(/twice at most/)).toBeVisible(); await page.clock.runFor(2500); await expect(page.getByText(/one last time/)).toBeVisible(); await page.clock.runFor(5500)
    await expect(page.getByRole('alert').filter({ hasText: 'GitHub did not answer.' })).toBeVisible(); expect(n).toBe(3); await serve(page, REPOS.amplify); await page.getByRole('button', { name: 'Try again' }).click(); await expect(page).toHaveURL(/view=today/)
  })
  test('too many requests: counts down a minute, then tries once', async ({ page }) => {
    await page.clock.install(); let n = 0; await page.route('**/api/repo?**', (r) => { n++; return r.fulfill({ status: 429, json: { code: 'slow_down', message: 'Too many requests. Try again in a minute.' } }) })
    await ask(page); await expect(page.locator('.auto')).toContainText(/In (60|59) seconds/); await page.clock.runFor(20_000); await expect(page.locator('.auto')).toContainText(/In (40|39) seconds/); expect(n).toBe(1)
    await page.clock.runFor(41_000); await expect(page.getByRole('alert').filter({ hasText: 'Too many requests' })).toBeVisible(); expect(n).toBe(2)
  })
  test('offline: waits, and carries on when back', async ({ page, context }) => {
    await serve(page, REPOS.amplify); await page.goto('/'); await page.getByLabel('Your public GitHub repo').fill(ADDRESS); await context.setOffline(true); await page.getByRole('button', { name: 'Check this app' }).click()
    await expect(page.getByText(/You are offline\. We will read the repo as soon as you are back/)).toBeVisible(); await context.setOffline(false); await expect(page).toHaveURL(/view=today/)
  })
  test('a file of the check is missing once: loaded again', async ({ page }) => {
    let n = 0; await page.context().route('**/*.wasm', (r) => (++n === 1 ? r.abort() : r.continue()))
    await page.goto('/check?sample=crewboard'); await expect(page.getByText(/Loading it again by ourselves/)).toBeVisible(); await page.getByRole('button', { name: 'See every detail' }).click(); await expect(h1(page)).toHaveText(MATCH)
  })
  test('the files never arrive: the recorded result, with its date', async ({ page }) => {
    await page.context().route('**/*.wasm', (r) => r.abort()); await page.goto('/check?sample=chat')
    await expect(h1(page)).toHaveText('The check could not start in this browser.'); await expect(page.locator('.band')).toContainText(/Recorded on \d+ \w+ \d{4}/); await never(page)
    await page.getByRole('button', { name: 'See the recorded result' }).click(); await expect(page.locator('.band')).toContainText(/Recorded on/); await expect(page.getByRole('button', { name: 'Share this result' })).toHaveCount(0)
  })
  test('the worker breaks once: a new one', async ({ page }) => {
    await breakWorkers(page, 1); await page.goto('/check?sample=crewboard'); await expect(page.getByText(/Starting it again by ourselves/)).toBeVisible(); await page.getByRole('button', { name: 'See every detail' }).click(); await expect(h1(page)).toHaveText(MATCH)
  })
  test('the worker keeps breaking: nothing was proved', async ({ page }) => {
    await breakWorkers(page, 9); await page.goto('/check?sample=crewboard'); await expect(h1(page)).toHaveText('The check broke off part way.'); await expect(page.locator('.band')).toContainText('Nothing was proved either way.'); await expect(page.getByRole('button', { name: 'Run it again' })).toBeVisible(); await never(page)
  })
  test('a page from an older version: loaded again once, without a loop', async ({ page }) => {
    let loads = 0, old = false; page.on('request', (r) => { if (r.isNavigationRequest()) { loads++; old = false } }); await page.goto('/'); await page.waitForLoadState('networkidle'); old = true
    // The files that this page still wants are gone, as after a new deploy. A page loaded afresh gets the new ones.
    await page.route('**/_next/static/chunks/**', (r) => (old ? r.fulfill({ status: 404, body: '' }) : r.continue())); await page.locator('#own').getByRole('link', { name: 'Check Crewboard' }).click()
    await page.getByRole('button', { name: 'See every detail' }).click(); await expect(h1(page)).toHaveText(MATCH); expect(loads).toBeLessThan(4)
  })
})
/** Ends the first few workers with an error, just after they report that they are ready. */
const breakWorkers = (page: Page, times: number) => page.addInitScript((left) => {
  const Real = window.Worker
  window.Worker = class extends Real { constructor(u: string | URL, o?: WorkerOptions) { super(u, o); if (left-- > 0) this.addEventListener('message', (e) => { if (e.data.stage === 'cell') this.dispatchEvent(new ErrorEvent('error', { message: 'out of memory' })) }) } }
}, times)

test.describe('leaving, stopping and coming back', () => {
  test('stopped: keeps what arrived, and is no pass', async ({ page }) => {
    await serve(page, REPOS.loops); await page.goto('/check?repo=someone/their-app'); await page.getByRole('button', { name: 'Stop', exact: true }).click(); await expect(h1(page)).toHaveText('Stopped.'); await never(page); await expect(page.getByRole('button', { name: /Download/ })).toHaveCount(0); await expect(page.getByRole('button', { name: 'Run it again' })).toBeVisible()
  })
  test('90 seconds: stopped, and marked as unfinished', async ({ page }) => {
    await page.clock.install(); await serve(page, REPOS.loops); await page.goto('/check?repo=someone/their-app'); await page.waitForTimeout(1500); await page.clock.runFor(91_000)
    await expect(h1(page)).toHaveText('This took too long, so it was stopped.'); await never(page); await expect(page.getByRole('button', { name: 'Use a sample' })).toBeVisible()
  })
  test('refresh and back never show an empty page', async ({ page }) => {
    await page.goto('/check?sample=crewboard'); await page.reload(); await page.getByRole('button', { name: 'See every detail' }).click(); await expect(page).toHaveURL(/view=result/); await expect(h1(page)).toHaveText(MATCH)
    await page.goBack(); await expect(h1(page)).toHaveText(MATCH); await page.goForward(); await expect(page.getByRole('heading', { name: 'Take it' })).toBeVisible(); await page.reload(); await expect(h1(page)).toHaveText(MATCH); await expect(page.getByRole('heading', { name: 'Take it' })).toBeVisible()
  })
  test('/check with nothing to check asks for an app', async ({ page }) => { await page.goto('/check'); await expect(h1(page)).toHaveText('Check your own app'); await page.goto('/check?repo=nonsense'); await expect(page.getByRole('alert').filter({ hasText: 'web address' })).toBeVisible() })
  test('text from a repo is never read as HTML', async ({ page }) => {
    const sql = `create table public."<img src=x onerror=window.hit=1>" (id uuid primary key); create table public.places (id uuid primary key, at public.no_such_type default '<script>window.hit=1</script>');`
    await serve(page, { ...REPOS.partly, sql: [{ path: 'supabase/migrations/1_<b>x</b>.sql', sql }] }); await page.goto('/check?repo=someone/their-app&view=result'); await expect(h1(page)).toHaveText(/Not a pass|Nothing/); expect(await page.evaluate(() => (window as never as { hit?: number }).hit)).toBeUndefined(); await expect(page.locator('main img, main script')).toHaveCount(0)
  })
})
