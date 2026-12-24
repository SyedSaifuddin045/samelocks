import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { bundleFiles, run, zip, type CodeFile, type FullReport } from '../src/index.ts'
import { patchVite } from '../src/patch.ts'
import { scanCode } from '../src/scan.ts'
import { sample } from './helpers.ts'

const code = (r: FullReport) => { const n = { carried: 0, changed: 0, 'needs-you': 0, 'could-not-read': 0 }; for (const x of r.checklist.rows) if (x.feature !== 'database') n[x.status]++; return n }
const lost = (r: FullReport) => r.checklist.rows.filter((x) => x.feature === 'database' && x.status === 'needs-you').map((x) => x.what)

describe.concurrent('three samples, counted by hand', () => {
  it('Crewboard', async () => {
    const r = await run(sample('crewboard'))
    // Code: 4 table calls. Logins: onAuthStateChange, getSession, signOut, signInWithPassword, signUp. Two settings.
    expect(code(r)).toEqual({ carried: 4, changed: 7, 'needs-you': 0, 'could-not-read': 0 })
    expect(lost(r)).toEqual(['access to invoices']); expect(r.passed).toBe(true)
  }, 40_000)
  it('Team roles, with an admin', async () => {
    const r = await run(sample('team-roles'))
    expect(r.errors).toEqual({ source: [], target: [] })
    // Code: 1 view, 2 table calls, 1 function call (changed), 5 logins, 2 settings.
    expect(code(r)).toEqual({ carried: 3, changed: 8, 'needs-you': 0, 'could-not-read': 0 })
    expect(new Set(Object.values(r.verdicts))).toEqual(new Set(['same'])); expect(lost(r)).toEqual([])
    expect([r.target['projects.delete.admin']!.result, r.target['projects.delete.owner']!.result]).toEqual(['allow', 'deny'])
  }, 40_000)
  it('Chat, where most of the backend stays behind', async () => {
    const r = await run(sample('chat'))
    expect(r.errors).toEqual({ source: [], target: [] }); expect(r.passed).toBe(true)
    // Needs you: channel, functions.invoke, the function itself, storage, VITE_GIF_KEY. Could not read: from(table).
    expect(code(r)).toEqual({ carried: 4, changed: 7, 'needs-you': 5, 'could-not-read': 1 })
    expect(lost(r)).toEqual(['extension pg_cron', 'change to publication supabase_realtime', 'rows added to storage.buckets', 'policy "Avatar upload" on storage.objects', 'call to cron.schedule'])
  }, 40_000)
})

describe('checklist', () => {
  const scan = (text: string, sql = 'create table public.jobs (id int, title text);') => scanCode([{ path: 'src/a.tsx', text }], [{ path: 'm.sql', sql }])
  const IMPORT = `import { supabase } from '@/integrations/supabase/client'\n`
  it('never cuts a title inside a word', async () => {
    const sql = `create table public.jobs (id int);\ncomment on table public.jobs is 'Everything that somebody has asked the contractor to do for them';\ncomment on table public.jobs is 'Short';`
    const what = (await run({ sql: [{ path: '1.sql', sql }], code: [] })).checklist.rows.map((x) => x.what); expect(what).toContain("comment on table public.jobs is 'Everything that somebody…"); expect(what).toContain("comment on table public.jobs is 'Short'")
  }, 20_000)
  it('always gives every feature one status', async () => {
    const r = await run(sample('chat'))
    expect(r.checklist.found).toBe(Object.values(r.checklist.counts).reduce((a, b) => a + b)); expect(r.checklist.rows.every((x) => x.what && x.why && x.line > 0)).toBe(true)
  }, 40_000)
  it('flags tables and columns the migrations never create', async () => {
    const rows = await scan(`${IMPORT}supabase.from('ghosts').select(); supabase.from('jobs').select('id, colour').eq('title', 'x')`)
    expect(rows.map((r) => [r.what, r.status])).toEqual([['use of table ghosts', 'needs-you'], ['use of table jobs', 'needs-you']]); expect(rows[1]!.why).toContain('colour')
  })
  it('does not mistake Array.from, comments or strings for features', async () => { expect(await scan(`${IMPORT}Array.from([1]); // supabase.from('x')\n/* supabase.rpc('y') */`)).toEqual([]) })
  it('lists what it cannot follow', async () => {
    expect((await scan(`${IMPORT}const { from } = supabase; supabase[name]('x'); supabase.rpc(fn)`)).map((r) => r.status)).toEqual(['could-not-read', 'could-not-read'])
    expect((await scan(`supabase.from('x' ;;; <<`))[0]!.status).toBe('could-not-read')
  })
  it('follows constants, renamed clients and split lines', async () => {
    const rows = await scan(`import { createClient } from '@supabase/supabase-js'\nconst db = createClient('a', 'b'); const T = 'jobs'\nawait db\n  .from(T)\n  .select('id')\n;(db as any).from('jobs').insert([{ title: 'x' }])`)
    expect(rows.map((r) => [r.what, r.status])).toEqual([['use of table jobs', 'carried'], ['use of table jobs', 'carried']])
  })
})

describe('download', () => {
  it('contains the whole move and only what changed', async () => {
    const input = sample('crewboard'), r = await run(input), files = unzipSync(zip(await bundleFiles('Crewboard', r)))
    expect(Object.keys(files).sort()).toEqual(['ACCESS-CHECK.md', 'GUIDE.md', 'NOTHING-LOST.md', 'amplify.jsonc', 'migrations/20261101090000_init.sql', 'migrations/20261104140000_job_notes.sql', 'migrations/20261112180000_invoices.sql', 'migrations/20261112180001_samelocks_access.sql', 'package.json', 'samelocks.json', 'src/hooks/useAuth.tsx', 'src/integrations/supabase/client.ts', 'src/lib/amplify-client.ts', 'vite.config.ts'])
    const text = (p: string) => strFromU8(files[p]!)
    expect(text('src/hooks/useAuth.tsx')).toBe(input.code.find((f) => f.path === 'src/hooks/useAuth.tsx')!.text.replace("'@supabase/supabase-js'", "'../lib/amplify-client'"))
    expect(text('src/integrations/supabase/client.ts')).toContain('import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY'); expect(text('src/lib/amplify-client.ts')).toContain('HAS_SIGNUP_STEP: boolean = true')
    expect(JSON.parse(text('package.json')).dependencies['@supabase/supabase-js']).toBeUndefined()
  }, 40_000)
  it('refuses to build when anything is looser', async () => {
    const r = await run(sample('crewboard')); r.verdicts['jobs.select.stranger'] = 'looser'
    await expect(bundleFiles('x', r)).rejects.toThrow('Blocked')
  }, 40_000)
  it('handles the usual Vite config shapes and gives up on strange ones', () => {
    const ok = [`export default { plugins: [] }`, `export default defineConfig({ plugins: [] })`, `export default defineConfig(({ mode }) => ({ plugins: [] }))`, `export default defineConfig(() => { return { define: { A: '1' } } })`]
    for (const t of ok) expect(patchVite(t)).toContain('AMPLIFY_BACKEND_URL')
    expect(patchVite(ok[3]!)!.match(/define/g)).toHaveLength(2); expect(patchVite(`const c = {}; export default c`)).toBeNull()
  })
})
export type { CodeFile }
