import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { fetchRepo, parseUrl, probeRoutes, readReceipt, receiptRoutes } from '../src/index.ts'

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
    expect(await code(fetchRepo('github.com/a/b', serve(tar(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`src/${i}.ts`, 'x'.repeat(400e3)]))))))).toBe('too_large')
  })
  it('stops a zip bomb', async () => { expect(await code(fetchRepo('github.com/a/b', serve(gzipSync(Buffer.alloc(310e6)))))).toBe('too_large') }, 20_000)
})

const good = { source: { kind: 'sample', name: 'crewboard', commit: null }, verdicts: { 'jobs.select.owner': 'same' }, checklist: { carried: 1, changed: 0, 'needs-you': 0, 'could-not-read': 0 }, passed: true }
describe('saved results', () => {
  it('refuses anything malformed, and drops extra fields', () => {
    expect(readReceipt({ ...good, note: '<script>' })).toEqual(good)
    const raised = { ...good, verdicts: { 'profiles.self-update.other': 'same', 'profiles.self-insert.other': 'same', 'profiles.self-signup.other': 'same' } }
    expect(readReceipt(raised)).toEqual(raised)
    for (const bad of [null, [], {}, { ...good, source: { kind: 'repo', name: 'https://evil' } }, { ...good, verdicts: {} }, { ...good, verdicts: { '<b>.select.owner': 'same' } }, { ...good, verdicts: { 'a.select.owner': 'fine' } }, { ...good, checklist: { ...good.checklist, carried: -1 } }]) expect(() => readReceipt(bad)).toThrow()
  })
  it('never records a pass that the grid contradicts', () => { for (const v of ['looser', 'untested']) expect(readReceipt({ ...good, verdicts: { 'a.select.owner': v } }).passed).toBe(false) })
  it('answers in plain words', async () => {
    const routes = receiptRoutes(async (name) => (name === 'save_receipt' ? false : null)), post = (body: string) => routes.POST(new Request('http://x/', { method: 'POST', body }))
    expect((await post(JSON.stringify(good))).status).toBe(429); expect((await post('{')).status).toBe(400); expect((await post('x'.repeat(3e5))).status).toBe(400)
    expect((await routes.GET(new Request('http://x/?id=../../etc'))).status).toBe(404)
  })
})
it('falls back to the last live check when a new one fails', async () => {
  const old = { finished_at: 'then', result: { matched: 60 } }
  const r = await probeRoutes(async (n) => (n === 'claim_probe' ? 1 : old), async () => { throw new Error('asleep') }).POST(new Request('http://x/'))
  expect(await r.json()).toEqual({ ...old, fresh: false })
})
