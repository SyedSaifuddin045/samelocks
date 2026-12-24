import { gzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { loadTarget, compare } from '@samelocks/engine'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { fetchRepo, parseUrl, probeRoutes, readReceipt, receiptRoutes, type ProbeResult, type ProbeState, type Receipt, type Rpc } from '../src/index.ts'

function tar(files: Record<string, string>, sha = 'a'.repeat(40)) {
  const block = (name: string, body: string, type = '0') => {
    const h = Buffer.alloc(512), data = Buffer.from(body); h.write(name.slice(0, 100)); h.write(data.length.toString(8).padStart(11, '0'), 124); h.write(type, 156)
    return Buffer.concat([h, data, Buffer.alloc((512 - (data.length % 512)) % 512)])
  }
  const long = (p: string) => { const line = ` path=${p}\n`; let n = line.length + 2; while (`${n}${line}`.length !== n) n++; return `${n}${line}` }
  return gzipSync(Buffer.concat([block('pax', `52 comment=${sha}\n`, 'g'), ...Object.entries(files).flatMap(([p, b]) => { const full = `repo-main/${p}`; return full.length > 100 ? [block('pax', long(full), 'x'), block(full, b)] : [block(full, b)] }), Buffer.alloc(1024)]))
}
const serve = (body: Buffer | null, status = 200) => (async () => new Response(body && new Uint8Array(body), { status })) as unknown as typeof fetch
const M = 'supabase/migrations/1_a.sql'
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => e.code)

describe('reading a repo', () => {
  it('accepts GitHub addresses only', () => {
    expect(parseUrl('github.com/a/b.git')).toEqual({ owner: 'a', name: 'b', ref: 'HEAD' }); expect(parseUrl('https://github.com/a/b/tree/feat/x').ref).toBe('feat/x')
    for (const bad of ['https://evil.com/a/b', 'https://github.com.evil.com/a/b', 'http://169.254.169.254/latest/meta-data', 'https://github.com/a', 'https://github.com/a/..', 'https://github.com@evil.com/a/b', '']) expect(() => parseUrl(bad), bad).toThrow()
  })
  it('keeps only what the engine reads, and never .env files', async () => {
    const deep = `src/${'folder/'.repeat(14)}Page.tsx`
    const r = await fetchRepo('github.com/a/b', serve(tar({ [M]: 'select 1', 'src/ü.tsx': 'é', [deep]: 'deep', '.env': 'SECRET=1', '.env.local.js': 'x', 'node_modules/x/i.js': 'x', 'logo.png': 'x', 'package.json': '{}' })))
    expect(r.sql).toEqual([{ path: M, sql: 'select 1' }]); expect(r.code.map((f) => f.path).sort()).toEqual(['package.json', deep, 'src/ü.tsx'].sort()); expect(r.commit).toBe('a'.repeat(40))
  })
  it('picks the app with the most migrations in a shared repo', async () => {
    const r = await fetchRepo('github.com/a/b', serve(tar({ [`apps/one/${M}`]: '1', [`apps/two/${M}`]: '2', 'apps/two/supabase/migrations/2_b.sql': '3', 'apps/two/src/a.ts': '' })))
    expect(r.root).toBe('apps/two/'); expect(r.sql).toHaveLength(2); expect(r.code.map((f) => f.path)).toEqual(['src/a.ts'])
  })
  it('gives a plain reason for each failure', async () => {
    expect(await code(fetchRepo('github.com/a/b', serve(null, 404)))).toBe('not_found')
    expect(await code(fetchRepo('github.com/a/b', serve(tar({ 'src/a.ts': '' }))))).toBe('no_migrations')
    expect(await code(fetchRepo('github.com/a/b', serve(Buffer.from('not a tarball'))))).toBe('unreadable')
    expect(await code(fetchRepo('github.com/a/b', (async () => { throw new Error('down') }) as unknown as typeof fetch))).toBe('github_down')
    // Our own limit ran out before GitHub sent anything, as happens with a very large repo.
    const limit = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort(new DOMException('Too long.', 'TimeoutError')))
    try { expect(await code(fetchRepo('github.com/a/b', (async (_: string, o: RequestInit) => { throw o.signal!.reason }) as unknown as typeof fetch))).toBe('too_slow') } finally { limit.mockRestore() }
    expect(await code(fetchRepo('github.com/a/b', serve(tar(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`src/${i}.ts`, 'x'.repeat(400e3)]))))))).toBe('too_large')
  })
  const L = 'samelocks.json', N = 'migrations/2_b.sql'
  it('brings back a moved project, with or without its old migrations', async () => {
    const both = await fetchRepo('github.com/a/b', serve(tar({ [M]: 'old', [L]: '{}', [N]: 'new', 'migrations/deep/3.sql': 'x', 'src/a.ts': '' })))
    expect(both.sql).toEqual([{ path: M, sql: 'old' }]); expect(both.moved!.sort((a, b) => (a.path < b.path ? -1 : 1))).toEqual([{ path: N, text: 'new' }, { path: L, text: '{}' }]); expect(both.code.map((f) => f.path)).toEqual(['src/a.ts'])
    const only = await fetchRepo('github.com/a/b', serve(tar({ [`apps/x/${L}`]: '{}', [`apps/x/${N}`]: 'new', [N]: 'not ours', [`apps/y/${N}`]: 'not ours', 'apps/x/src/a.ts': '' })))
    expect(only.sql).toEqual([]); expect(only.root).toBe('apps/x/'); expect(only.moved!.map((f) => [f.path, f.text]).sort()).toEqual([[N, 'new'], [L, '{}']]); expect(only.code.map((f) => f.path)).toEqual(['src/a.ts'])
    expect((await fetchRepo('github.com/a/b', serve(tar({ [M]: 'old', [N]: 'not ours' })))).moved).toBeNull()
  })
  it('reads any Amplify project, and only the migrations beside its settings', async () => {
    const r = await fetchRepo('github.com/a/b', serve(tar({ 'amplify.jsonc': '{}', [N]: 'new', 'migrations/deep/3.sql': 'x', 'db/migrations/1.sql': 'not it', 'src/a.ts': '' })))
    expect(r).toMatchObject({ root: '', sql: [], moved: null, amplify: [{ path: N, sql: 'new' }] }); expect(r.code.map((f) => f.path)).toEqual(['src/a.ts'])
    const inner = await fetchRepo('github.com/a/b', serve(tar({ 'amplify.jsonc': '{}', 'web/amplify.jsonc': '{}', [`web/${N}`]: 'new', [`old/${N}`]: 'not it' }))); expect([inner.root, inner.amplify]).toEqual(['web/', [{ path: N, sql: 'new' }]])
    const both = await fetchRepo('github.com/a/b', serve(tar({ [M]: 'old', 'amplify.jsonc': '{}', [L]: '{}', [N]: 'new' }))); expect([both.sql.length, both.moved!.length, both.amplify!.length]).toEqual([1, 2, 1])
    expect((await fetchRepo('github.com/a/b', serve(tar({ [M]: 'old', [N]: 'not Amplify' })))).amplify).toBeNull()
    expect(await code(fetchRepo('github.com/a/b', serve(tar({ 'amplify.jsonc': '{}', 'src/a.ts': '' }))))).toBe('no_database')
  })
  it('finds the SQL of any other Postgres app', async () => {
    const T = 'create table notes (id int);', R = 'alter table notes enable row level security; create policy "a b" on public.notes using (true);', get = (f: Record<string, string>) => fetchRepo('github.com/a/b', serve(tar(f)))
    const r = await get({ 'db/schema.sql': T, 'db/rls/rules.sql': R, 'db/seeds/big.sql': 'x', 'other/x.sql': T, 'drizzle/1.down.sql': 'x', 'src/a.ts': '' })
    expect(r).toMatchObject({ root: 'db/', sql: [], moved: null, amplify: null }); expect(r.postgres!.map((f) => f.path).sort()).toEqual(['rls/rules.sql', 'schema.sql']); expect(r.code.map((f) => f.path)).toEqual(['src/a.ts'])
    expect((await get({ 'prisma/migrations/1_a/migration.sql': T, 'prisma/migrations/2_b/migration.sql': R })).postgres!.map((f) => f.path)).toEqual(['1_a/migration.sql', '2_b/migration.sql'])
    expect((await get({ 'a/migrations/1.sql': T + R, 'b/schema.sql': T })).root).toBe('a/migrations/')
    expect((await get({ [M]: 'select 1', 'db/schema.sql': T + R })).postgres).toBeNull()
    expect(await code(get({ 'db/schema.sql': T }))).toBe('no_rules'); expect(await code(get({ 'db/schema.sql': 'create table `t` (id int auto_increment);' }))).toBe('not_postgres')
    // A Supabase app belongs in its migrations folder, and that message says how to put it there.
    expect(await code(get({ 'schema.sql': `${T}${R} alter table notes add u uuid references auth.users(id);` }))).toBe('no_migrations')
    expect(await code(get({ 'db/schema.sql': T + R, 'db/more.sql': 'x'.repeat(600e3) }))).toBe('too_large'); expect((await get({ 'db/schema.sql': T + R, 'dumps/more.sql': 'x'.repeat(600e3) })).root).toBe('db/')
  })
  it('is not put off by a large migrations folder that is not ours, but never hides a missing file of ours', async () => {
    const big = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`migrations/${i}.sql`, 'x'.repeat(400e3)]))
    expect((await fetchRepo('github.com/a/b', serve(tar({ [M]: 'old', ...big })))).moved).toBeNull()
    expect(await code(fetchRepo('github.com/a/b', serve(tar({ [M]: 'old', ...big, [L]: '{}' }))))).toBe('too_large')
    expect(await code(fetchRepo('github.com/a/b', serve(tar({ 'amplify.jsonc': '{}', [N]: 'x'.repeat(600e3) }))))).toBe('too_large')
    expect(await code(fetchRepo('github.com/a/b', serve(tar({ [L]: 'x'.repeat(600e3) }))))).toBe('too_large')
  })
  it('stops a zip bomb', async () => { expect(await code(fetchRepo('github.com/a/b', serve(gzipSync(Buffer.alloc(310e6)))))).toBe('too_large') }, 20_000)
})

const good = { source: { kind: 'sample', name: 'crewboard', commit: null }, cells: { 'jobs.select.owner': ['allow', 'allow', 'same'] }, checklist: { carried: 1, changed: 0, 'needs-you': 0, 'could-not-read': 0 }, passed: true }
describe('saved results', () => {
  it('refuses anything malformed, and drops extra fields', () => {
    expect(readReceipt({ ...good, note: '<script>' })).toEqual(good)
    const raised = { ...good, cells: { 'profiles.self-update.other': ['deny', 'deny', 'same'], 'profiles.self-insert.other': ['allow', 'deny', 'stricter'], 'profiles.self-signup.other': ['deny', 'deny', 'same'] } }
    expect(readReceipt(raised)).toEqual(raised)
    for (const bad of [null, [], {}, { ...good, source: { kind: 'repo', name: 'https://evil' } }, { ...good, cells: {} }, { ...good, cells: undefined, verdicts: { 'a.select.owner': 'same' } }, ...['same', ['allow', 'allow'], ['allow', 'allow', 'same', 'x'], ['allow', 'allow', 'fine'], ['yes', 'allow', 'same'], [['allow'], 'allow', 'same'], ['constructor', 'x', 'same']].map((c) => ({ ...good, cells: { 'a.select.owner': c } })), { ...good, cells: { '<b>.select.owner': ['deny', 'deny', 'same'] } }, { ...good, checklist: { ...good.checklist, carried: -1 } }]) expect(() => readReceipt(bad)).toThrow()
  })
  it('never records a pass that the grid contradicts', () => { for (const c of [['deny', 'allow', 'looser'], ['allow', 'allow', 'looser'], ['untested', 'deny', 'untested']]) expect((readReceipt({ ...good, cells: { 'a.select.owner': c } }) as Receipt).passed).toBe(false) })
  it('takes exactly the combinations compare() can give', () => {
    const results = ['allow', 'deny', 'untested'] as const, can = new Set<string>()
    for (const a of results) for (const b of results) for (const x of [0, 1, 2]) for (const y of [0, 1, 2]) can.add([a, b, compare({ k: { result: a, detail: '', ...(a === 'allow' && { seen: x + 1 }) } }, { k: { result: b, detail: '', ...(b === 'allow' && { seen: y + 1 }) } }).k].join())
    for (const a of results) for (const b of results) for (const v of ['same', 'stricter', 'looser', 'untested']) {
      let took = true; try { readReceipt({ ...good, cells: { 'a.select.owner': [a, b, v] } }) } catch { took = false }
      expect(took, `${a} ${b} ${v}`).toBe(can.has([a, b, v].join()))
    }
  })
  it('answers in plain words', async () => {
    const routes = receiptRoutes(async (name) => (name === 'save_receipt' ? false : null)), post = (body: string) => routes.POST(new Request('http://x/', { method: 'POST', body }))
    expect((await post(JSON.stringify(good))).status).toBe(429); expect((await post('{')).status).toBe(400); expect((await post('x'.repeat(3e5))).status).toBe(400)
    expect((await routes.GET(new Request('http://x/?id=../../etc'))).status).toBe(404)
  })
})

/** The site's own database file, loaded by the same rules Amplify applies, and called as the server. */
describe('the site database', () => {
  let w: Awaited<ReturnType<typeof loadTarget>>
  beforeAll(async () => { w = await loadTarget([{ path: 'migrations/1.sql', sql: readFileSync(new URL('../../../site/migrations/20261224090000_results.sql', import.meta.url), 'utf8') }]); expect(w.errors).toEqual([]) }, 30_000)
  afterAll(() => w.db.close())
  const as = async (role: string, name: string, args: Record<string, unknown> = {}) => {
    await w.db.exec(`set role ${role}`)
    try { return (await w.db.query<{ r: unknown }>(`select public.${name}(${Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, Object.values(args))).rows[0]!.r } finally { await w.db.exec('reset role') }
  }
  const rpc: Rpc = (name, args) => as('service_role', name, args)
  const result = { cells: {}, matched: 60, total: 60, ms: 5 } as ProbeResult, ok = async () => result
  const post = async (run = ok) => { const r = await probeRoutes(rpc, run).POST(new Request('http://x/')); expect(r.status).toBe(200); return (await r.json()) as ProbeState }
  const get = async () => (await (await probeRoutes(rpc, ok).GET(new Request('http://x/'))).json()) as ProbeState
  const age = (minutes: number) => w.db.exec(`update public.probe_runs set started_at = started_at - interval '${minutes} minutes'`)
  const soon = (s: ProbeState) => { const m = (Date.parse(s.next_at!) - Date.now()) / 60_000; return m > 9 && m <= 10.1 }

  it('goes through every state of the live check in one shape', async () => {
    expect(await get()).toEqual({ state: 'never', last: null, next_at: null })
    let seen!: ProbeState
    const first = await post(async () => { seen = await get(); return result })
    expect(seen).toMatchObject({ state: 'running', last: null }); expect(soon(seen)).toBe(true)
    expect(first).toMatchObject({ state: 'done', last: { result } }); expect(soon(first)).toBe(true)
    // Someone else asks during the wait: same answer, no new run, no error.
    expect(await post(async () => { throw new Error('must not run') })).toEqual(first)
    await age(9); expect((await get()).next_at).not.toBeNull()
    await age(2); expect(await get()).toEqual({ ...first, next_at: null })
    // A failure keeps the last good result and still uses up the ten minutes.
    const failed = await post(async () => { throw new Error('asleep') })
    expect(failed).toEqual({ state: 'failed', last: first.last, next_at: failed.next_at }); expect(soon(failed)).toBe(true)
    await age(11)
    // The server stopped partway: nothing was ever recorded.
    await rpc('claim_probe'); expect((await get()).state).toBe('running'); await age(1); expect((await get()).state).toBe('running'); await age(1.1); expect(await get()).toMatchObject({ state: 'failed', last: first.last })
    await age(9); expect(await post()).toMatchObject({ state: 'done' })
  })
  it('never starts two at once, and agrees with the countdown at every minute', async () => {
    await w.db.exec('delete from public.probe_runs'); expect(typeof (await rpc('claim_probe'))).toBe('number')
    for (let m = 0; m < 12; m++) { const { next_at } = await get(); const id = await rpc('claim_probe'); expect(id === null, `minute ${m}`).toBe(next_at !== null); if (id !== null) return expect(m).toBeGreaterThanOrEqual(10); await age(1) }
    expect.unreachable()
  })
  it('counts a run as failed even if saving its result breaks', async () => {
    await w.db.exec('delete from public.probe_runs'); let once = true
    const flaky: Rpc = (n, a) => { if (n === 'finish_probe' && once) { once = false; throw new Error('database blip') } return rpc(n, a) }
    expect((await (await probeRoutes(flaky, ok).POST(new Request('http://x/'))).json()).state).toBe('failed')
  })
  it('is closed to visitors and signed-in users', async () => {
    for (const role of ['anon', 'authenticated']) {
      for (const [f, a] of [['last_probe', {}], ['next_probe_at', {}], ['claim_probe', {}], ['finish_probe', { _id: 1, _result: null }], ['read_receipt', { _id: 'x' }], ['save_receipt', { _id: 'x', _payload: {} }]] as const) await expect(as(role, f, a), `${role} ${f}`).rejects.toMatchObject({ code: '42501' })
      for (const t of ['receipts', 'probe_runs']) { await w.db.exec(`set role ${role}`); await expect(w.db.query(`select * from public.${t}`)).rejects.toMatchObject({ code: '42501' }); await w.db.exec('reset role') }
    }
  })
  it('saves and returns 3,000 permissions with long names, and stops when a day is full', async () => {
    const letters = (n: number) => Array.from({ length: 150 }, (_, i) => String.fromCharCode(97 + ((n * 31 + i * (n % 23 + 1)) % 26))).join('').slice(6) + String(n).padStart(6, '0')
    const cells = Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`${letters(i)}.self-signup.stranger`, ['untested', 'untested', 'untested']])), body = JSON.stringify({ ...good, cells })
    const routes = receiptRoutes(rpc), saved = await routes.POST(new Request('http://x/', { method: 'POST', body }))
    expect([Object.keys(cells).length, saved.status]).toEqual([3000, 201])
    const back = await (await routes.GET(new Request(`http://x/?id=${(await saved.json()).id}`))).json(); expect(back.cells).toEqual(cells); expect(back.passed).toBe(false)
    await w.db.exec(`insert into public.receipts (id, payload) select lpad(i::text, 12, '0'), '{}' from generate_series(1, 499) i`)
    expect((await routes.POST(new Request('http://x/', { method: 'POST', body: JSON.stringify(good) }))).status).toBe(429)
  }, 30_000)
})
