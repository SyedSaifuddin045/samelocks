import { describe, expect, it } from 'vitest'
import { checkPostgres, checkProject, checkSupabase, check, pick, quickCheck, testChange, type Ask, type SqlFile } from '../src/index.ts'
import { sample } from './helpers.ts'

const crew = sample('crewboard').sql
const change = (sql: string | string[], files: SqlFile[] = crew, more: Partial<Ask> = {}) => quickCheck({ check: 'change', kind: 'supabase', files, change: [sql].flat().map((s, i) => ({ path: `a${i}.sql`, sql: s })), ...more }).then((r) => r.answer)
const lines = (a: { what: string; who?: string }[]) => a.map((x) => `${x.what}|${x.who ?? ''}`)

describe.concurrent('one answer for agents', () => {
  it('says the same as the full check of each sample', async () => {
    for (const n of ['crewboard', 'team-roles', 'chat']) {
      const { sql } = sample(n), [full, short, r] = await Promise.all([check(sql), checkSupabase(sql), quickCheck({ check: 'today', kind: 'supabase', files: sql })])
      expect(short.today).toEqual(full.today); expect(short.grid).toEqual(full.source)
      expect(r.answer.problems.map((x) => x.what)).toEqual(full.today.things.filter((t) => ['unlocked', 'promotable'].includes(t.level)).map((t) => t.name))
      expect(r.answer.problems.map((x) => x.fix)).toEqual(full.translation.proposals.map((p) => p.original))
      expect(r.answer.private).toEqual(full.today.things.filter((t) => t.level === 'private').map((t) => t.name))
    }
  }, 60_000)
  it('offers a fix that closes the problem', async () => {
    const { answer } = await quickCheck({ check: 'today', kind: 'supabase', files: crew }); expect(answer.status).toBe('problems')
    const after = await quickCheck({ check: 'today', kind: 'supabase', files: [...crew, { path: 'supabase/migrations/99999999999999_fix.sql', sql: answer.problems[0]!.fix! }] })
    expect([after.answer.status, after.answer.problems]).toEqual(['review', []]); expect(after.answer.private).toContain('invoices')
  }, 60_000)
  it('tests a change against exactly what the project is before and after', async () => {
    for (const n of ['crewboard', 'team-roles', 'chat']) {
      const sql = [...sample(n).sql].sort((a, b) => (a.path < b.path ? -1 : 1)), rest = sql.length > 1 ? sql.slice(0, -1) : sql, last = sql.length > 1 ? sql.at(-1)! : { path: 'z.sql', sql: 'create table public.zz (id int primary key);' }
      const [r, was, is] = await Promise.all([testChange({ translation: { files: rest, userIds: {}, callables: [], supabase: true }, change: [last] }), checkSupabase(rest), checkSupabase([...rest, last])])
      expect(r.outcome).not.toBe('failed'); expect(r.before).toEqual(was.grid); expect(r.after).toEqual(is.grid)
    }
  }, 90_000)

  it.each([
    ['a careless rule', 'create policy x on public.jobs for select to authenticated using (true);', 'problems', ['jobs|any signed-in user']],
    ['a rule for signed-out visitors', 'create policy x on public.jobs for select to anon using (true);', 'problems', ['jobs|anyone, even signed out']],
    ['a new table left open', 'create table public.zz (id int primary key, user_id uuid references auth.users(id));', 'problems', ['zz|anyone, even signed out']],
    ['a new open table with no key to test it by', 'create table public.zz (note text);', 'incomplete', []],
    ['a harmless index', 'create index on public.jobs (status);', 'clear', []],
    ['a broken rule', 'create policy x on public.nope for select using (true);', 'failed', []],
    ['nothing but a comment', '-- soon', 'failed', []],
    ['rules for stored files', 'create policy s on storage.objects for select using (true);', 'incomplete', []],
    ['another role left in place', 'set role anon;', 'clear', []],
  ])('judges %s', async (_, sql, status, problems) => { const a = await change(sql); expect([a.status, lines(a.problems)]).toEqual([status, problems]); expect(a.complete).toBe(!['failed', 'incomplete'].includes(status)); if (!a.complete) expect(a.next).toContain('Do not tell the user this passed') }, 30_000)
  // Each of these looked like a problem when the files were judged one by one.
  it.each([
    ['a table made in one file and locked in the next', ['create table public.a (id int primary key, user_id uuid references auth.users(id));', 'alter table public.a enable row level security; create policy p on public.a for all using (auth.uid() = user_id);'], 'clear'],
    ['a table locked first, with its rule in the next file', ['create table public.a (id int primary key, user_id uuid references auth.users(id)); alter table public.a enable row level security;', 'create policy p on public.a for all using (auth.uid() = user_id);'], 'clear'],
    ['a mistake in one file, put right in the next', ['create policy x on public.jobs for select using (true);', 'drop policy x on public.jobs;'], 'clear'],
    ['a lock taken off in the last file', ['create index on public.jobs (status);', 'alter table public.jobs disable row level security;'], 'problems'],
  ])('judges several files by where they end up: %s', async (_, sql, status) => expect((await change(sql)).status).toBe(status), 30_000)
  it('asks, and does not alarm, when owners gain something on their own rows', async () => {
    const a = await change('create policy d on public.profiles for delete using (auth.uid() = id);')
    expect([a.status, a.problems, lines(a.review)]).toEqual(['review', [], ['profiles|the owner']])
  }, 30_000)
  it('runs the new migration last, whatever it is called, and once', async () => {
    const saved = crew.at(-1)!, early = { path: 'supabase/migrations/00000000000000_early.sql', sql: 'create policy x on public.jobs for select to authenticated using (true);' }
    const [a, b] = await Promise.all([quickCheck({ check: 'change', kind: 'supabase', files: crew, change: [early] }), quickCheck({ check: 'change', kind: 'supabase', files: crew, change: [saved] })])
    expect(a.answer.status).toBe('problems'); expect(b.answer.status).not.toBe('failed'); expect(b.answer.errors).toEqual([])
  }, 30_000)
  it('names the right file and line in an error', async () => {
    const a = await change(['select 1;', 'select 1;\n\ncreate policy x on public.nope for select using (true);']); expect(a.errors).toMatchObject([{ file: 'a1.sql', line: 3 }]); expect(JSON.stringify(a)).not.toContain('\uffff')
  }, 30_000)

  const T = 'create table notes (id int primary key, user_id text not null, body text); alter table notes enable row level security;', OWN = `create policy own on notes using (user_id = current_setting('app.user_id', true));`
  it('works for Amplify and plain Postgres projects too', async () => {
    const amplify = [{ path: 'migrations/20270101000000_a.sql', sql: `create table public.notes (id int primary key, user_id text not null references auth."user"(id)); create policy own on public.notes for all to authenticated using ((select auth.uid()) = user_id); grant select, insert on public.notes to authenticated;` }], open = 'alter table public.notes disable row level security;'
    const [a, ab, p, pb, pr, full, fp] = await Promise.all([quickCheck({ check: 'today', kind: 'amplify', files: amplify }), change(open, amplify, { kind: 'amplify' }), quickCheck({ check: 'today', kind: 'postgres', files: [{ path: 's.sql', sql: T + OWN }] }), change('create policy all_ on notes using (true);', [{ path: 's.sql', sql: T + OWN }], { kind: 'postgres' }),
      quickCheck({ check: 'today', kind: 'postgres', connectsAs: 'web', files: [{ path: 's.sql', sql: `create role web; ${T} ${OWN} alter table notes force row level security; grant all on notes to web;` }] }), checkProject(amplify), checkPostgres([{ path: 's.sql', sql: T + OWN }])])
    expect([a.answer.status, a.answer.private]).toEqual(['clear', ['notes']]); expect(a.shared).toMatchObject({ things: [{ level: full.today.things[0]!.level }] }); expect(ab.status).toBe('problems')
    // It cannot know the role, so it asks for it instead of passing.
    expect(p.answer.status).toBe('review'); expect(p.answer.questions.join()).toContain('Which database role'); expect(p.answer.review.length).toBeGreaterThanOrEqual(fp.warnings.length); expect(pb.status).toBe('problems'); expect([pr.answer.status, pr.answer.questions]).toEqual(['clear', []])
  }, 60_000)
  it('never passes what it could not test', async () => {
    const none = await quickCheck({ check: 'today', kind: 'postgres', files: [{ path: 's.sql', sql: 'create table t (id int);' }] }), nothing = await quickCheck({ check: 'today', kind: 'supabase', files: [{ path: '1.sql', sql: 'select 1;' }] }), broken = await quickCheck({ check: 'today', kind: 'supabase', files: [...crew, { path: 'supabase/migrations/9.sql', sql: 'alter table public.nope add x int;' }].filter((f) => !/invoices/.test(f.path)) })
    expect([none, nothing, broken].map((r) => [r.answer.status, r.answer.complete])).toEqual([['incomplete', false], ['incomplete', false], ['incomplete', false]]); expect(none.answer.summary).toContain('no access rules')
  }, 30_000)
  it('does not call a project clear when one statement did not run', async () => {
    const locked = 'create table public.notes (id int primary key, user_id uuid references auth.users(id), body text); alter table public.notes enable row level security; create policy p on public.notes for all using (auth.uid() = user_id);'
    const run = (more: string) => quickCheck({ check: 'today', kind: 'supabase', files: [{ path: '1.sql', sql: locked + more }] }).then((r) => [r.answer.status, r.answer.complete, r.answer.errors.length])
    expect(await run('')).toEqual(['clear', true, 0]); expect(await run(' create index on public.missing (x);')).toEqual(['incomplete', false, 1])
  }, 30_000)
  it('does not depend on how fast the test rows are added', async () => {
    // Messages are added first and members last, with tables in between to take up time.
    const between = Array.from({ length: 30 }, (_, i) => `create table public.b${i} (id int primary key, user_id uuid references auth.users(id));`).join(' ')
    const sql = `create table public.z_members (user_id uuid primary key references auth.users(id), joined_at timestamptz not null default now()); create table public.a_messages (id int primary key, user_id uuid references auth.users(id), created_at timestamptz not null default now()); ${between}
      alter table public.z_members enable row level security; create policy m on public.z_members for select using (user_id = auth.uid());
      alter table public.a_messages enable row level security; create policy a on public.a_messages for select using (user_id = auth.uid() and created_at >= (select joined_at from public.z_members z where z.user_id = auth.uid()));`
    expect((await checkSupabase([{ path: '1.sql', sql }])).grid['a_messages.select.owner']?.result).toBe('allow')
  }, 30_000)
  it('saves names and results only', async () => {
    const { shared } = await quickCheck({ check: 'today', kind: 'supabase', files: crew }), text = JSON.stringify(shared)
    expect(text).not.toMatch(/create |policy|using|auth\./i); expect(Object.keys(shared).sort()).toEqual(['cells', 'check', 'complete', 'kind', 'status', 'things', 'version'])
  }, 30_000)
  it('says when a move is safe but the original was already open', async () => {
    const { sql, code } = sample('crewboard'), r = await quickCheck({ check: 'move', kind: 'supabase', files: sql, code, bundle: 'Crew' })
    expect(r.answer.status).toBe('problems'); expect(r.answer.summary).toMatch(/lets nobody new in: 63 .* already open in the original: invoices/); expect(r.files!.some((f) => f.path === 'amplify.jsonc')).toBe(true)
  }, 30_000)
})

describe('finding a project in files', () => {
  it('gives the same answer for a folder as for a repo', () => {
    const f = (path: string, text = '') => ({ path, text })
    expect(pick([f('supabase/migrations/1.sql', 'x'), f('.env', 'S'), f('node_modules/a.js'), f('src/a.ts')])).toMatchObject({ sql: [{ path: 'supabase/migrations/1.sql', sql: 'x' }], code: [{ path: 'src/a.ts' }], amplify: null, postgres: null })
    expect(() => pick([f('src/a.ts')])).toThrow(/not in the repo/); expect(() => pick(Array.from({ length: 12 }, (_, i) => f(`src/${i}.ts`, 'x'.repeat(400e3))))).toThrow(/too large/)
  })
})
