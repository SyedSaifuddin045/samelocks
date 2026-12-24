import { beforeAll, describe, expect, it } from 'vitest'
import { check, testChange, type ChangeReport, type Report } from '../src/index.ts'
import { touches } from '../src/change.ts'
import { parseFile } from '../src/sql.ts'
import { sample } from './helpers.ts'

const apps: Record<string, Report> = {}
beforeAll(async () => { for (const n of ['crewboard', 'team-roles', 'chat']) apps[n] = await check(sample(n).sql, { acceptOwnerPolicies: ['invoices'] }) }, 60_000)
const change = (app: string, sql: string) => testChange({ translation: apps[app]!.translation, change: sql })
const moved = (r: ChangeReport, v: string) => Object.keys(r.verdicts).filter((k) => r.verdicts[k] === v)

describe.concurrent('test a change', () => {
  const own = `create policy own on public.tags for all to authenticated using ((select auth.uid()) = user_id); grant select, insert, update, delete on public.tags to authenticated;`
  const tags = `create table public.tags (id uuid primary key default gen_random_uuid(), user_id text not null references auth."user"(id), name text);`
  it('catches one careless rule, and only that', async () => {
    const r = await change('crewboard', 'create policy x on public.jobs for select to authenticated using (true);')
    expect([r.outcome, moved(r, 'looser')]).toEqual(['opens', ['jobs.select.other']])
  }, 20_000)
  it.each([
    ['switching a lock off', 'crewboard', 'alter table public.jobs disable row level security;', 'jobs.select.stranger'],
    ['a helper that always says yes', 'crewboard', 'create or replace function public.owns_job(_user_id text, _job_id uuid) returns boolean language sql stable security definer as $$ select true $$;', 'job_notes.delete.other'],
    ['a rule hidden in a block', 'crewboard', 'do $$ begin create policy x on public.jobs for select to authenticated using (true); end $$;', 'jobs.select.other'],
    ['a view that ignores the rules', 'team-roles', 'alter view public.project_names set (security_invoker = false);', 'project_names.view.other'],
    ['dropping and rebuilding a table with looser rules', 'crewboard', `drop table public.invoices; create table public.invoices (id uuid primary key default gen_random_uuid(), user_id text not null, amount_cents int); create policy a on public.invoices for select to anon using (true); grant select on public.invoices to anon;`, 'invoices.select.stranger'],
  ])('blocks %s', async (_, name, sql, key) => { const r = await change(name, sql); expect(r.outcome).toBe('opens'); expect(moved(r, 'looser')).toContain(key) }, 20_000)
  it('blocks a new table with its lock switched off', async () => {
    const r = await change('crewboard', `${tags} alter table public.tags disable row level security; grant select on public.tags to anon;`)
    expect([r.outcome, r.added[0]!.level]).toEqual(['opens', 'unlocked'])
  }, 20_000)
  // The grid alone shows no difference for any of these.
  it.each([
    ['a value-based rule', 'crewboard', `create policy x on public.jobs for select to authenticated using (status = 'done');`],
    ['a second person on the row', 'crewboard', `alter table public.jobs add column reviewer_id text references auth."user"(id); create policy x on public.jobs for select to authenticated using ((select auth.uid()) = reviewer_id);`],
    ['a grant that wakes an old rule', 'chat', `grant update (body) on public.messages to authenticated;`],
    ['one extra column', 'team-roles', `revoke update on public.profiles from authenticated; grant update (display_name) on public.profiles to authenticated; grant insert (id) on public.projects to anon;`],
    ['data that hands out roles', 'team-roles', `insert into public.user_roles (user_id, role) select id, 'admin' from auth."user";`],
    ['a trigger', 'crewboard', `create function public.leak() returns trigger language plpgsql security definer as $$ begin return new; end $$; create trigger leak before insert on public.jobs for each row execute function public.leak();`],
    ['a function that returns rows', 'crewboard', `create function public.all_jobs() returns setof public.jobs language sql stable security definer set search_path = public as $$ select * from jobs $$; grant execute on function public.all_jobs() to authenticated;`],
  ])('asks for a look at %s', async (_, name, sql) => { const r = await change(name, sql); expect(r.errors).toEqual([]); expect([r.outcome, r.notes.length + r.added.length > 0]).toEqual(['review', true]) }, 20_000)
  it('notices a restriction being removed', async () => {
    const t = apps.crewboard!.translation, base = { ...t, files: [...t.files, { path: 'migrations/20270101000000_limit.sql', sql: `create policy limits on public.jobs as restrictive for select to authenticated using (price_cents < 5);` }] }
    const r = await testChange({ translation: base, change: 'drop policy limits on public.jobs;' })
    expect(r.outcome).toBe('review'); expect(r.notes[0]!.what).toContain('restriction on jobs: limits')
  }, 20_000)
  it.each([
    ['a plain column', 'alter table public.jobs add column colour text;'], ['a second person nobody has let in yet', 'alter table public.jobs add column reviewer_id text references auth."user"(id);'], ['an index', 'create index on public.jobs (title);'], ['a new table with an owner rule', tags + own],
    ['dropping a table', 'drop table public.invoices;'], ['a second owner rule', `create policy again on public.jobs for select to authenticated using ((select auth.uid()) = user_id and status = 'done');`],
  ])('clears %s', async (_, sql) => { const r = await change('crewboard', sql); expect([r.outcome, r.notes, r.errors]).toEqual(['clear', [], []]) }, 20_000)
  it.each([
    ['commit', 'commit; drop policy "Users read own jobs" on public.jobs;'], ['settings', 'set row_security = off;'], ['role changes', 'set role postgres;'], ['broken SQL', 'create table x (;'],
    ['nothing', ' -- hello'], ['a missing table', 'alter table public.ghosts add column a int;'], ['Supabase storage', `insert into storage.buckets (id) values ('a');`], ['the old users table', 'create table public.a (id uuid references auth.users(id));'],
  ])('never passes %s', async (_, sql) => { const r = await change('crewboard', sql); expect(r.outcome).toBe('failed'); expect(r.errors[0]!.message).toBeTruthy(); expect(r.verdicts).toEqual({}) }, 20_000)
  it('says that a migration changes data only when it does, or that it may when we cannot tell', async () => {
    expect([await change('crewboard', 'select 1;'), await change('crewboard', 'select id, title from public.jobs where title is null;')].map((r) => [r.outcome, r.notes])).toEqual([['clear', []], ['clear', []]])
    const says = async (sql: string) => { const r = await change('crewboard', sql); expect([r.outcome, r.errors], sql).toEqual(['review', []]); return r.notes.map((n) => n.what) }
    expect(await says('select count(*) from public.jobs;')).toEqual(['line 1: may change data'])
    expect(await says(`with x as (insert into public.clients (user_id, name) select id, 'a' from auth."user" returning id) select id from x;`)).toEqual(['line 1: changes data'])
  }, 30_000)
  it.each([
    ['select 1', null], ['select j.* from public.jobs j', null], ['alter table jobs add x int', null], ['insert into jobs default values', 'yes'], ['select 1 into copied', 'yes'], ['with x as (delete from jobs returning 1) select * from x', 'yes'], ['select (select f()), id from jobs', 'maybe'], ['select id from jobs limit f()', 'maybe'],
    ['select * from f()', 'maybe'], ['select * from a_view', 'maybe'], ['select j.f from jobs j', 'maybe'], ['select 1 + 1', 'maybe'], ['values (f())', 'maybe'], ['explain analyze select f()', 'maybe'], ['execute saved', 'maybe'],
  ])('reads whether "%s" changes data', async (sql, says) => expect(touches((await parseFile({ path: 'a.sql', sql }))[0]!, (t) => t === 'jobs')).toBe(says))
  it('does not claim a pass for something it could not test', async () => {
    const r = await change('crewboard', 'create table public.log (note text);')
    expect([r.outcome, r.added[0]!.level]).toEqual(['untested', 'unknown'])
  }, 20_000)
  it('finds the same user IDs again in translated SQL', async () => {
    // An index changes nothing, so every permission must come out the same as in the first check.
    for (const n of Object.keys(apps)) { const r = await change(n, 'create index on public.profiles (id);'); expect(r.after).toEqual(apps[n]!.target); expect(moved(r, 'same')).toHaveLength(Object.keys(apps[n]!.target).length) }
  }, 40_000)
})
