import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import plan from '../data/probe-plan.json' with { type: 'json' }
import recorded from '../data/agent.json' with { type: 'json' }
import { ask, files, results } from './agents'
import { NEW, REPOS, moved, serve } from './repos'

const WIDTHS = [320, 360, 390, 768, 820, 1024, 1440, 1920], REPO = 'repo=someone/their-app'
const LONG = `create table public.a_very_long_table_name_that_somebody_really_did_write_once_upon_a_time (id uuid primary key default gen_random_uuid(), user_id uuid not null, "aRatherLongColumnNameToo" text);
create view public.another_long_view_name_without_any_mercy_at_all as select * from public.a_very_long_table_name_that_somebody_really_did_write_once_upon_a_time;
${Array.from({ length: 14 }, (_, i) => `create table public.table_number_${i} (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id)); alter table public.table_number_${i} enable row level security;`).join('\n')}`
/** Every page, in the states that look different. */
const STATES: Record<string, (page: Page) => Promise<void>> = {
  home: async (p) => { await p.goto('/'); await p.getByRole('heading', { name: 'What it does not do' }).waitFor() },
  'how we know': async (p) => { await p.goto('/how-we-know') },
  agents: async (p) => { await p.goto('/agents') },
  'agents, as a skill': async (p) => { await p.goto('/agents'); await p.getByRole('tab', { name: 'Add it as a skill' }).click() },
  'an agent’s change': async (p) => { await p.goto((await ask(p.request, { files, change: [{ path: recorded.path, sql: recorded.tries[0]!.sql }], share: true })).link) },
  'an agent’s check': async (p) => { await p.goto((await ask(p.request, { files, share: true })).link) },
  'an agent’s failure': async (p) => { await p.goto(await results(p.request, 'failed')) },
  'no page': async (p) => { await p.goto('/nothing-here') },
  'no result': async (p) => { await p.goto('/r/abcdefabcdef') },
  'a database link, refused': async (p) => { await p.goto('/'); await p.waitForLoadState('networkidle'); await p.locator('#own').getByRole('tab', { name: 'Database link' }).click(); await p.getByLabel('Link to your database').fill('postgresql://a:[YOUR-PASSWORD]@b.example.com/c'); await p.getByRole('button', { name: 'Check this database' }).click(); await p.getByRole('button', { name: 'Where do I find this link?' }).click(); await p.locator('.numbered').waitFor() },
  'copy and paste': async (p) => { await p.goto('/'); await p.waitForLoadState('networkidle'); await p.locator('#own').getByRole('tab', { name: 'Copy and paste' }).click(); await p.getByRole('button', { name: 'Read it first' }).click(); await p.locator('.query').waitFor() },
  'step by step': async (p) => { await p.goto('/check?sample=crewboard&slow=1'); await p.locator('.trying').waitFor() },
  running: async (p) => { await serve(p, REPOS.loops); await p.goto(`/check?${REPO}`); await p.getByRole('button', { name: 'Stop', exact: true }).waitFor() },
  passed: async (p) => { await p.goto('/check?sample=crewboard&view=result'); await p.getByRole('heading', { name: 'Take it' }).waitFor() },
  admin: async (p) => { await p.goto('/check?sample=team-roles&view=result'); await p.getByRole('heading', { name: 'Can someone make themselves an admin?' }).waitFor() },
  detail: async (p) => { await STATES.passed!(p); await p.locator('.cell:visible').first().click(); await p.getByRole('dialog').waitFor() },
  share: async (p) => { await STATES.passed!(p); await p.getByRole('button', { name: 'Share this result' }).click(); await p.getByRole('dialog').waitFor() },
  looser: async (p) => { await serve(p, REPOS.looser); await p.goto(`/check?${REPO}&view=result`); await p.getByRole('heading', { name: 'Do not use this version' }).waitFor() },
  'not a pass': async (p) => { await serve(p, REPOS.partly); await p.goto(`/check?${REPO}&view=result`); await p.getByRole('heading', { name: 'What did not load' }).waitFor() },
  'long names': async (p) => { await serve(p, { ...REPOS.partly, sql: [{ path: 'supabase/migrations/20260101000000_a_migration_with_a_name_that_goes_on.sql', sql: LONG }] }); await p.goto(`/check?${REPO}&view=result`); await p.locator('#chart').waitFor() },
  today: async (p) => { await p.goto('/check?sample=crewboard&view=today'); await p.getByRole('heading', { name: 'Close it now' }).waitFor() },
  postgres: async (p) => { await serve(p, REPOS.postgres); await p.goto(`/check?${REPO}&view=today`); await p.getByLabel('Your app connects as').waitFor() },
  stopped: async (p) => { await STATES.running!(p); await p.getByRole('button', { name: 'Stop', exact: true }).click(); await p.getByRole('button', { name: 'Run it again' }).waitFor() },
  'repo error': async (p) => { await serve(p, { code: 'no_migrations', message: '' }, 422); await p.goto(`/check?${REPO}`); await p.locator('.trouble').waitFor() },
  'try a change': async (p) => { await p.goto('/change?sample=crewboard&try=1'); await p.locator('.cm-editor').waitFor(); await p.getByRole('button', { name: 'Test this change' }).click(); await p.getByRole('heading', { name: 'This lets someone new in.' }).waitFor() },
  'after the move': async (p) => { await serve(p, { ...REPOS.supabase, sql: [], moved: await moved(NEW.index, NEW.shared, NEW.open) }); await p.goto(`/change?${REPO}`); await p.getByRole('heading', { name: 'One new migration lets someone in.' }).waitFor() },
  'after the move, start': async (p) => { await p.goto('/change') },
  'long repo name': async (p) => { const r = 'an-organisation-with-a-very-long-name/and-a-repository-name-that-goes-on-for-ever'; await serve(p, REPOS.partly); await p.goto(`/check?repo=${r}&view=result`); await p.locator('#chart').waitFor() },
  'live check': async (p) => { await p.route('**/api/probe', (r) => r.fulfill({ json: { state: 'done', next_at: null, last: { finished_at: '2026-12-23T18:42:00Z', result: { cells: Object.fromEntries(Object.entries(plan.expected).map(([k, v]) => [k, { result: v, expected: v, status: 200 }])), matched: 60, total: 60, ms: 17_200 } } } })); await p.goto('/aws'); await p.locator('#chart').waitFor() },
}
/** Anything that sticks out of the window, or text cut off inside its own box. */
const faults = (page: Page) => page.evaluate(() => {
  const w = document.documentElement.clientWidth, out: string[] = [], name = (e: Element) => `${e.tagName.toLowerCase()}.${e.getAttribute('class') ?? ''} "${(e.textContent ?? '').trim().slice(0, 30)}"`
  if (document.documentElement.scrollWidth > w) out.push(`the page scrolls sideways: ${document.documentElement.scrollWidth} > ${w}`)
  for (const e of document.querySelectorAll<HTMLElement>('body *')) {
    const s = getComputedStyle(e), r = e.getBoundingClientRect()
    if (!r.width || !r.height || s.visibility === 'hidden' || e.closest('.sr, .skip, .cm-editor, svg, .defs, .veil') || (e as HTMLElement).className === 'sr') continue
    if ((r.right > w + 1 || r.left < -1) && !e.closest('pre')) out.push(`outside the window: ${name(e)}`)
    if (/hidden|clip/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1 && s.textOverflow !== 'ellipsis' && !e.closest('pre, .editor, input')) out.push(`cut off: ${name(e)}`)
  }
  // The label in the header is there in full.
  for (const e of document.querySelectorAll<HTMLElement>('.top .here')) if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1 || getComputedStyle(e).textOverflow === 'ellipsis') out.push(`header label cut: ${name(e)}`)
  // Buttons and links that lie on top of each other.
  const hot = [...document.querySelectorAll<HTMLElement>('main a, main button, main input, header a')].filter((e) => e.offsetParent && !e.closest('.sr, .cm-editor, [role=dialog]') && !e.classList.contains('sr')).map((e) => ({ e, r: e.getBoundingClientRect() }))
  for (let i = 0; i < hot.length; i++) for (let j = i + 1; j < hot.length; j++) { const a = hot[i]!, b = hot[j]!; if (a.e.contains(b.e) || b.e.contains(a.e)) continue; if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 2 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 2) out.push(`overlap: ${name(a.e)} and ${name(b.e)}`) }
  return [...new Set(out)].slice(0, 6)
})
for (const [name, open] of Object.entries(STATES)) test(`${name}: fits every width, and passes axe`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await open(page); await page.evaluate(() => document.fonts.ready)
  const found: Record<string, unknown> = {}
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 }); await page.waitForTimeout(80)
    const f = await faults(page); if (f.length) found[width] = f
    if (width === 390 || width === 1440) { const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze(); if (violations.length) found[`axe ${width}`] = violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} ${(n.any[0]?.message ?? '').slice(0, 140)}`).join(' | ')}`) }
  }
  expect(found).toEqual({})
})
