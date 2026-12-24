import { expect, test, type Page } from '@playwright/test'
import { NEW, REPOS, moved, serve } from './repos'

const h1 = (page: Page) => page.locator('h1'), main = (page: Page) => page.locator('main')
const CLEAR = 'Everything was tested and nobody new got in.'
const TRIES: Record<string, [sql: string, title: string, ...also: (string | RegExp)[]]> = {
  opens: [NEW.open[1], 'This lets someone new in.', 'Do not run it unless you mean to open invoices to the public.', 'Shut before, opens with this change.', 'The other 62 locks are the same.'],
  review: [NEW.shared[1], 'Nobody new got in with our rows, but look at this.', 'Rule "Shared jobs" on jobs', 'All 63 locks are the same.'],
  untested: ['create function public.jobs_between(_span tstzrange)\n  returns bigint\n  language sql stable security invoker\n  as $$ select count(*) from public.jobs $$;', 'Part of this could not be tested.', 'So we cannot say that nobody new gets in.', 'New, and not tested.'],
  failed: [NEW.broken[1], 'This did not run, so nothing was compared.', 'Take out begin and commit, then test it again.'],
  clear: [NEW.index[1], CLEAR, 'All 63 locks are the same with this change.'],
  added: ['create table public.materials (id uuid primary key default gen_random_uuid(), user_id text not null, name text not null);\nalter table public.materials enable row level security;\ncreate policy "Own materials" on public.materials for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);\ngrant select, insert, update, delete on public.materials to authenticated;', CLEAR, 'This adds a table', 'New. Stays shut.', 'New. Opens.'],
}
test.describe('Try a change', () => {
  for (const [name, [sql, title, ...also]] of Object.entries(TRIES)) test(name, async ({ page }) => {
    await page.goto('/change?sample=crewboard&try=1'); await expect(page.locator('.cm-editor')).toBeVisible(); await page.getByRole('textbox', { name: 'Your database change' }).fill(sql); await page.getByRole('button', { name: 'Test this change' }).click()
    const out = page.locator('.out-place'); await expect(out.getByRole('heading', { name: title })).toBeVisible(); for (const a of also) await expect(out).toContainText(a)
    if (title !== CLEAR) await expect(out).not.toContainText('nobody new got in'); await expect(out.locator('.bad')).toHaveCount(name === 'opens' ? 1 : 0)
  })
  test('nothing typed yet', async ({ page }) => { await page.goto('/change?sample=crewboard&try=1'); await page.getByRole('textbox', { name: 'Your database change' }).fill(''); await page.getByRole('button', { name: 'Test this change' }).click(); await expect(page.getByRole('alert').filter({ hasText: 'There is no SQL to test yet.' })).toBeVisible() })
  test('SQL that never ends can be stopped, and what was typed stays', async ({ page }) => {
    await page.goto('/change?sample=crewboard&try=1'); const sql = 'do $$ begin loop perform 1; end loop; end $$;', box = page.getByRole('textbox', { name: 'Your database change' }); await box.fill(sql); await page.getByRole('button', { name: 'Test this change' }).click(); await page.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Test this change' })).toBeVisible(); await expect(box).toHaveText(sql); await expect(main(page)).not.toContainText('nobody new got in')
  })
  test('an answer goes away when the SQL changes', async ({ page }) => {
    await page.goto('/change?sample=crewboard&try=1'); await expect(page.locator('.cm-editor')).toBeVisible(); const box = page.getByRole('textbox', { name: 'Your database change' }), go = page.getByRole('button', { name: 'Test this change' }), out = page.locator('.out-place')
    await box.fill(NEW.index[1]); await go.click(); await expect(out).toContainText(CLEAR); await box.fill(NEW.open[1]); await expect(out).not.toContainText('nobody new got in'); await expect(out).toContainText('This version has not been tested yet.')
    await go.click(); await expect(out).toContainText('This lets someone new in.')
    // Edited while it was tested: the answer to the old SQL never shows.
    await box.fill('select pg_sleep(1);\ncreate index on public.jobs (title);'); await go.click(); await page.waitForTimeout(300); await box.fill(NEW.open[1]); await expect(out).toContainText('This version has not been tested yet.'); await page.waitForTimeout(4000); await expect(out).toContainText('This version has not been tested yet.'); await expect(go).toBeVisible()
  })
  test('/change offers a sample to those with no app at hand', async ({ page }) => { await page.goto('/change'); await page.getByRole('link', { name: 'Try a change on Crewboard' }).click(); await expect(h1(page)).toHaveText('Try a change'); await expect(page).toHaveURL('/change?sample=crewboard&try=1') })
  test('from the result and back again', async ({ page }) => {
    await page.goto('/check?sample=crewboard&view=result'); await page.getByRole('link', { name: 'Try a change' }).click(); await page.getByRole('textbox', { name: 'Your database change' }).fill(NEW.index[1]); await page.getByRole('link', { name: 'Back to the result' }).click(); await expect(h1(page)).toHaveText(/still match/)
    await page.goBack(); await expect(page.getByRole('textbox', { name: 'Your database change' })).toHaveText(NEW.index[1])
  })
})

const REPO = '/change?repo=someone/their-app', back = async (page: Page, files: unknown) => { await serve(page, { ...REPOS.supabase, sql: [], moved: files }); await page.goto(REPO) }
test.describe('After the move', () => {
  test('one of three lets someone in', async ({ page }) => {
    await back(page, await moved(NEW.index, NEW.shared, NEW.open)); await expect(h1(page)).toHaveText('One new migration lets someone in.')
    await expect(page.locator('.moved .file')).toHaveText([NEW.open[0], NEW.shared[0], NEW.index[0]]); await expect(main(page)).toContainText('Do not deploy it unless you mean to open invoices to the public.'); await expect(main(page)).toContainText('The 4 migrations SameLocks wrote are unchanged.')
    const last = page.getByRole('button', { name: new RegExp(NEW.index[0]) }); await expect(last).toHaveAttribute('aria-expanded', 'false'); await last.click(); await expect(main(page)).toContainText('All 63 locks are the same with this migration.')
    await page.getByRole('button', { name: 'Test SQL you have not saved yet' }).click(); await page.getByRole('textbox', { name: 'Your database change' }).fill('create index on public.jobs (status);'); await page.getByRole('button', { name: 'Test this change' }).click(); await expect(page.getByRole('heading', { name: CLEAR })).toBeVisible()
  })
  test('nothing new', async ({ page }) => { await back(page, await moved()); await expect(h1(page)).toHaveText('Nothing new since the move.') })
  test('checking again finds what was added since', async ({ page }) => {
    await back(page, await moved()); await expect(h1(page)).toHaveText('Nothing new since the move.'); await serve(page, { ...REPOS.supabase, sql: [], moved: await moved(NEW.open) }); await page.getByRole('link', { name: 'Check another app' }).click()
    await page.getByLabel('Link to your app on GitHub').fill('github.com/someone/their-app'); await page.getByRole('button', { name: 'Check this app' }).click(); await expect(h1(page)).toHaveText('One new migration lets someone in.')
  })
  test('no samelocks.json', async ({ page }) => { await back(page, null); await expect(page.getByRole('alert').filter({ hasText: 'There is no samelocks.json in this project.' })).toBeVisible(); await expect(page.getByLabel('Link to your app on GitHub')).toHaveValue('github.com/someone/their-app'); await expect(page.getByRole('link', { name: 'See who can get in today' })).toBeVisible() })
  test('samelocks.json cannot be read', async ({ page }) => { await back(page, [{ path: 'samelocks.json', text: '{"version":1' }]); await expect(page.getByRole('alert').filter({ hasText: 'We could not read samelocks.json.' })).toBeVisible() })
  test('one of our files was changed', async ({ page }) => {
    const files = await moved(), one = files.find((f) => f.path.startsWith('migrations/'))!; one.text += '\n-- edited'; await back(page, files)
    await expect(h1(page)).toHaveText('We cannot compare this one.'); await expect(main(page)).toContainText(one.path)
    await serve(page, { ...REPOS.supabase, sql: [], moved: await moved() }); await page.getByRole('button', { name: 'Check again' }).click(); await expect(h1(page)).toHaveText('Nothing new since the move.')
  })
  test('one does not run, so the rest is not tested', async ({ page }) => { await back(page, await moved(NEW.broken, NEW.shared, NEW.open)); await expect(h1(page)).toHaveText('One new migration does not run.'); await expect(main(page)).toContainText('refuses begin and commit'); await expect(main(page)).toContainText(`Not tested: ${NEW.shared[0]} and ${NEW.open[0]}.`) })
  test('testing can be stopped', async ({ page }) => { await back(page, await moved(['20270101000000_loop.sql', 'do $$ begin loop perform 1; end loop; end $$;'])); await expect(h1(page)).toHaveText('Testing 1 of 1 new migrations.'); await page.getByRole('button', { name: 'Stop' }).click(); await expect(h1(page)).toHaveText('Stopped.'); await expect(main(page)).toContainText('Nothing here is a result.') })
  test('files from a computer, with nothing sent anywhere', async ({ page }) => {
    const sent: string[] = []; page.on('request', (r) => { if (/\/api\//.test(r.url()) || r.method() !== 'GET') sent.push(r.url()) }); await page.goto('/change')
    await page.locator('input[type=file]').setInputFiles((await moved(NEW.index)).map((f) => ({ name: f.path.split('/').pop()!, mimeType: 'text/plain', buffer: Buffer.from(f.text) })))
    await expect(h1(page)).toHaveText('The new migration lets nobody new in.'); expect(sent).toEqual([])
    await page.reload(); await expect(page.getByRole('alert').filter({ hasText: 'The files you picked are gone.' })).toBeVisible()
  })
  test('the repo is private', async ({ page }) => { await serve(page, { code: 'not_found', message: '' }, 404); await page.goto(REPO); await expect(page.getByRole('alert').filter({ hasText: 'private or does not exist' })).toBeVisible() })
  test('a sample has no history, so it opens Try a change', async ({ page }) => { await page.goto('/change?sample=chat'); await expect(h1(page)).toHaveText('Try a change') })
})
