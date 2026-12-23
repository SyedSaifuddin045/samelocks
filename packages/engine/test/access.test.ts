import { beforeAll, describe, expect, it } from 'vitest'
import { bundleFiles, check, run, testChange, type ChangeReport, type Report } from '../src/index.ts'
import { sample } from './helpers.ts'

const apps: Record<string, Report> = {}
beforeAll(async () => { for (const n of ['crewboard', 'team-roles', 'chat']) apps[n] = await check(sample(n).sql, { acceptOwnerPolicies: ['invoices'] }) }, 60_000)
const change = (app: string, sql: string) => testChange({ translation: apps[app]!.translation, change: sql })
const moved = (r: ChangeReport, v: string) => Object.keys(r.verdicts).filter((k) => r.verdicts[k] === v)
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
    expect(bundleFiles('x', r).find((f) => f.path === 'ACCESS-CHECK.md')!.text).toContain('| invoices | table | Row rules were never turned on.')
  }, 40_000)
})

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
  it('does not claim a pass for something it could not test', async () => {
    const r = await change('crewboard', 'create table public.log (note text);')
    expect([r.outcome, r.added[0]!.level]).toEqual(['untested', 'unknown'])
  }, 20_000)
  it('finds the same user IDs again in translated SQL', async () => {
    // An index changes nothing, so every permission must come out the same as in the first check.
    for (const n of Object.keys(apps)) { const r = await change(n, 'create index on public.profiles (id);'); expect(r.after).toEqual(apps[n]!.target); expect(moved(r, 'same')).toHaveLength(Object.keys(apps[n]!.target).length) }
  }, 40_000)
})

describe('making yourself an admin', () => {
  const table = (extra = '') => `create table public.profiles (id uuid primary key references auth.users(id), full_name text, role text not null default 'user'${extra}); alter table public.profiles enable row level security; create policy s on public.profiles for select using (auth.uid() = id);`
  const update = 'create policy u on public.profiles for update using (auth.uid() = id);', insert = 'create policy i on public.profiles for insert with check (auth.uid() = id);'
  const guard = (body: string) => `create function public.g() returns trigger language plpgsql as $$ begin ${body} return new; end $$; create trigger g before update on public.profiles for each row execute function public.g();`
  const signup = (role: string) => `create function public.h() returns trigger language plpgsql security definer set search_path = public as $$ begin insert into public.profiles (id, full_name, role) values (new.id, new.raw_user_meta_data->>'full_name', ${role}); return new; end $$; create trigger t after insert on auth.users for each row execute function public.h();`
  const routes = (r: Report, side: 'source' | 'target') => ['self-update', 'self-insert', 'self-signup'].map((a) => r[side][`profiles.${a}.other`]?.result)
  const [yes, no] = ['allow', 'deny']
  it.each([
    ['changing your own row', table() + update, [yes, no, no]],
    ['an is_admin flag', table(', is_admin boolean default false') + update, [yes, no, no]],
    ['adding your own row', table() + insert, [no, yes, no]],
    ['asking for it at sign-up', table() + signup(`coalesce(new.raw_user_meta_data->>'role', 'user')`), [no, no, yes]],
    ['no way in', table(), [no, no, no]],
    ['a rule that fixes the role', `${table()} create policy u on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id and role = 'user');`, [no, no, no]],
    ['permission for other columns only', `${table()}${update} revoke update on public.profiles from authenticated; grant update (full_name) on public.profiles to authenticated;`, [no, no, no]],
    ['a trigger that refuses', table() + update + guard(`if new.role <> old.role then raise exception 'no'; end if;`), [no, no, no]],
    ['a trigger that quietly undoes it', table() + update + guard('new.role := old.role;'), [no, no, no]],
    ['everyone starting as owner of their own space', table() + signup(`'owner'`), [no, no, no]],
  ])('%s', async (_, sql, expected) => {
    const r = await app(sql)
    expect(r.errors).toEqual({ source: [], target: [] }); expect([routes(r, 'source'), routes(r, 'target')]).toEqual([expected, expected])
    expect(levels(r).profiles).toBe(expected.includes(yes) ? 'promotable' : 'private')
  }, 20_000)
  it('does not guess about a trigger that always fails', async () => { expect(routes(await app(table() + update + guard(`raise exception 'broken';`)), 'source')[0]).toBe('untested') }, 20_000)
  it('ignores roles that give no power', async () => { expect(routes(await app(table(` check (role in ('reader', 'writer'))`) + update), 'source')).toEqual([undefined, undefined, undefined]) }, 20_000)
  it('does not mistake a job title for a role', async () => {
    const r = await app(`create table public.profiles (id uuid primary key references auth.users(id), target_role text); alter table public.profiles enable row level security; ${insert}`)
    expect(routes(r, 'source')).toEqual([undefined, undefined, undefined])
  }, 20_000)
  describe('Supabase makes the row at sign-up, Amplify waits to be asked', () => {
    const rule = (r: Report) => r.translation.files.at(-1)!.sql.match(/create policy "samelocks_after_signup" on [^;]*;/g) ?? []
    it('keeps the old order, so nobody adds their row first', async () => {
      const r = await app(table() + insert + signup(`'user'`))
      expect([routes(r, 'source')[1], routes(r, 'target')[1], r.passed]).toEqual([no, no, true]); expect(rule(r)).toHaveLength(1)
      // The owner may still add a row once signed up, for example after deleting it.
      expect(r.verdicts['profiles.insert.owner']).toBe('same'); expect(r.target['profiles.insert.owner']!.result).toBe('allow')
      const undone = await testChange({ translation: r.translation, change: 'drop policy samelocks_after_signup on public.profiles;' })
      expect([undone.outcome, moved(undone, 'looser')]).toEqual(['opens', ['profiles.self-insert.other']])
    }, 30_000)
    it('does not hide a table that stays open after sign-up', async () => {
      const r = await app(`create table public.profiles (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id), full_name text, role text default 'user'); alter table public.profiles enable row level security; create policy s on public.profiles for select using (auth.uid() = user_id); create policy i on public.profiles for insert with check (auth.uid() = user_id);${signup(`'user'`).replace('(id, full_name', '(user_id, full_name')}`)
      expect([routes(r, 'source')[1], routes(r, 'target')[1], levels(r).profiles]).toEqual([yes, yes, 'promotable']); expect(rule(r)[0]).toContain('user_id is null or private.signed_up(user_id)')
    }, 20_000)
    it('still blocks when the sign-up trigger could not be converted', async () => {
      const r = await app(table() + insert + signup(`'user'`).replace(`new.raw_user_meta_data->>'full_name'`, 'new.phone'))
      expect([r.translation.signup, r.verdicts['profiles.self-insert.other'], r.passed]).toEqual([null, 'looser', false])
    }, 20_000)
    it('covers a table that was open and got an owner rule', async () => {
      const sql = `create table public.profiles (id uuid primary key references auth.users(id), full_name text, role text default 'user');${signup(`'user'`)}`
      expect(rule(await check([{ path: '1.sql', sql }], { acceptOwnerPolicies: ['profiles'] }))).toHaveLength(1)
    }, 20_000)
    it('adds nothing where people cannot add rows', () => { for (const n of Object.keys(apps)) expect(rule(apps[n]!)).toEqual([]) })
  })
  it('catches a change that adds an admin flag people can set themselves', async () => {
    const add = 'alter table public.profiles add column is_admin boolean not null default false;'
    const r = await change('crewboard', add); expect([r.outcome, moved(r, 'looser')]).toEqual(['opens', ['profiles.self-update.other']])
    const safe = await change('crewboard', `${add} revoke update on public.profiles from authenticated; grant update (full_name, business_name) on public.profiles to authenticated;`)
    expect([safe.outcome, safe.notes]).toEqual(['clear', []])
  }, 30_000)
})
