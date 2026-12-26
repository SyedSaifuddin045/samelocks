import { REPO_URL } from '../lib/links'
import { expect, test, type Page } from '@playwright/test'
import { ADDRESS, REPOS, moved, refuse, serve } from './repos'

const h1 = (page: Page) => page.locator('h1')
const MATCH = /still match/
const ask = async (page: Page, typed = ADDRESS) => { await page.goto('/'); await page.getByLabel('Link to your app on GitHub').fill(typed); await page.getByRole('button', { name: 'Check this app' }).click() }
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
    await expect(h1(page)).toHaveText('Anyone can change your notes.'); await expect(page.locator('main')).toContainText('Add this to your app as a new database change'); await expect(page.locator('main')).toContainText('a change made by hand on the live backend does not show')
    await never(page); await page.getByRole('link', { name: 'Try a change' }).click(); await page.getByRole('textbox', { name: 'Your database change' }).fill('create index on public.notes (author_id);'); await page.getByRole('button', { name: 'Test this change' }).click()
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
    await expect(h1(page)).toHaveText('Someone can now make themselves an admin.'); await expect(page.locator('.band.stopped')).toBeVisible(); await expect(page.getByRole('heading', { name: 'Do not use this version' })).toBeVisible()
    await expect(page.getByRole('button', { name: /Download/ })).toHaveCount(0); await expect(page.getByRole('heading', { name: 'Take it' })).toHaveCount(0); await expect(page.getByRole('heading', { name: 'What changed in the SQL' })).toHaveCount(0); await never(page)
    // The link carries nothing about the app that was checked.
    await expect(page.getByRole('link', { name: 'Report this' })).toHaveAttribute('href', `${REPO_URL}/issues/new`); await expect(page.locator('main')).toContainText('Reporting this helps us fix it.'); await expect(page.getByRole('link', { name: 'Source code' })).toHaveAttribute('href', REPO_URL)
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
  for (const [typed, says] of [['', 'Paste the link to your app'], ['hello there', 'not a web address'], ['gitlab.com/a/b', 'not the address of a GitHub repo']] as const) test(`"${typed}"`, async ({ page }) => {
    await ask(page, typed); const field = page.getByLabel('Link to your app on GitHub')
    await expect(page.getByRole('alert').filter({ hasText: says })).toBeVisible(); await expect(field).toBeFocused(); await expect(field).toHaveValue(typed); await expect(field).toHaveAttribute('aria-invalid', 'true')
  })
  for (const [code, says] of [['not_found', 'private or does not exist'], ['too_large', 'too large'], ['no_migrations', 'does not include how your database is locked'], ['no_rules', 'no access rules'], ['not_postgres', 'MySQL'], ['no_database', 'no migrations']] as const) test(`${code}: said once, never tried again`, async ({ page }) => {
    let asked = 0; page.on('request', (r) => { if (r.url().includes('/api/repo')) asked++ })
    await refuse(page, code); await ask(page)
    await expect(page.getByRole('alert').filter({ hasText: says })).toBeVisible(); await expect(page.locator('.trouble .drawing')).toBeVisible(); await expect(page.getByLabel('Link to your app on GitHub')).toHaveValue(ADDRESS)
    await page.waitForTimeout(2500); expect(asked).toBe(1); await expect(page.getByRole('link', { name: 'Check Chat' })).toBeVisible()
    if (code === 'no_migrations') await expect(page.locator('.trouble')).toContainText('supabase db pull')
  })
  test('opened from a link, the same error stands on the page', async ({ page }) => { await refuse(page, 'not_found'); await page.goto('/check?repo=someone/their-app'); await expect(page.getByRole('alert').filter({ hasText: 'private' })).toBeVisible(); await expect(page.getByLabel('Link to your app on GitHub')).toHaveValue(ADDRESS) })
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
    await serve(page, REPOS.amplify); await page.goto('/'); await page.getByLabel('Link to your app on GitHub').fill(ADDRESS); await context.setOffline(true); await page.getByRole('button', { name: 'Check this app' }).click()
    await expect(page.getByText(/You are offline\. We will read your app as soon as you are back/)).toBeVisible(); await context.setOffline(false); await expect(page).toHaveURL(/view=today/)
  })
  test('a file of the check is missing once: loaded again', async ({ page }) => {
    let n = 0; await page.context().route('**/*.bin', (r) => (++n === 1 ? r.abort() : r.continue()))
    await page.goto('/check?sample=crewboard'); await expect(page.getByText(/Loading it again by ourselves/)).toBeVisible(); await page.getByRole('button', { name: 'See every detail' }).click(); await expect(h1(page)).toHaveText(MATCH)
  })
  test('the files never arrive: the recorded result, with its date', async ({ page }) => {
    await page.context().route('**/*.bin', (r) => r.abort()); await page.goto('/check?sample=chat')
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
    await page.route('**/_next/static/chunks/**', (r) => (old ? r.fulfill({ status: 404, body: '' }) : r.continue())); await page.locator('#samples').getByRole('link', { name: 'Check Crewboard' }).click()
    await page.getByRole('button', { name: 'See every detail' }).click(); await expect(h1(page)).toHaveText(MATCH); expect(loads).toBeLessThan(4)
  })
})
/** Ends the first few workers with an error, just after they report that they are ready. */
const breakWorkers = (page: Page, times: number) => page.addInitScript((left) => {
  const Real = window.Worker
  window.Worker = class extends Real { constructor(u: string | URL, o?: WorkerOptions) { super(u, o); if (left-- > 0) this.addEventListener('message', (e) => { if (e.data.stage === 'cell') this.dispatchEvent(new ErrorEvent('error', { message: 'out of memory' })) }) } }
}, times)

test.describe('the same repo again, after it changed', () => {
  test('it could not be read, then it was fixed', async ({ page }) => {
    await refuse(page, 'not_found'); await page.goto('/check?repo=someone/their-app&view=today'); await expect(page.getByRole('alert').filter({ hasText: 'private' })).toBeVisible()
    await serve(page, REPOS.amplify); await page.getByRole('button', { name: 'Check this app' }).click(); await expect(h1(page)).toHaveText('Anyone can change your notes.')
  })
  test('stopped while it was read, then checked', async ({ page }) => {
    await page.route('**/api/repo?**', () => {}); await page.goto('/check?repo=someone/their-app&view=today'); await page.getByRole('button', { name: 'Stop', exact: true }).click(); await expect(page.getByRole('button', { name: 'Check this app' })).toBeVisible()
    await page.unroute('**/api/repo?**'); await serve(page, REPOS.amplify); await page.getByRole('button', { name: 'Check this app' }).click(); await expect(h1(page)).toHaveText('Anyone can change your notes.')
  })
  const LOCKED = { ...REPOS.amplify, amplify: [{ path: 'migrations/20270101000000_notes.sql', sql: 'create table public.notes (id uuid primary key default gen_random_uuid(), author_id text not null, body text);\nalter table public.notes enable row level security;' }] }
  test('from the first page: the new result, not the old one', async ({ page }) => {
    await serve(page, REPOS.amplify); await ask(page); await expect(h1(page)).toHaveText('Anyone can change your notes.')
    await serve(page, LOCKED); await page.getByRole('link', { name: /SameLocks/ }).first().click(); await page.getByLabel('Link to your app on GitHub').fill(ADDRESS); await page.getByRole('button', { name: 'Check this app' }).click()
    await expect(page).toHaveURL(/view=today/); await expect(page.getByRole('heading', { name: 'Every table, view and function' })).toBeVisible(); await expect(h1(page)).not.toHaveText('Anyone can change your notes.')
  })
  test('"Check again" reads a new copy, on both pages', async ({ page }) => {
    const asked: string[] = []; page.on('request', (r) => { if (r.url().includes('/api/repo')) asked.push(r.url()) })
    await serve(page, REPOS.amplify); await page.goto('/check?repo=someone/their-app&view=today'); await expect(h1(page)).toHaveText('Anyone can change your notes.')
    await serve(page, LOCKED); await page.getByRole('button', { name: 'Check again', exact: true }).click(); await expect(h1(page)).not.toHaveText('Anyone can change your notes.'); await expect(page.getByRole('heading', { name: 'Every table, view and function' })).toBeVisible(); expect(new Set(asked).size).toBe(2)
    await serve(page, REPOS.supabase); await page.goto('/check?repo=someone/their-app&view=result'); await expect(h1(page)).toHaveText(MATCH)
    await serve(page, REPOS.looser); await page.getByRole('button', { name: 'Check again', exact: true }).click(); await expect(h1(page)).toHaveText('Someone can now make themselves an admin.'); await expect(page.getByRole('button', { name: 'Check again', exact: true })).toBeVisible()
  })
  test('a sample has nothing new to read', async ({ page }) => { await page.goto('/check?sample=crewboard&view=result'); await expect(h1(page)).toHaveText(MATCH); await expect(page.getByRole('button', { name: 'Check again', exact: true })).toHaveCount(0) })
})
test.describe('a sample, while offline', () => {
  test('a check that is done can still be read', async ({ page, context }) => {
    await page.goto('/check?sample=crewboard'); await page.getByRole('button', { name: 'See every detail' }).waitFor(); await context.setOffline(true); await page.getByRole('button', { name: 'See every detail' }).click(); await expect(page).toHaveURL(/view=result/); await expect(page.getByRole('heading', { name: 'Take it' })).toBeVisible(); await page.goBack(); await expect(page).toHaveURL('/check?sample=crewboard')
  })
  test('waits, says so, and opens when back', async ({ page, context }) => {
    await page.goto('/'); await page.waitForLoadState('networkidle'); await context.setOffline(true); await page.locator('#samples').getByRole('link', { name: 'Check Chat' }).click(); const says = page.getByText('You are offline. We will open the sample as soon as you are back.')
    await expect(says).toBeVisible(); await expect(page).toHaveURL('/')
    // The last one pressed is the one that opens.
    await page.locator('#samples').getByRole('link', { name: 'Check Team roles' }).click(); await expect(says).toHaveCount(1); await context.setOffline(false)
    await expect(page).toHaveURL('/check?sample=team-roles'); await page.getByRole('button', { name: 'See every detail' }).click(); await expect(h1(page)).toHaveText(MATCH)
  })
})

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
  test('a suggested rule in use is not offered again', async ({ page }) => {
    await page.goto('/check?sample=crewboard&view=result&accept=invoices'); await expect(h1(page)).toHaveText(MATCH); const main = page.locator('main')
    await expect(main).toContainText('It now ships with this rule in use'); await expect(main).not.toContainText('It now ships locked'); await expect(page.getByRole('group', { name: 'The rule in use' })).toContainText('samelocks_owner_only'); await expect(page.getByRole('button', { name: /Use this rule/ })).toHaveCount(0)
  })
  test('from one lock to the SQL of its table', async ({ page }) => {
    await page.goto('/check?sample=crewboard&view=result'); await page.getByRole('heading', { name: 'Take it' }).waitFor(); await page.locator('#chart .cell:visible').first().click(); await page.getByRole('dialog').getByRole('link', { name: 'See the SQL for this table' }).click()
    const heading = page.locator('#changed h2'); await expect(page.getByRole('dialog')).toHaveCount(0); await expect(heading).toBeFocused(); await page.waitForTimeout(400); await expect(heading).toBeInViewport()
  })
  test('the chart says when "Changes only" hides a table', async ({ page }) => {
    const many = Array.from({ length: 13 }, (_, i) => `create table public.room_${i} (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id));${i ? `\nalter table public.room_${i} enable row level security;\ncreate policy own on public.room_${i} for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);` : ''}`).join('\n')
    await serve(page, { ...REPOS.supabase, code: [], sql: [{ path: 'supabase/migrations/20260101000000_init.sql', sql: many }] }); await page.goto('/check?repo=someone/their-app&view=result'); const only = page.getByRole('switch', { name: 'Changes only' }), box = page.getByLabel(/Find a table/); await only.waitFor()
    if ((await only.getAttribute('aria-checked')) !== 'true') await only.click(); await box.fill('room_7'); await expect(page.locator('.chart-none')).toContainText('Turn off “Changes only”'); await box.fill('zebra'); await expect(page.locator('.chart-none')).toHaveText('No table has that name.')
    // The part that takes a finger is larger than the switch looks.
    const b = (await only.boundingBox())!, was = await only.getAttribute('aria-checked'); await page.mouse.click(b.x + b.width / 2, b.y - 8); await expect(only).not.toHaveAttribute('aria-checked', was!)
  })
  test('the live check leads back to the app you came from', async ({ page }) => {
    await page.route('**/api/probe', (r) => r.fulfill({ status: 503, json: { code: 'unavailable' } })); await page.goto('/check?sample=chat&view=result'); await page.getByRole('link', { name: 'See the live check' }).click(); await page.getByRole('link', { name: 'Back to the result' }).click(); await expect(page).toHaveURL('/check?sample=chat&view=result')
    for (const q of ['', '?sample=//evil.test', '?repo=https://evil.test/a']) { await page.goto(`/aws${q}`); await expect(page.locator('.top nav a')).toHaveText('Crewboard’s result'); await expect(page.locator('.top nav a')).toHaveAttribute('href', '/check?sample=crewboard&view=result') }
  })
  test('"Skip to the result" is there only when it can skip something', async ({ page }) => {
    let free = () => {}; const wait = new Promise<void>((r) => { free = r }); await page.context().route('**/*.bin', async (r) => { await wait; await r.continue() }); const skip = page.getByRole('button', { name: 'Skip to the result' })
    await page.goto('/check?sample=crewboard&view=result'); await expect(page.getByText('We will show the result as soon as it is ready.')).toBeVisible(); await expect(skip).toHaveCount(0); await page.goto('/check?sample=crewboard'); await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible(); await expect(skip).toHaveCount(0)
    free(); await page.getByRole('button', { name: 'See every detail' }).waitFor()
  })
  test('the tab says what the page shows, also when opened directly', async ({ page }) => {
    for (const [path, title] of [['/check?sample=crewboard&view=result', 'Crewboard result'], ['/change?sample=crewboard&try=1', 'Try a change'], ['/check', 'Check your own app']]) { await page.goto(path!); await expect(page).toHaveTitle(`${title} · SameLocks`); await page.waitForTimeout(600); await expect(page).toHaveTitle(`${title} · SameLocks`) }
    await page.getByRole('link', { name: 'How we know' }).first().click(); await expect(page.locator('h1')).toHaveText(/How we know/); await expect(page).toHaveTitle('How we know · SameLocks')
  })
  test('/check with nothing to check asks for an app', async ({ page }) => { await page.goto('/check'); await expect(h1(page)).toHaveText('Check your own app'); await page.goto('/check?repo=nonsense'); await expect(page.getByRole('alert').filter({ hasText: 'web address' })).toBeVisible() })
  test('text from a repo is never read as HTML', async ({ page }) => {
    const sql = `create table public."<img src=x onerror=window.hit=1>" (id uuid primary key); create table public.places (id uuid primary key, at public.no_such_type default '<script>window.hit=1</script>');`
    await serve(page, { ...REPOS.partly, sql: [{ path: 'supabase/migrations/1_<b>x</b>.sql', sql }] }); await page.goto('/check?repo=someone/their-app&view=result'); await expect(h1(page)).toHaveText(/Not a pass|Nothing/); expect(await page.evaluate(() => (window as never as { hit?: number }).hit)).toBeUndefined(); await expect(page.locator('main img, main script')).toHaveCount(0)
  })
})
