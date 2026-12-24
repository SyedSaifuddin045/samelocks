import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { quickCheck } from '@samelocks/engine'
import { plain } from '../src/print.ts'

// Copied away from the repo, so a file missing from dist/ cannot be found by luck.
const home = mkdtempSync(join(tmpdir(), 'samelocks-')), bin = join(home, 'dist/samelocks.mjs'), CREW = fileURLToPath(new URL('../../../samples/crewboard/', import.meta.url))
beforeAll(() => cpSync(fileURLToPath(new URL('../dist', import.meta.url)), join(home, 'dist'), { recursive: true }))
afterAll(() => rmSync(home, { recursive: true, force: true }))
const project = (files: Record<string, string>) => { const at = mkdtempSync(join(home, 'app-')); for (const [p, text] of Object.entries(files)) { mkdirSync(dirname(join(at, p)), { recursive: true }); writeFileSync(join(at, p), text) } return at }
const cli = (args: string[], o: { cwd?: string; input?: string; env?: Record<string, string> } = {}) => new Promise<{ code: number; out: string; err: string; json: any }>((done) => {
  const p = execFile(process.execPath, [bin, ...args], { cwd: o.cwd ?? home, env: { PATH: process.env.PATH, ...o.env } }, (e, out, err) => { let json; try { json = JSON.parse(out) } catch { /* text */ } done({ code: e ? Number(e.code) : 0, out, err, json }) })
  p.stdin!.end(o.input ?? '')
})
const M = 'supabase/migrations/1_a.sql', T = 'create table public.notes (id int primary key, user_id uuid references auth.users(id));', LOCK = ' alter table public.notes enable row level security; create policy own on public.notes for all using (auth.uid() = user_id);'

describe.concurrent('the command line', () => {
  it('gives the same answer as the engine, with nothing installed', async () => {
    const sql = readdirSync(join(CREW, 'supabase/migrations')).map((f) => ({ path: `supabase/migrations/${f}`, sql: readFileSync(join(CREW, 'supabase/migrations', f), 'utf8') }))
    const [r, { answer }] = await Promise.all([cli(['check', '--json'], { cwd: CREW }), quickCheck({ check: 'today', kind: 'supabase', files: sql })]); expect(r.json).toEqual(answer); expect(r.code).toBe(1)
  }, 30_000)
  it('uses a different exit code for each kind of answer', async () => {
    const own = project({ [M]: T + LOCK }), codes = await Promise.all([cli(['check', own]), cli(['check', project({ [M]: T })]), cli(['check', project({ [M]: `${T}${LOCK} create policy a on public.notes for select using (true);` })]), cli(['check', project({ [M]: `${T}${LOCK} select nope;` })]), cli(['change', '-', '--project', own], { input: 'nope' }), cli(['check', 'missing'])])
    expect(codes.map((c) => c.code)).toEqual([0, 1, 2, 3, 3, 4]); expect(codes[0]!.out).toMatch(/^CLEAR/); for (const c of codes.slice(1)) expect(c.out).not.toMatch(/CLEAR/)
  }, 30_000)
  it('tests a migration already saved in the project, or read from a pipe', async () => {
    const at = project({ [M]: T + LOCK, 'supabase/migrations/2_b.sql': 'create policy a on public.notes for select using (true);' })
    const [saved, piped, other] = await Promise.all([cli(['change', 'supabase/migrations/2_b.sql', '--json'], { cwd: at }), cli(['change', '-', '--json'], { cwd: at, input: 'create index on public.notes (user_id);' }), cli(['change', join(at, 'supabase/migrations/2_b.sql'), '--project', at, '--json'])])
    expect([saved.json.status, piped.json.status, other.json.status]).toEqual(['problems', 'clear', 'problems'])
  }, 30_000)
  it('explains each mistake, and never exits as if it passed', async () => {
    const at = project({ [M]: T })
    for (const [args, says] of [[['chek'], 'no command'], [['change'], 'Name the new migration'], [['change', 'no.sql'], 'no file'], [['check', at, '--kind', 'mysql'], '--kind'], [['check', at, '--share'], '--share needs'], [['check', at, '--share', '--site', 'http://evil.example'], 'https://'], [['check', at, '--nope'], 'nope'], [['check', at, '--timeout', '-1'], ''], [['check', project({ 'a.txt': '' })], 'Nothing was tested'], [['check', project({ 'a.sql': 'create table t (id int);' })], 'no access rules']] as const) {
      const r = await cli([...args]); expect([r.code, r.out], args.join(' ')).toEqual([4, '']); expect(r.err).toContain(says)
    }
    expect((await cli(['check', 'missing', '--json'])).json).toMatchObject({ status: 'not_checked', next: expect.stringContaining('Do not tell the user') })
  }, 60_000)
  it('stops SQL that never ends', async () => {
    const r = await cli(['check', project({ [M]: 'do $$ begin loop perform 1; end loop; end $$;' }), '--timeout', '3']); expect(r.code).toBe(4); expect(r.err).toContain('took too long')
  }, 30_000)
  it('does not follow links out of the folder', async () => {
    const outside = project({ 'x.sql': T }), at = project({ [M]: T + LOCK }); symlinkSync(join(outside, 'x.sql'), join(at, 'supabase/migrations/2_b.sql')); symlinkSync(outside, join(at, 'linked'))
    expect((await cli(['check', at])).code).toBe(0)
  }, 30_000)
  it('writes a moved app only when it is safe, and never over your files', async () => {
    const to = join(home, 'moved'), r = await cli(['move', CREW, '--out', to, '--json']); expect(r.json.written).toBe(to); expect(existsSync(join(to, 'amplify.jsonc'))).toBe(true); expect(existsSync(join(to, 'GUIDE.md'))).toBe(true)
    // It is not a whole app, so nothing may say that it is.
    const again = join(home, 'moved-2'), said = await cli(['move', CREW, '--out', again]); expect(said.out).toContain(`Files to copy over your project are in ${again}.`); expect(said.out).toContain('does not build by itself'); expect((await cli(['help'])).out).not.toContain('writes the moved app')
    expect((await cli(['move', CREW, '--out', to])).err).toContain('not empty')
  }, 30_000)
  it('sends names and results only with --share, and a failure never changes the answer', async () => {
    const got: { url: string; body: string }[] = []; let status = 201
    const s = createServer(async (req, res) => { let body = ''; for await (const c of req) body += c; got.push({ url: req.url!, body }); res.writeHead(status, { 'content-type': 'application/json' }); res.end(status === 201 ? '{"id":"abcdefghijkl"}' : '{"message":"\\u001b[2JFull today"}') }).listen(0); await new Promise((r) => s.once('listening', r))
    const site = `http://localhost:${(s.address() as { port: number }).port}`, at = project({ [M]: `${T} -- top secret` })
    try {
      await cli(['check', at], { env: { SAMELOCKS_SITE: site } }); expect(got).toEqual([])
      const r = await cli(['check', at, '--share', '--json', '--site', site]); expect([r.code, r.json.link]).toEqual([1, `${site}/r/abcdefghijkl`]); expect(got[0]!.url).toBe('/api/receipt'); expect(got[0]!.body).not.toMatch(/create table|secret|auth\./)
      status = 429; const full = await cli(['check', at, '--share', '--site', site]); expect(full.code).toBe(1); expect(full.out).toContain('could not be saved'); expect(full.out).not.toContain('\u001b')
    } finally { s.close() }
  }, 30_000)
  it('removes characters that could redraw the terminal', () => { expect(plain('a\u001b[2Jb\u202ec\nd')).toBe('a[2Jbc\nd') })
})
