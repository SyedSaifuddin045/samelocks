import { gzipSync } from 'node:zlib'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { loadTarget, quickCheck, type Answer } from '@samelocks/engine'
import { CheckStopped, TookTooLong, checkApart } from '@samelocks/engine/node'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SOURCE } from '@samelocks/engine/node-source'
import { checkRoutes as routesWith, type CheckOptions } from '../src/check.ts'
import { budget, readReceipt, receiptRoutes, repoRouteWithin, type Rpc } from '../src/index.ts'

const SITE = new URL('../../../site/migrations/', import.meta.url)
let w: Awaited<ReturnType<typeof loadTarget>>
beforeAll(async () => { w = await loadTarget(readdirSync(SITE).sort().map((f) => ({ path: `migrations/${f}`, sql: readFileSync(new URL(f, SITE), 'utf8') }))); expect(w.errors).toEqual([]) }, 30_000)
afterAll(() => w.db.close())
beforeEach(async () => { await w.db.exec('delete from public.saved_checks; delete from public.receipts; delete from public.check_runs') })
let queue: Promise<unknown> = Promise.resolve()
/** The real database functions, called as the server's own role. One at a time, as one connection would. */
const as = (role: string): Rpc => (name, args = {}) => (queue = queue.catch(() => {}).then(async () => {
  await w.db.exec(`set role ${role}`)
  try { const k = Object.keys(args); return (await w.db.query<{ r: unknown }>(`select public.${name}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')}) as r`, Object.values(args))).rows[0]?.r ?? null } finally { await w.db.exec('reset role') }
}))
const rpc = as('service_role')

const OPEN = 'create table public.notes (id int primary key, user_id uuid references auth.users(id), secret_plan text);'
const FILES = [{ path: 'supabase/migrations/1_a.sql', sql: OPEN }]
const tar = (files: Record<string, string>, sha = 'a'.repeat(40)) => { const block = (name: string, body: string, type = '0') => { const h = Buffer.alloc(512), d = Buffer.from(body); h.write(name); h.write(d.length.toString(8).padStart(11, '0'), 124); h.write(type, 156); return Buffer.concat([h, d, Buffer.alloc((512 - (d.length % 512)) % 512)]) }; return new Uint8Array(gzipSync(Buffer.concat([block('pax', `52 comment=${sha}\n`, 'g'), ...Object.entries(files).map(([p, b]) => block(`r-main/${p}`, b)), Buffer.alloc(1024)]))) }
const github = (files: Record<string, string> = { 'supabase/migrations/1_a.sql': OPEN }, sha?: string) => (async () => new Response(tar(files, sha))) as unknown as typeof fetch
let visitor = 0
const checkRoutes = (r: Rpc, o: Partial<CheckOptions> = {}) => routesWith(r, { worker: SOURCE, cli: 'npx samelocks check .', ...o })
const ask = async (routes: ReturnType<typeof checkRoutes>, body: unknown, who = `v${visitor++}`) => { const r = await routes.POST(new Request('http://x/api/check', { method: 'POST', headers: { 'x-forwarded-for': who, host: 'locks.example' }, body: typeof body === 'string' ? body : JSON.stringify(body) })); return { code: r.status, headers: r.headers, body: await r.json() as Answer & { link: string | null; code: string; message: string; saved: boolean; link_note?: string; other_ways?: Record<string, string> } } }
/** The real check in this thread, for tests that are not about the thread. */
const here: NonNullable<CheckOptions['run']> = (a) => quickCheck(a)
const spent = async () => Number((await w.db.query<{ n: string }>('select coalesce(sum(cost_ms), 0) as n from public.check_runs')).rows[0]!.n)
const count = async (t: string) => Number((await w.db.query<{ n: string }>(`select count(*) as n from public.${t}`)).rows[0]!.n)

describe('asking for a check', () => {
  it('answers a repo with problems, a fix and a link that opens the same result', async () => {
    const { code, body } = await ask(checkRoutes(rpc, { fetch: github() }), { repo: 'github.com/a/b' })
    expect([code, body.status, body.problems[0]!.what]).toEqual([200, 'problems', 'notes']); expect(body.problems[0]!.fix).toContain('enable row level security'); expect(body.link).toMatch(/^https:\/\/locks\.example\/r\/[\w-]{12}$/)
    const saved = await (await receiptRoutes(rpc).GET(new Request(`http://x/?id=${body.link!.split('/').pop()}`))).json()
    expect(saved).toMatchObject({ version: 2, ranBy: 'server', status: 'problems', source: { kind: 'repo', name: 'a/b', commit: 'a'.repeat(40) }, things: [{ name: 'notes', level: 'unlocked' }] })
  }, 30_000)
  it('works for an agent that can only open an address', async () => {
    const routes = checkRoutes(rpc, { fetch: github(), run: here }), get = async (q: string) => { const r = await routes.GET(new Request(`http://x/api/check${q}`, { headers: { 'x-forwarded-for': `g${visitor++}` } })); return [r.status, await r.json()] as const }
    expect(await get('?repo=github.com/a/b')).toMatchObject([200, { status: 'problems' }]); expect(await get('?repo=github.com/a/b&share=false')).toMatchObject([200, { link: null }])
    expect(await get('')).toMatchObject([200, { status: { not_checked: expect.any(String) } }]); expect(await get('?repo=github.com/a/b&share=maybe')).toMatchObject([400, { status: 'not_checked' }]); expect(await count('check_runs')).toBe(2)
  }, 30_000)
  it('never checks the same version twice, and checks a new one', async () => {
    let runs = 0; const run: typeof here = (a, l) => { runs++; return here(a, l) }, first = checkRoutes(rpc, { fetch: github(), run })
    const a = await ask(first, { repo: 'github.com/a/b' }), b = await ask(checkRoutes(rpc, { fetch: github(), run }), { repo: 'https://github.com/A/b' })
    expect([runs, a.body.saved, b.body.saved]).toEqual([1, false, true]); expect({ ...b.body, saved: false }).toEqual(a.body)
    await ask(first, { repo: 'github.com/a/b', connectsAs: 'x' }); await ask(checkRoutes(rpc, { fetch: github(undefined, 'b'.repeat(40)), run }), { repo: 'github.com/a/b' }); expect(runs).toBe(3)
    await w.db.exec(`update public.saved_checks set created_at = now() - interval '8 days'`); await ask(first, { repo: 'github.com/a/b' }); expect(runs).toBe(4)
  }, 30_000)
  it('keeps nothing about files or a new migration unless asked', async () => {
    const routes = checkRoutes(rpc, { fetch: github(), run: here })
    const a = await ask(routes, { files: FILES }), b = await ask(routes, { repo: 'github.com/a/b', change: 'create table public.secret_launch (id int primary key);' })
    expect([a.body.link, b.body.link, b.body.status]).toEqual([null, null, 'problems']); expect(a.body.link_note).toContain('share'); expect([await count('receipts'), await count('saved_checks')]).toEqual([0, 0])
    const c = await ask(routes, { files: FILES, share: true }); expect(c.body.link).toBeTruthy()
    const kept = JSON.stringify((await w.db.query('select payload from public.receipts')).rows); expect(kept).toContain('notes'); expect(kept).not.toMatch(/secret_plan|create table/)
  }, 30_000)
  it('works out the kind of project, and takes loose files', async () => {
    const routes = checkRoutes(rpc, { run: here }), kind = async (b: object) => { const r = await ask(routes, b); return r.body.kind ?? r.body.code }
    const rls = 'create table n (id int primary key, user_id text); alter table n enable row level security;'
    expect(await kind({ files: [{ path: 'schema.sql', sql: OPEN }] })).toBe('supabase'); expect(await kind({ files: [{ path: 'schema.sql', sql: rls }] })).toBe('postgres'); expect(await kind({ files: [{ path: 'anything.sql', sql: rls }], kind: 'amplify' })).toBe('amplify')
    expect(await kind({ files: [{ path: 'amplify.jsonc', text: '{}' }, { path: 'migrations/20270101000000_a.sql', sql: rls }] })).toBe('amplify')
    expect(await kind({ files: [{ path: 'schema.sql', sql: 'create table n (id int);' }] })).toBe('no_rules'); expect(await kind({ files: [{ path: 'schema.sql', sql: rls }], check: 'move' })).toBe('not_supabase')
  }, 30_000)
  it('never names a command that is not published', async () => {
    const routes = checkRoutes(rpc, { cli: undefined as never, run: async () => { throw new TookTooLong() } }), how = await (await routes.GET(new Request('http://x/api/check'))).text(), late = await ask(routes, { files: FILES })
    expect(how).not.toContain('npx'); expect(JSON.stringify(late.body)).not.toMatch(/npx|other/); expect(late.body.code).toBe('too_slow')
  })
  it('explains every mistake, and never calls one a result', async () => {
    const routes = checkRoutes(rpc, { run: async () => { throw new Error('must not run') } })
    for (const bad of ['', 'nope', '[]', '{}', { repo: 'a', files: FILES }, { repo: 'https://evil.com/a/b' }, { repo: 'http://169.254.169.254/x/y' }, { repo: 5 }, { files: [] }, { files: [{ path: 'a.sql' }] }, { files: [{ path: 'a\n.sql', sql: '' }] }, { files: FILES, change: 5 }, { files: FILES, check: 'change' }, { files: FILES, check: 'all' }, { files: FILES, change: 'x', check: 'today' }, { files: FILES, kind: 'mysql' }, { files: FILES, connectsAs: 'a; drop' }, { files: FILES, share: 'yes' }, { files: FILES, sahre: true }, { files: FILES, change: Array(51).fill('x') }]) {
      const r = await ask(routes, bad); expect(r.code, JSON.stringify(bad)).toBe(400); expect(r.body).toMatchObject({ status: 'not_checked', next: expect.stringContaining('Do not tell the user this passed') })
    }
    expect((await ask(routes, 'x'.repeat(2e6 + 1))).code).toBe(413); expect(await spent()).toBe(0)
  }, 30_000)
})

describe('holding back overuse', () => {
  const slow: NonNullable<CheckOptions['run']> = async () => { throw new TookTooLong() }
  it('stops SQL that never ends, and the next check still works', async () => {
    const routes = checkRoutes(rpc, { timeoutMs: 2500 }), began = Date.now()
    const r = await ask(routes, { files: [{ path: 'supabase/migrations/1.sql', sql: `${OPEN} do $$ begin loop perform 1; end loop; end $$;` }] })
    expect([r.code, r.body.code, r.body.status]).toEqual([422, 'too_slow', 'not_checked']); expect(Date.now() - began).toBeLessThan(6000); expect(r.body.other_ways!.on_this_computer).toContain('npx samelocks'); expect(await spent()).toBeGreaterThan(1500)
    expect((await ask(routes, { files: FILES })).body.status).toBe('problems')
  }, 30_000)
  it('stops SQL that fills the memory', async () => {
    // A busy Mac squeezes memory that is not in use, so the check can also end by itself below the limit. Either way it stays bounded, and it is never a pass.
    const before = process.memoryUsage.rss(); let most = 0
    const watch = setInterval(() => { most = Math.max(most, process.memoryUsage.rss() - before) }, 20)
    const end = await checkApart({ check: 'today', kind: 'supabase', files: [{ path: '1.sql', sql: 'create table big(x text); insert into big select repeat(md5(i::text), 200) from generate_series(1, 3000000) i;' }] }, { timeoutMs: 90_000, worker: SOURCE }).then((r) => r.answer, (e: unknown) => e).finally(() => clearInterval(watch))
    if (end instanceof Error) expect(end instanceof CheckStopped || end instanceof TookTooLong, String(end)).toBe(true)
    else expect(end).toMatchObject({ status: 'incomplete', complete: false })
    expect(most).toBeLessThan(2000e6)
  }, 100_000)
  it('stops a check at the memory limit, and not below it', async () => {
    // The real reading depends on what else the computer is doing, so here we say what it is.
    const real = process.memoryUsage.rss(), ask = (sql: string) => checkApart({ check: 'today', kind: 'supabase', files: [{ path: '1.sql', sql }] }, { timeoutMs: 30_000, worker: SOURCE })
    let more = 0; const rss = vi.spyOn(process.memoryUsage, 'rss').mockImplementation(() => { const now = real + more; more = next; return now }); let next = 1590e6
    try {
      expect((await ask(OPEN)).answer.status).toBe('problems')
      more = 0; next = 1610e6; const began = Date.now(), loop = ask('do $$ begin loop perform 1; end loop; end $$;')
      await expect(loop).rejects.toThrow(/too much memory/); await expect(loop).rejects.toBeInstanceOf(CheckStopped); expect(Date.now() - began).toBeLessThan(10_000)
    } finally { rss.mockRestore() }
  }, 60_000)
  it('gives strangers no key, file or program of ours', async () => {
    process.env.SAMELOCKS_TEST_KEY = 'hunter2'
    const { answer } = await checkApart({ check: 'today', kind: 'supabase', files: [{ path: '1.sql', sql: `${OPEN} select pg_read_file('/etc/passwd'); select pg_read_file('/proc/self/environ'); copy public.notes to '/tmp/samelocks-escape';` }] }, { timeoutMs: 20_000, worker: SOURCE })
    expect(answer.errors).toHaveLength(2); expect(JSON.stringify(answer)).not.toMatch(/hunter2|root:/); expect(existsSync('/tmp/samelocks-escape')).toBe(false)
    // The simulated database either refuses these or crashes. Both are fine, as long as nothing runs and nothing passes.
    const mark = `/tmp/samelocks-ran-${process.pid}`, tried = await Promise.all([`copy public.notes to program 'touch ${mark}';`, `copy public.notes from program 'touch ${mark}';`].map((sql) => checkApart({ check: 'today', kind: 'supabase', files: [{ path: '1.sql', sql: OPEN + sql }] }, { timeoutMs: 20_000, worker: SOURCE }).then((r) => r.answer.complete, (e) => !(e instanceof CheckStopped))))
    expect(tried).toEqual([false, false]); expect(existsSync(mark)).toBe(false)
  }, 30_000)
  it('holds the whole site to one budget a day, whoever asks', async () => {
    const o = { dailyMs: 100_000, timeoutMs: 15_000, run: async (a: Parameters<typeof here>[0], l: Parameters<typeof here>[1]) => { const r = await here(a, l); return r } }
    await w.db.exec(`insert into public.check_runs (kind, cost_ms, finished) values ('check', 71000, true)`)
    const r = await ask(checkRoutes(rpc, o), { files: FILES }); expect([r.code, r.body.code, r.body.status]).toEqual([429, 'daily_limit', 'not_checked']); expect(r.headers.get('retry-after')).toBe('3600')
    await w.db.exec(`update public.check_runs set started_at = now() - interval '25 hours'`); expect((await ask(checkRoutes(rpc, o), { files: FILES })).code).toBe(200)
  }, 30_000)
  it('cannot be passed by many at once, or by a server that dies halfway', async () => {
    const claims = await Promise.all(Array.from({ length: 40 }, () => rpc('claim_check', { _kind: 'check', _reserve: 30_000, _daily: 150_000 }))); expect(claims.filter((c) => c !== null)).toHaveLength(5); expect(await spent()).toBe(150_000)
    await rpc('finish_check', { _id: claims[0], _cost: 1 }); expect(await spent()).toBe(120_100); await rpc('finish_check', { _id: claims[0], _cost: 900_000 }); expect(await spent()).toBe(120_100)
    // Reading repos has a budget of its own, so neither can use up the other's.
    expect(await rpc('claim_check', { _kind: 'repo', _reserve: 5000, _daily: 50_000 })).not.toBeNull()
  })
  it('runs one at a time on each server, and frees the place after a failure', async () => {
    let open!: () => void; const wait = new Promise<void>((r) => { open = r }), routes = checkRoutes(rpc, { run: async (a, l) => { await wait; return here(a, l) } })
    const first = ask(routes, { files: FILES }); await new Promise((r) => setTimeout(r, 100)); const second = await ask(routes, { files: FILES }); expect([second.code, second.body.code]).toEqual([429, 'busy']); open(); expect((await first).code).toBe(200)
    const failing = checkRoutes(rpc, { run: slow }); for (let i = 0; i < 3; i++) expect((await ask(failing, { files: FILES })).body.code).toBe('too_slow')
  }, 30_000)
  it('slows one visitor down without touching the others', async () => {
    const routes = checkRoutes(rpc, { run: here }), codes = []; for (let i = 0; i < 8; i++) codes.push((await ask(routes, { files: FILES }, 'same')).code)
    expect(codes).toEqual([200, 200, 200, 200, 200, 200, 429, 429]); expect((await ask(routes, { files: FILES }, 'other')).code).toBe(200)
  }, 30_000)
  it('makes a visitor whose checks never end wait, before they use up the day', async () => {
    const routes = checkRoutes(rpc, { run: slow }), codes = []; for (let i = 0; i < 4; i++) codes.push((await ask(routes, { files: FILES }, 'same')).body.code)
    expect(codes).toEqual(['too_slow', 'too_slow', 'slow_down', 'slow_down']); expect((await ask(routes, { files: FILES }, 'other')).body.code).toBe('too_slow')
  })
  it('does not run when the budget cannot be read', async () => {
    let ran = false; const r = await ask(checkRoutes(async () => { throw new Error('database down') }, { run: async () => { ran = true; throw new Error() } }), { files: FILES }); expect([r.code, r.body.status, ran]).toEqual([500, 'not_checked', false]); expect(JSON.stringify(r.body)).not.toContain('database down')
  })
  it('stops asking the database once the day is spent', async () => {
    let calls = 0; const spend = budget(async () => { calls++; return null }, 'check', 1, 1); for (let i = 0; i < 20; i++) await expect(spend(async () => 1)).rejects.toMatchObject({ code: 'daily_limit' }); expect(calls).toBe(1)
  })
  it('budgets repo downloads, and still serves some with the database down', async () => {
    const real = globalThis.fetch; globalThis.fetch = github(); try {
      const get = async (route: ReturnType<typeof repoRouteWithin>) => (await route(new Request('http://x/?url=github.com/a/b', { headers: { 'x-forwarded-for': `r${visitor++}` } }))).status
      expect(await get(repoRouteWithin(rpc))).toBe(200); expect(await count('check_runs')).toBe(1); expect(await get(repoRouteWithin(rpc, 4000))).toBe(429)
      const down = repoRouteWithin(async () => { throw new Error('down') }), codes = []; for (let i = 0; i < 15; i++) codes.push(await get(down)); expect(codes[0]).toBe(200); expect(codes.at(-1)).toBe(429)
    } finally { globalThis.fetch = real }
  })
  it('is closed to visitors in the database', async () => {
    for (const role of ['anon', 'authenticated']) {
      const open = await w.db.query(`select proname from pg_proc where pronamespace = 'public'::regnamespace and proname in ('claim_check', 'finish_check', 'read_check', 'save_check') and has_function_privilege('${role}', oid, 'execute')`); expect(open.rows).toEqual([])
      for (const [f, a] of [['claim_check', { _kind: 'check', _reserve: 1, _daily: 9 }], ['finish_check', { _id: 1, _cost: 1 }], ['read_check', { _key: 'x' }], ['save_check', { _key: 'x', _answer: {}, _receipt: null }]] as const) await expect(as(role)(f, a), `${role} ${f}`).rejects.toMatchObject({ code: '42501' })
      for (const t of ['check_runs', 'saved_checks']) { await w.db.exec(`set role ${role}`); await expect(w.db.query(`select * from public.${t}`)).rejects.toMatchObject({ code: '42501' }); await w.db.exec('reset role') }
    }
  })
})

describe('results that visitors send in', () => {
  const good = async (files = FILES) => ({ source: { kind: 'local', name: 'my app', commit: null }, ...(await quickCheck({ check: 'today', kind: 'supabase', files })).shared })
  const locked = [{ path: '1.sql', sql: `${OPEN} alter table public.notes enable row level security; create policy p on public.notes for all using (auth.uid() = user_id);` }]
  it('accepts every kind of result as the engine gives it', async () => {
    const asks: Parameters<typeof quickCheck>[0][] = [{ check: 'today', kind: 'supabase', files: locked }, ...['create policy q on public.notes for select using (true); create table "odd name" (id int);', 'nope'].map((sql) => ({ check: 'change' as const, kind: 'supabase' as const, files: locked, change: [{ path: '2.sql', sql }] }))]
    for (const a of asks) {
      const { shared } = await quickCheck(a), full = { source: { kind: 'local', name: 'x', commit: null }, ...shared }; expect(readReceipt(full)).toEqual(full)
    }
  }, 30_000)
  it('cannot claim our server ran it, or slip in text', async () => {
    const routes = receiptRoutes(rpc), g = await good(), r = await routes.POST(new Request('http://x/', { method: 'POST', body: JSON.stringify({ ...g, ranBy: 'server', note: 'call 555', things: (g as any).things.map((t: object) => ({ ...t, why: 'visit evil.example' })) }) }))
    const saved = await (await routes.GET(new Request(`http://x/?id=${((await r.json()) as { id: string }).id}`))).json(); expect(saved).toMatchObject({ ranBy: 'visitor' }); expect(JSON.stringify(saved)).not.toMatch(/555|evil/)
  }, 30_000)
  it('never shows a better status than the result supports', async () => {
    const open = await good() as any, shut = await good(locked) as any
    expect([(readReceipt({ ...open, status: 'clear' }) as any).status, (readReceipt(shut) as any).status, (readReceipt({ ...shut, complete: false }) as any).status, (readReceipt({ ...shut, cells: {} }) as any).status]).toEqual(['problems', 'clear', 'incomplete', 'incomplete'])
    expect((readReceipt({ ...shut, things: [{ ...shut.things[0], level: 'shared' }] }) as any).status).toBe('review')
  }, 30_000)
  it('refuses anything malformed', async () => {
    const g = await good() as any
    for (const bad of [{ status: 'great' }, { kind: 'mysql' }, { check: 'move' }, { complete: 'yes' }, { things: null }, { things: [{ ...g.things[0], name: '<img>' }] }, { things: [{ ...g.things[0], stranger: ['visit https://evil'] }] }, { things: [{ ...g.things[0], level: 'fine' }] }, { cells: { 'a.fly.owner': ['allow'] } }, { cells: { 'a.select.owner': ['allow', 'allow', 'same'] } }, { cells: { 'a.select.owner': 'allow' } }, { source: { kind: 'local', name: '../etc' } }, { source: { kind: 'repo', name: 'https://x' } }]) expect(() => readReceipt({ ...g, ...bad }), JSON.stringify(bad)).toThrow()
  }, 30_000)
})
