import { describe, expect, it } from 'vitest'
import { check, checkProject, testChanges, understandProject, type ProjectReport } from '../src/index.ts'
import { sample } from './helpers.ts'

const M = (n: number) => `migrations/2027010${n}000000_x.sql`
const project = (...sql: string[]) => checkProject(sql.map((s, i) => ({ path: M(i + 1), sql: s })))
const levels = (r: ProjectReport) => Object.fromEntries(r.today.things.map((t) => [t.name, t.level]))
/** Written the way Amplify's own guide recommends, not by us. */
const ORDERS = `create table public.orders (id bigint generated always as identity primary key, owner_id text not null default auth.uid(), total int not null);
create index orders_owner_idx on public.orders (owner_id); alter table public.orders enable row level security;
create policy "sel" on public.orders for select to authenticated using ((select auth.uid()) = owner_id);
create policy "ins" on public.orders for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "upd" on public.orders for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "del" on public.orders for delete to authenticated using ((select auth.uid()) = owner_id);
grant select, insert, update, delete on public.orders to authenticated;`
const ADMINS = `create table public.admins (user_id text primary key); alter table public.admins enable row level security;
create policy "admins_see_self" on public.admins for select to authenticated using (user_id = (select auth.uid())); grant select on public.admins to authenticated;
create policy "admin_sel" on public.orders for select to authenticated using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));`
const LISTS = `create schema private;
create table public.list_members (list_id bigint not null, user_id text not null references auth."user"(id), primary key (list_id, user_id));
create function private.my_list_ids() returns setof bigint language sql stable security definer set search_path = '' as $$ select list_id from public.list_members where user_id = (select auth.uid()) $$;
grant usage on schema private to authenticated; grant execute on function private.my_list_ids() to authenticated;
create policy "members" on public.list_members for select to authenticated using (list_id in (select private.my_list_ids())); grant select on public.list_members to authenticated;
create function public.taken() returns table (total int) language sql stable security definer set search_path = '' as $$ select total from public.orders $$; grant execute on function public.taken() to authenticated;
create table public.routines (id uuid primary key default gen_random_uuid(), owner_id text not null default auth.uid(), is_public boolean not null default false);
create policy "read" on public.routines for select to anon, authenticated using (is_public or owner_id = (select auth.uid())); grant select on public.routines to anon, authenticated;`

describe('an Amplify project we never translated', () => {
  it.each(['crewboard', 'team-roles', 'chat'])('%s: works out alone what the translation knew', async (name) => {
    const r = await check(sample(name).sql, { acceptOwnerPolicies: ['invoices'] }), alone = await checkProject(r.translation.files)
    expect(alone.errors).toEqual([]); expect(alone.grid).toEqual(r.target); expect(Object.keys(alone.project.userIds).filter((k) => !k.startsWith('private.')).sort()).toEqual(Object.keys(r.translation.userIds).sort())
    expect([...alone.project.callables].sort((a, b) => (a.name < b.name ? -1 : 1))).toEqual([...r.translation.callables].sort((a, b) => (a.name < b.name ? -1 : 1)))
  }, 40_000)
  it("reads the patterns in Amplify's own guide", async () => {
    const r = await project(ORDERS, ADMINS, LISTS)
    expect(r.errors).toEqual([]); expect(r.today.complete).toBe(true); expect(r.fixes).toEqual([])
    // A shared list and a public flag depend on the rows. The rest is worked out by hand from the rules.
    expect(levels(r)).toEqual({ orders: 'conditional', admins: 'private', list_members: 'conditional', routines: 'conditional', taken: 'conditional' })
    expect(['select', 'update'].map((a) => ['owner', 'other', 'admin'].map((p) => r.grid[`orders.${a}.${p}`]!.result))).toEqual([['allow', 'deny', 'allow'], ['allow', 'deny', 'deny']])
  }, 40_000)
  it('finds an open table, and a fix that closes it', async () => {
    const open = `create table public.notes (id uuid primary key default gen_random_uuid(), author_id text not null, body text); alter table public.notes disable row level security; grant select, insert, update, delete on public.notes to anon, authenticated;`
    const r = await project(ORDERS, open)
    expect(levels(r)).toEqual({ notes: 'unlocked', orders: 'private' }); expect(r.today.things[0]!.why).toMatch(/^Access rules were turned off\. Anyone, even signed out/)
    expect(r.fixes).toMatchObject([{ table: 'notes', column: 'author_id' }])
    const after = await project(ORDERS, open, r.fixes[0]!.sql); expect(levels(after)).toEqual({ notes: 'private', orders: 'private' }); expect(after.grid['notes.update.owner']!.result).toBe('allow')
  }, 40_000)
  it('offers no fix when switching access rules on would wake a rule that lets everyone in', async () => {
    const r = await project(`create table public.notes (id uuid primary key default gen_random_uuid(), author_id text not null); create policy old on public.notes for select using (true); alter table public.notes disable row level security; grant select, insert on public.notes to anon, authenticated;`)
    expect([levels(r).notes, r.fixes]).toEqual(['unlocked', []])
  }, 40_000)
  it('finds each common mistake', async () => {
    const own = (rule: string) => `create table public.t (id uuid primary key default gen_random_uuid(), user_id text not null references auth."user"(id), role text not null default 'user'); ${rule}`
    const cases: [string, string][] = [
      [`create policy p on public.t for select to authenticated using (true); grant select on public.t to authenticated;`, 'shared'],
      [`create policy p on public.t for select using (true); grant select on public.t to anon;`, 'public'],
      [`create policy p on public.t for update to authenticated using ((select auth.uid()) = user_id); create policy s on public.t for select to authenticated using ((select auth.uid()) = user_id); grant select, update on public.t to authenticated;`, 'promotable'],
      [`create policy p on public.t for select to authenticated using ((select auth.uid()) = user_id);`, 'private'],
    ]
    for (const [rule, level] of cases) expect(levels(await project(own(rule))).t, rule).toBe(level)
    const view = await project(ORDERS, 'create view public.v with (security_invoker = false) as select * from public.orders; grant select on public.v to anon;'); expect(levels(view).v).toBe('public')
    // A new view follows the rules of whoever looks, so the same view without that setting shows strangers nothing.
    expect((await project(ORDERS, 'create view public.v as select * from public.orders; grant select on public.v to anon;')).grid['v.view.stranger']!.result).toBe('deny')
  }, 60_000)
  it('keeps a view that ignores access rules the same after a move, and does not say otherwise', async () => {
    const r = await check([{ path: '1.sql', sql: `create table public.t (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id)); alter table public.t enable row level security;
create view public.v with (security_invoker = false) as select * from public.t;` }])
    expect([r.source['v.view.stranger']!.seen, r.target['v.view.stranger']!.seen, r.passed]).toEqual([2, 2, true]); expect(r.translation.findings.some((f) => f.what.includes('through view'))).toBe(false)
  }, 40_000)
  it('says nothing is private when it could not all be loaded', async () => {
    const broken = await project(ORDERS, 'create tabel x ();'); expect(broken.errors).toHaveLength(1); expect(broken.today.complete).toBe(false); expect(levels(broken).orders).toBe('unknown')
    const misnamed = await checkProject([{ path: 'migrations/0001_init.sql', sql: ORDERS }]); expect(misnamed.errors[0]!.message).toContain('14 digits'); expect(misnamed.today.counts.private).toBe(0)
    const none = await checkProject([]); expect(none.today.things).toEqual([])
  }, 40_000)
  it('tests its next migration, with no file of ours', async () => {
    const base = await understandProject([{ path: M(1), sql: ORDERS }, { path: M(2), sql: ADMINS }])
    const [good, bad] = await testChanges(base, [{ path: M(3), sql: 'create index on public.orders (total);' }, { path: M(4), sql: 'create policy oops on public.orders for select to authenticated using (true);' }])
    expect([good!.report.outcome, bad!.report.outcome]).toEqual(['clear', 'opens']); expect(Object.keys(bad!.report.verdicts).filter((k) => bad!.report.verdicts[k] === 'looser')).toEqual(['orders.select.other'])
  }, 40_000)
  it("does not take a project's own complete_signup for ours", async () => {
    const r = await project(ORDERS, `create function public.complete_signup(_meta jsonb default '{}') returns bigint language sql stable security definer set search_path = '' as $$ select count(*) from public.orders $$; grant execute on function public.complete_signup(jsonb) to anon;`)
    expect(r.errors).toEqual([]); expect(levels(r).complete_signup).toBe('public')
    const [next] = await testChanges({ ...r.project, callables: [] }, [{ path: M(3), sql: 'select 1;' }]); expect(next!.report.after['complete_signup.call.stranger']!.result).toBe('allow')
  }, 40_000)
})

describe('a table that lists the admins', () => {
  it('does not make everyone an admin', async () => { const r = await project(ORDERS, ADMINS); expect(r.grid['admins.self-insert.other']!.result).toBe('deny'); expect(r.grid['orders.select.other']!.result).toBe('deny') }, 40_000)
  it.each([['admins'], ['app_admins'], ['staff'], ['moderators']])('finds that anyone can add themselves to %s', async (name) => {
    const r = await project(ORDERS, ADMINS.replaceAll('public.admins', `public.${name}`), `create policy j on public.${name} for insert to authenticated with check (user_id = (select auth.uid())); grant insert on public.${name} to authenticated;`)
    expect(levels(r)[name]).toBe('promotable'); expect(r.today.things.find((t) => t.name === name)!.why).toContain(`a row in ${name}`)
  }, 40_000)
  it('notices when anyone can read or empty the list', async () => {
    const r = await project(ORDERS, ADMINS, `create policy r on public.admins for select to authenticated using (true); create policy d on public.admins for delete to authenticated using (true); grant delete on public.admins to authenticated;`)
    expect([r.grid['admins.select.other']!.result, r.grid['admins.delete.other']!.result, r.grid['admins.select.stranger']!.result]).toEqual(['allow', 'allow', 'deny'])
  }, 40_000)
  it('works for Supabase projects too, before and after the move', async () => {
    const r = await check([{ path: '1.sql', sql: `create table public.admins (user_id uuid primary key references auth.users(id)); alter table public.admins enable row level security;
create policy s on public.admins for select using (user_id = auth.uid()); create policy j on public.admins for insert with check (user_id = auth.uid());
create table public.orders (id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id)); alter table public.orders enable row level security;
create policy o on public.orders for select using (owner_id = auth.uid() or exists (select 1 from public.admins a where a.user_id = auth.uid()));` }])
    expect(r.today.things.map((t) => [t.name, t.level])).toEqual([['admins', 'promotable'], ['orders', 'conditional']]); expect(r.passed).toBe(true)
  }, 40_000)
})
