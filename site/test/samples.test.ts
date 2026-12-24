import { beforeAll, describe, expect, it } from 'vitest'
import { check, run, testChange, type ChangeReport, type FullReport } from '@samelocks/engine'
import { readSample } from '../scripts/record.mts'
import chat from '../data/samples/chat.json' with { type: 'json' }
import crewboard from '../data/samples/crewboard.json' with { type: 'json' }
import roles from '../data/samples/team-roles.json' with { type: 'json' }
import plan from '../data/probe-plan.json' with { type: 'json' }
import recorded from '../data/recorded.json' with { type: 'json' }
import { TYPED, describe as say } from '../lib/change.ts'
import { compareFiles, compareSql } from '../lib/diff.ts'
import { fromGrids, tally } from '../lib/model.ts'
import { ABOUT } from '../lib/samples.ts'

const all = { crewboard, 'team-roles': roles, chat }
let base: FullReport
beforeAll(async () => { base = await run({ ...crewboard, acceptOwnerPolicies: [] }) })
describe('what the site says about its samples', () => {
  it.each(Object.keys(all) as (keyof typeof all)[])('%s: bundled as it is in the repo, and its counts are true', async (name) => {
    expect(await readSample(name)).toEqual(all[name])
    const r = await run({ ...all[name], acceptOwnerPolicies: [] }), n = tally(fromGrids(r.source, r.target, r.verdicts))
    expect(r.passed).toBe(true); expect(ABOUT[name].result).toContain(`${n.total} permissions`); expect(ABOUT[name].result.includes('all the same')).toBe(n.stricter === 0)
    const need = /(\d+) features need you/.exec(ABOUT[name].result); if (need) expect(r.checklist.counts['needs-you']).toBe(Number(need[1]))
  })
  it('the recorded result is what the engine still says', () => { expect(recorded.report.verdicts).toEqual(base.verdicts); expect(recorded.report.passed).toBe(true) })
  it('the live check expects what the engine expects', async () => {
    const r = await check(crewboard.sql, { acceptOwnerPolicies: ['invoices'] })
    expect(Object.keys(plan.expected)).toHaveLength(60); for (const [k, v] of Object.entries(plan.expected)) expect(r.target[k]?.result, k).toBe(v)
  })
  it('explains each edit to the SQL', () => { const f = compareFiles(crewboard.sql, base.translation, []); expect(f).toHaveLength(4); for (const x of f) for (const h of x.hunks) expect(h.why).toMatch(/\.$/) })
  it('says why each part was taken out, and never that it means the same', async () => {
    const hunks = compareFiles(chat.sql, (await run({ ...chat, acceptOwnerPolicies: [] })).translation).flatMap((f) => f.hunks), about = (sql: string) => hunks.filter((h) => h.before.text.includes(sql)).map((h) => h.why)
    for (const h of hunks) if (h.after.text.includes('[samelocks] removed')) expect(h.why).not.toMatch(/same meaning|same rule/)
    expect(about('create extension if not exists pg_cron')).toEqual([expect.stringMatching(/^Amplify has no pg_cron\. Run the job/)]); expect(about('cron.schedule')).toEqual([expect.stringMatching(/^Amplify has no pg_cron\./)])
    expect(about('supabase_realtime')).toEqual([expect.stringMatching(/^Amplify has no realtime\./)]); expect(about('storage.buckets')).toEqual([expect.stringMatching(/^Amplify has no storage schema\./)]); expect(about('Avatar upload')).toEqual([expect.stringMatching(/^Amplify has no storage schema\./)])
  })
  it('has a plain word for a part with no reason of its own', () => { expect(compareSql('select 1;\nselect 2;', 'select 1;\n-- [samelocks] removed: x\nselect 1;', []).map((h) => h.why)).toEqual(['This was removed.']); expect(compareSql('a\nb\nc', 'a\nc', []).map((h) => h.why)).toEqual(['This was removed.']) })
})

const CASES: Record<string, [sql: string, outcome: ChangeReport['outcome'], title: string]> = {
  opens: ['create policy "Anyone can read invoices"\n  on public.invoices for select to anon\n  using (true);\ngrant select on public.invoices to anon;', 'opens', 'This lets someone new in.'],
  review: [`create policy "Shared jobs" on public.jobs\n  for select to authenticated\n  using (status = 'done');`, 'review', 'Nobody new got in with our rows, but look at this.'],
  untested: ['create function public.jobs_between(_span tstzrange)\n  returns bigint\n  language sql stable security invoker\n  as $$ select count(*) from public.jobs $$;', 'untested', 'Part of this could not be tested.'],
  failed: ['begin;\ncreate index on public.jobs (title);\ncommit;', 'failed', 'This did not run, so nothing was compared.'],
  clear: ['create index on public.jobs (title);', 'clear', 'Everything was tested and nobody new got in.'],
  added: ['create table public.materials (\n  id uuid primary key default gen_random_uuid(),\n  user_id text not null,\n  name text not null\n);\nalter table public.materials enable row level security;\ncreate policy "Own materials" on public.materials\n  for all to authenticated\n  using ((select auth.uid()) = user_id)\n  with check ((select auth.uid()) = user_id);\ngrant select, insert, update, delete\n  on public.materials to authenticated;', 'clear', 'Everything was tested and nobody new got in.'],
}
describe('trying a change, in words', () => {
  const said = async (n: string) => { const r = await testChange({ translation: base.translation, change: CASES[n]![0] }); expect(r.outcome, n).toBe(CASES[n]![1]); const s = say(r); expect(s.title).toBe(CASES[n]![2]); return s }
  it('opens', async () => { const s = await said('opens'); expect(s).toMatchObject({ bad: true, lead: 'Do not run it unless you mean to open `invoices` to the public.', foot: 'The other 62 permissions are the same.' }); expect(s.rows).toEqual([{ before: 'deny', after: 'allow', verdict: 'looser', who: 'Stranger', does: 'read', thing: 'invoices', says: 'Looser. Shut before, opens with this change.' }]) })
  it('review', async () => { const s = await said('review'); expect(s.notes[0]).toMatchObject({ title: 'Rule "Shared jobs" on `jobs`' }); expect(s.foot).toBe('All 63 permissions are the same.') })
  it('untested', async () => { const s = await said('untested'); expect(s.lead).toBe('So we cannot say that nobody new gets in.'); expect(s.rows[0]).toMatchObject({ who: 'Everyone', does: 'call', thing: 'jobs_between' }); expect(s.rows[0]!.says).toMatch(/^New, and not tested\. .*tstzrange/); expect(s.foot).toBe('Check this function by hand. The 63 permissions that were there before are the same.') })
  it('failed', async () => { const s = await said('failed'); expect(s.notes).toEqual([{ title: 'Line 1, `begin`, and line 3, `commit`', text: 'Amplify already runs each migration as one transaction, and refuses begin and commit.' }]); expect(s.foot).toBe('Take out `begin` and `commit`, then test it again.') })
  it('clear', async () => { expect(await said('clear')).toMatchObject({ rows: [], notes: [], foot: 'All 63 permissions are the same with this change.' }) })
  it('added', async () => { const s = await said('added'); expect(s.lead).toMatch(/^This adds a table/); expect(s.rows.map((r) => [r.who, r.does, r.thing, r.says])).toEqual([['Stranger and another user', '', 'materials', 'New. Stays shut.'], ['Owner', '', 'materials', 'New. Opens.']]) })
  it('blames the app, not the change, when the app itself does not load', () => { const s = say({ outcome: 'failed', before: {}, after: {}, verdicts: {}, added: [], notes: [], errors: [{ file: 'migrations/1.sql', line: 2, statement: 'x', message: 'No.' }], userIds: {}, callables: [] }); expect(s.lead).toContain('The app itself did not load'); expect(TYPED).toBe('your change') })
})
