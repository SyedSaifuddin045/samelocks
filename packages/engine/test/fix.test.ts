import { describe, expect, it } from 'vitest'
import { attack, check, loadSource, run, translate } from '../src/index.ts'
import { seed } from '../src/attack.ts'
import { proveFixes } from '../src/fix.ts'
import { sample } from './helpers.ts'

describe('closing an open table in the original project', () => {
  const fix = async (sql: string) => (await check([{ path: '1.sql', sql }])).translation.proposals
  const T = (columns: string, name = 'public.t') => `create table ${name} (id uuid primary key default gen_random_uuid(), ${columns});`
  it('is written for Crewboard exactly as agreed', async () => {
    expect((await check(sample('crewboard').sql)).translation.proposals.map((p) => p.original)).toEqual([`alter table public.invoices enable row level security;
create policy "samelocks_owner_only" on public.invoices
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);`])
  }, 40_000)
  it('arrives with the first answer, before the move is tested', async () => {
    const seen: string[] = []
    await run(sample('crewboard'), (p) => { if (p.stage === 'today') seen.push(...p.proposals.map((x) => x.original ?? '')); if (p.stage === 'cell' && p.side === 'target' && !seen.length) seen.push('late') })
    expect(seen).toHaveLength(1); expect(seen[0]).toContain('samelocks_owner_only')
  }, 40_000)
  it.each([
    ['a plain owner', T('user_id uuid not null references auth.users(id), body text')],
    ['awkward names', T('"Owner Id" uuid not null references auth.users(id), "select" text', 'public."My ""Orders"""')],
    ['the owner as the key', `create table public.t (user_id uuid primary key references auth.users(id), plan text);`],
    ['a link to another open table', `${T('user_id uuid not null references auth.users(id)')} create table public.u (id serial primary key, t_id uuid references public.t(id), owner_id uuid references auth.users(id));`],
  ])('works on its own when added to the original: %s', async (_, sql) => {
    const proposals = await fix(sql); expect(proposals.length).toBeGreaterThan(0)
    for (const p of proposals) {
      expect(p.original).toBeDefined()
      // From scratch, as the owner would: the original project, then the fix as one more migration.
      const [was, now] = [await check([{ path: '1.sql', sql }]), await check([{ path: '1.sql', sql }, { path: '2.sql', sql: p.original! }])]
      const level = (r: typeof was) => r.today.things.find((t) => t.name === p.table)!
      expect(now.errors.source).toEqual([]); expect(level(was).level).toBe('unlocked'); expect(level(now)).toMatchObject({ level: 'private', stranger: [], other: [] })
      for (const a of ['select', 'insert', 'update', 'delete']) expect(now.source[`${p.table}.${a}.owner`]!.result, a).toBe('allow')
    }
  }, 40_000)
  it.each([
    ['an old rule would wake up and let people in', `${T('user_id uuid not null references auth.users(id)')} create policy "read" on public.t for select using (true);`],
    ['an old rule would shut the owner out', `${T('user_id uuid not null references auth.users(id)')} create policy "no" on public.t as restrictive for update using (false);`],
    ['a rule with that name exists', `${T('user_id uuid not null references auth.users(id)')} create policy samelocks_owner_only on public.t for select using (false);`],
  ])('is left out when %s', async (_, sql) => { const p = await fix(sql); expect(p).toHaveLength(1); expect(p[0]).not.toHaveProperty('original'); expect(p[0]!.sql).toContain('samelocks_owner_only') }, 40_000)
  it('puts the original back afterwards', async () => {
    const sql = sample('crewboard').sql, t = await translate(sql), ids = new Set(Object.keys(t.userIds)), w = await loadSource(sql)
    const state = async () => (await w.db.query(`select relname, relrowsecurity, (select array_agg(polname order by polname) from pg_policy where polrelid = c.oid) as rules from pg_class c where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1`)).rows
    const before = await attack(w, ids), was = await state(), s = { ...(await seed(w, ids)), unseeded: new Map() }
    expect((await proveFixes(w, s, before, t.proposals))[0]!.original).toBeDefined(); expect(await state()).toEqual(was)
    await w.db.close()
  }, 40_000)
  it('leaves the comparison as it was', async () => { const r = await run(sample('crewboard')); expect(r.source['invoices.select.stranger']!.result).toBe('allow'); expect(Object.values(r.verdicts).filter((v) => v === 'stricter')).toHaveLength(12) }, 40_000)
})
