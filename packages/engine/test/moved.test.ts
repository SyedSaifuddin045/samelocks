import { strFromU8, unzipSync } from 'fflate'
import { beforeAll, describe, expect, it } from 'vitest'
import { bundleFiles, readMove, run, testChange, testChanges, zip, type ChangeReport, type FullReport, type Later } from '../src/index.ts'
import { sample } from './helpers.ts'

type File = { path: string; text: string }
const apps: Record<string, { report: FullReport; files: File[] }> = {}
beforeAll(async () => {
  await Promise.all(['crewboard', 'team-roles', 'chat'].map(async (n) => {
    const report = await run({ ...sample(n), acceptOwnerPolicies: ['invoices'] })
    // Through a real zip, as a person would get it.
    apps[n] = { report, files: Object.entries(unzipSync(zip(await bundleFiles(n, report)))).map(([path, b]) => ({ path, text: strFromU8(b) })) }
  }))
}, 60_000)
const ready = (l: Later) => { if (l.status !== 'ready') throw new Error(`${l.status} ${'paths' in l ? l.paths : ''}`); return l }
const add = (n: string, ...sql: string[]): File[] => [...apps[n]!.files, ...sql.map((text, i) => ({ path: `migrations/2027010${i + 1}000000_new.sql`, text }))]
const edit = (n: string, change: (move: any) => void): File[] => apps[n]!.files.map((f) => { if (f.path !== 'samelocks.json') return f; const move = JSON.parse(f.text); change(move); return { ...f, text: JSON.stringify(move) } })
const same = ({ userIds: _, callables: __, ...r }: ChangeReport) => r

describe('coming back after the move', () => {
  it.each([
    ['crewboard', 'create policy everyone on public.jobs for select to anon using (true); grant select on public.jobs to anon;', 'opens'],
    ['crewboard', 'create index on public.jobs (user_id);', 'clear'],
    ['team-roles', 'grant execute on function public.has_role(text, app_role) to anon;', undefined],
    ['team-roles', `create policy x on public.projects for select to authenticated using (name = 'x');`, 'review'],
    ['chat', 'create table public.pins (id uuid primary key default gen_random_uuid(), user_id text not null references auth."user"(id)); alter table public.pins disable row level security; grant select on public.pins to anon;', 'opens'],
    ['chat', 'create tabel oops (', 'failed'],
  ])('%s: the same answer as testing right after the move (%#)', async (name, sql, outcome) => {
    const direct = await testChange({ translation: apps[name]!.report.translation, change: sql, path: 'migrations/20270101000000_new.sql' })
    const { base, later } = ready(await readMove(add(name, sql)))
    const [back, ...rest] = await testChanges(base, later)
    expect(rest).toEqual([]); expect(back!.path).toBe('migrations/20270101000000_new.sql'); expect(same(back!.report)).toEqual(same(direct))
    if (outcome) expect(back!.report.outcome).toBe(outcome)
  }, 40_000)

  it('understands a table added by the migration before', async () => {
    const { base, later } = ready(await readMove(add('crewboard',
      `create table public.quotes (id uuid primary key default gen_random_uuid(), user_id text not null, amount int);
       create policy own on public.quotes for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id); grant select, insert, update, delete on public.quotes to authenticated;
       create function public.total(_user_id text) returns bigint language sql stable security definer set search_path = public as $$ select count(*) from quotes where user_id = _user_id $$;`,
      `create policy everyone on public.quotes for select to authenticated using (true); grant execute on function public.total(text) to authenticated;`)))
    const cells: string[] = [], [one, two] = await testChanges(base, later, (path, side, key) => cells.push(`${path} ${side} ${key}`))
    expect(one!.report.userIds['quotes.user_id']).toBeDefined(); expect(one!.report.callables.map((c) => c.name)).toContain('total')
    expect(one!.report.outcome).not.toBe('failed')
    // Judged against the first new migration: its table existed by then, so letting others in is "looser", not "new".
    expect(two!.report.outcome).toBe('opens')
    expect(two!.report.verdicts).toMatchObject({ 'quotes.select.other': 'looser', 'quotes.select.owner': 'same', 'quotes.update.other': 'same', 'total.call.other': 'looser' })
    expect(cells).toContain('migrations/20270102000000_new.sql after quotes.select.other')
  }, 40_000)

  it('stops at the first that fails, and passes over one with only a comment', async () => {
    const { base, later } = ready(await readMove(add('crewboard', '-- nothing yet', 'select * from nowhere;', 'select 1;')))
    const all = await testChanges(base, later)
    expect(all.map((x) => x.report.outcome)).toEqual(['clear', 'failed']); expect(all[1]!.report.errors[0]!.file).toBe(all[1]!.path)
  }, 40_000)
  it('is ready with nothing to test when nothing was added', async () => {
    const r = ready(await readMove(apps.chat!.files)); expect(r.later).toEqual([]); expect(await testChanges(r.base, r.later)).toEqual([])
    expect(r.base).toEqual({ files: apps.chat!.report.translation.files, userIds: apps.chat!.report.translation.userIds, callables: apps.chat!.report.translation.callables })
  })
  it('survives Windows line endings, a folder name in front, and other files', async () => {
    const files = add('crewboard', 'select 1;').map((f) => ({ path: `my-app/${f.path}`, text: f.text.replaceAll('\n', '\r\n') }))
    const r = ready(await readMove([...files, { path: 'my-app/supabase/migrations/1.sql', text: 'x' }, { path: 'my-app/node_modules/a/samelocks.json', text: '{}' }, { path: 'my-app/migrations/old/1.sql', text: 'x' }]))
    expect(r.later.map((f) => f.path)).toEqual(['migrations/20270101000000_new.sql'])
  })

  it('reads back an app whose own SQL has Windows line endings', async () => {
    const report = await run({ sql: sample('crewboard').sql.map((f) => ({ ...f, sql: f.sql.replaceAll('\n', '\r\n') })) }), files = await bundleFiles('x', report)
    expect(report.translation.files[0]!.sql).toContain('\r\n'); expect((await readMove(files)).status).toBe('ready')
    expect((await readMove(files.map((f) => ({ ...f, text: f.text.replaceAll('\r\n', '\n') })))).status).toBe('ready')
  }, 40_000)

  it('says when there is no file', async () => { expect(await readMove(apps.crewboard!.files.filter((f) => f.path !== 'samelocks.json'))).toEqual({ status: 'no-file' }); expect(await readMove([])).toEqual({ status: 'no-file' }) })
  it('says when one of ours was changed, removed, or would run later', async () => {
    const files = apps.crewboard!.files, p = 'migrations/20261101090000_init.sql'
    expect(await readMove(files.map((f) => (f.path === p ? { ...f, text: `${f.text} ` } : f)))).toEqual({ status: 'edited', paths: [p] })
    expect(await readMove(files.filter((f) => f.path !== p))).toEqual({ status: 'edited', paths: [p] })
    const early = 'migrations/20261102000000_between.sql'
    expect(await readMove([...files, { path: early, text: 'select 1;' }])).toEqual({ status: 'edited', paths: [early] })
  })
  it('refuses a file of the wrong shape', async () => {
    const bad: ((m: any) => void)[] = [
      (m) => { m.version = 2 }, (m) => { m.version = '1' }, (m) => { m.migrations = [] }, (m) => { m.migrations = {} }, (m) => { m.migrations.reverse() }, (m) => { m.migrations.push(m.migrations.at(-1)) },
      (m) => { m.migrations[0].path = '../../etc/passwd' }, (m) => { m.migrations[0].path = 'migrations/a/../b.sql' }, (m) => { m.migrations[0].sha256 = 'x' }, (m) => { m.migrations[0] = null },
      (m) => { m.userIds = [] }, (m) => { m.userIds['jobs.user_id'] = true }, (m) => { m.userIds.nodot = 'traced' }, (m) => { m.userIds[`t.${'x'.repeat(500)}`] = 'traced' },
      (m) => { m.callables = null }, (m) => { m.callables[0].name = 7 }, (m) => { m.callables[0].args = 'x' }, (m) => { m.callables[0].args[0].column = 5 }, (m) => { m.callables[0].args[0].userId = 'yes' },
      (m) => { m.callables = Array(5001).fill(m.callables[0]) }, (m) => { m.callables[0].args = Array(101).fill(m.callables[0].args[0]) },
    ]
    for (const [i, change] of bad.entries()) expect(await readMove(edit('crewboard', change)), String(i)).toEqual({ status: 'bad-file' })
    for (const text of ['', 'null', '[]', '{', '"x"', `{"version":1,"pad":"${'x'.repeat(2.1e6)}"}`]) expect(await readMove([{ path: 'samelocks.json', text }])).toEqual({ status: 'bad-file' })
  })
  it('never lets a name in the file reach the database as SQL', async () => {
    const evil = `x"; drop table public.jobs; --`, quote = `x'; drop table public.jobs; --`
    const files = edit('crewboard', (m) => {
      m.userIds[`jobs.${evil}`] = 'traced'; m.userIds[`${quote}.${evil}`] = 'by name'; Object.defineProperty(m.userIds, '__proto__.polluted', { value: 'traced', enumerable: true })
      m.callables.push({ name: evil, args: [] }, { name: quote, args: [{ name: evil, column: `${evil}.${quote}`, userId: true }] })
      m.callables[0].args[0] = { name: evil, column: `jobs.${evil}`, userId: false }
    })
    const { base, later } = ready(await readMove([...files, { path: 'migrations/20270101000000_new.sql', text: 'create index on public.jobs (user_id);' }]))
    const [r] = await testChanges(base, later)
    expect(r!.report.errors).toEqual([]); expect(r!.report.after['jobs.select.owner']!.result).toBe('allow'); expect(Object.keys(r!.report.after).some((k) => k.includes('drop table'))).toBe(false)
    expect(({} as any).polluted).toBeUndefined()
  }, 40_000)
  it('still tries a function the file leaves out', async () => {
    const { base, later } = ready(await readMove([...edit('crewboard', (m) => { m.callables = [] }), { path: 'migrations/20270101000000_new.sql', text: 'select 1;' }]))
    expect(Object.keys((await testChanges(base, later))[0]!.report.verdicts)).toContain('owns_job.call.stranger')
  }, 40_000)
  it('holds no SQL, code or app name, and the guide says to keep it', () => {
    const text = (p: string) => apps['team-roles']!.files.find((f) => f.path === p)!.text, saved = JSON.parse(text('samelocks.json'))
    expect(Object.keys(saved)).toEqual(['version', 'migrations', 'userIds', 'callables']); expect(text('samelocks.json')).not.toMatch(/create |select |team-roles/i); expect(text('GUIDE.md')).toContain('samelocks.json')
  })
})
