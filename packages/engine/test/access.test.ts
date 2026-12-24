import { beforeAll, describe, expect, it } from 'vitest'
import { bundleFiles, check, run, type Report } from '../src/index.ts'
import { sample } from './helpers.ts'

const apps: Record<string, Report> = {}
beforeAll(async () => { for (const n of ['crewboard', 'team-roles', 'chat']) apps[n] = await check(sample(n).sql, { acceptOwnerPolicies: ['invoices'] }) }, 60_000)
const levels = (r: Report) => Object.fromEntries(r.today.things.map((t) => [t.name, t.level]))
const app = (sql: string) => check([{ path: '1.sql', sql }])
const T = `create table public.t (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), is_public boolean default false, status text default 'draft'); alter table public.t enable row level security;`

describe('who can get in today, worked out by hand', () => {
  it('finds the open table and nothing else wrong in Crewboard', () => {
    expect(levels(apps.crewboard!)).toEqual({ invoices: 'unlocked', owns_job: 'public', job_notes: 'conditional', clients: 'private', jobs: 'private', profiles: 'private' })
    expect(apps.crewboard!.today.things[0]).toMatchObject({ name: 'invoices', stranger: ['read', 'add', 'change', 'delete'] })
  })
  it('team roles and chat', () => {
    expect(levels(apps['team-roles']!)).toEqual({ has_role: 'public', is_member: 'public', profiles: 'shared', project_members: 'conditional', projects: 'conditional', user_roles: 'conditional', project_names: 'conditional', project_count: 'private' })
    expect(levels(apps.chat!)).toEqual({ messages: 'shared', profiles: 'shared', rooms: 'shared' })
  })
  it.each([
    ['a flag on the row', `create policy p on public.t for select using (is_public or auth.uid() = user_id);`, 'conditional'],
    ['a value on the row', `create policy p on public.t for select using (status = 'live');`, 'conditional'],
    ['an owner rule with a flag', `create policy p on public.t for select using (is_public and auth.uid() = user_id);`, 'private'],
    ['casts and a wrapped call', `create policy p on public.t for select using ((select auth.uid())::text = user_id::text);`, 'private'],
    ['not the owner', `create policy p on public.t for select using (auth.uid() <> user_id);`, 'shared'],
    ['everyone', `create policy p on public.t for select using (true);`, 'public'],
    ['a rule made in a loop', `do $$ declare n text; begin foreach n in array array['t'] loop execute format('create policy p on public.%I for select using (is_public)', n); end loop; end $$;`, 'conditional'],
    ['no rule', '', 'private'],
    ['a rule nobody has permission to use', `create policy p on public.t for select using (is_public); revoke all on public.t from anon, authenticated;`, 'private'],
    ['a free hand on new rows', `create policy p on public.t for update using (auth.uid() = user_id) with check (true);`, 'conditional'],
  ])('%s', async (_, rule, level) => { expect(levels(await app(T + rule)).t).toBe(level) }, 20_000)
  it('counts the people named on a row', async () => {
    const two = `${T} alter table public.t add column reviewer_id uuid references auth.users(id);`
    const rule = (who: string) => `create policy ${who} on public.t for select using (auth.uid() = ${who});`
    expect(levels(await app(two + rule('user_id'))).t).toBe('private')
    expect((await app(two + rule('user_id') + rule('reviewer_id'))).today.things[0]).toMatchObject({ level: 'conditional', why: expect.stringContaining('user_id and reviewer_id') })
    expect(levels(await app(`${two} create policy p on public.t for select using (auth.uid() = user_id or auth.uid() = reviewer_id);`)).t).toBe('conditional')
  }, 30_000)
  it('sees through an update rule with no condition, which our probe cannot reach', async () => {
    expect(levels(await app(`${T} create policy a on public.t for select using (auth.uid() = user_id); create policy b on public.t for update;`)).t).toBe('conditional')
  }, 20_000)
  it('calls nothing private when some SQL did not load', async () => {
    const r = await app(`${T} create policy p on public.t for select using (nonsense(id));`)
    expect(r.today.complete).toBe(false); expect(levels(r).t).toBe('unknown')
  }, 20_000)
  it('is reported before the translated database is attacked, and goes in the download', async () => {
    const seen: string[] = [], input = sample('crewboard'), r = await run(input, (p) => seen.push(p.stage === 'cell' ? p.side : p.stage))
    expect(seen.lastIndexOf('source')).toBeLessThan(seen.indexOf('today')); expect(seen.indexOf('today')).toBeLessThan(seen.indexOf('target'))
    expect((await bundleFiles('x', r)).find((f) => f.path === 'ACCESS-CHECK.md')!.text).toContain('| invoices | table | Access rules were never turned on.')
  }, 40_000)
})
