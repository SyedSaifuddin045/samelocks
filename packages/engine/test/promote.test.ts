import { beforeAll, describe, expect, it } from 'vitest'
import { check, testChange, type ChangeReport, type Report } from '../src/index.ts'
import { sample } from './helpers.ts'

const apps: Record<string, Report> = {}
beforeAll(async () => { for (const n of ['crewboard', 'team-roles', 'chat']) apps[n] = await check(sample(n).sql, { acceptOwnerPolicies: ['invoices'] }) }, 60_000)
const change = (app: string, sql: string) => testChange({ translation: apps[app]!.translation, change: sql })
const moved = (r: ChangeReport, v: string) => Object.keys(r.verdicts).filter((k) => r.verdicts[k] === v)
const levels = (r: Report) => Object.fromEntries(r.today.things.map((t) => [t.name, t.level]))
const app = (sql: string) => check([{ path: '1.sql', sql }])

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
