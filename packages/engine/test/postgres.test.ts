import { describe, expect, it } from 'vitest'
import { checkPostgres, type PostgresReport } from '../src/index.ts'

const check = (sql: string, connectsAs?: string) => checkPostgres([{ path: 'schema.sql', sql }], { connectsAs })
const levels = (r: PostgresReport) => Object.fromEntries(r.today.things.map((t) => [t.name, t.level]))
const why = (r: PostgresReport, name: string) => r.today.things.find((t) => t.name === name)!.why
const uses = (r: PostgresReport) => Object.fromEntries(r.facts.settings.map((s) => [s.setting, s.means]))
const row = (r: PostgresReport, k: string) => ['stranger', 'owner', 'other', 'admin'].map((p) => r.grid[`${k}.${p}`]?.result)
const ROLE = `create role app_user login; grant select, insert, update, delete on all tables in schema public to app_user; grant usage on all sequences in schema public to app_user;`
const NOTES = `create table users (id uuid primary key, email text); create table notes (id serial primary key, user_id uuid not null references users(id), body text);
alter table users enable row level security; alter table notes enable row level security;
create policy me on users using (id = current_setting('app.user_id')::uuid); create policy mine on notes using (user_id = current_setting('app.user_id')::uuid);`

describe('working out who is asking', () => {
  it.each([
    ['a setting', `current_setting('app.user_id')::int`, 'app.user_id'],
    ['any name at all', `nullif(current_setting('vessel.captain', true), '')::int`, 'vessel.captain'],
    ['login claims', `(current_setting('request.jwt.claims', true)::json ->> 'sub')::int`, 'request.jwt.claims>sub'],
    ['older login claims', `current_setting('request.jwt.claim.sub', true)::int`, 'request.jwt.claims>sub'],
    ['a nested claim', `(current_setting('request.jwt.claims', true)::jsonb -> 'app_metadata' ->> 'uid')::int`, 'request.jwt.claims>app_metadata>uid'],
    ["a host's function", `auth.user_id()::int`, 'request.jwt.claims>sub'],
    ["the app's own function", `whoami()`, 'my.person'],
    ['a function that is not SQL', `whoami_too()`, 'my.person'],
  ])('%s', async (_, me, setting) => {
    const r = await check(`create function whoami() returns int language sql stable as $$ select nullif(current_setting('my.person', true), '')::int $$;
create function whoami_too() returns int language plpgsql stable as $$ begin return nullif(current_setting('my.person', true), '')::int; end $$;
create table notes (id serial primary key, person_ref int not null, body text); alter table notes enable row level security; create policy p on notes using (person_ref = ${me}); ${ROLE}`)
    expect(r.errors).toEqual([]); expect(Object.keys(uses(r))).toContain(setting); expect(row(r, 'notes.select')).toEqual(['deny', 'allow', 'deny', undefined]); expect(levels(r).notes).toBe('private')
  }, 30_000)
  it('tells people from companies, and says so when a rule only checks the company', async () => {
    const r = await check(`create table tenants (id uuid primary key); create table users (id uuid primary key, tenant_id uuid not null references tenants(id));
create table files (id serial primary key, tenant_id uuid not null, user_id uuid not null references users(id)); create table drafts (id serial primary key, tenant_id uuid not null, user_id uuid not null references users(id));
create policy t on files using (tenant_id = current_setting('app.tenant_id')::uuid); create policy d on drafts using (tenant_id = current_setting('app.tenant_id')::uuid and user_id = current_setting('app.user_id')::uuid);
alter table files enable row level security; alter table drafts enable row level security; ${ROLE}`)
    expect(uses(r)).toEqual({ 'app.user_id': 'user', 'app.tenant_id': 'group' }); expect([levels(r).files, levels(r).drafts]).toEqual(['private', 'private'])
    expect(why(r, 'files')).toContain('same tenant_id'); expect(why(r, 'drafts')).toBe('Only the owner got in.')
  }, 30_000)
  it('plays an admin when a setting marks one', async () => {
    const r = await check(`${NOTES} create policy boss on notes for select using (current_setting('app.role', true) = 'superadmin'); ${ROLE}`)
    expect(uses(r)['app.role']).toBe('role'); expect(row(r, 'notes.select')).toEqual(['deny', 'allow', 'deny', 'allow']); expect(row(r, 'notes.delete')).toEqual(['deny', 'allow', 'deny', 'deny'])
  }, 30_000)
  it('follows rules made in a loop', async () => {
    const r = await check(`create table a (id serial primary key, org int not null); create table b (id serial primary key, org int not null);
do $$ declare t text; begin foreach t in array array['a', 'b'] loop execute format('alter table %I enable row level security', t); execute format('create policy iso on %I using (org = current_setting(''app.org'')::int)', t); end loop; end $$; ${ROLE}`)
    expect(levels(r)).toEqual({ a: 'private', b: 'private' }); expect(row(r, 'b.select')).toEqual(['deny', 'allow', 'deny', undefined])
  }, 30_000)
  it('never calls a table private when it could not tell', async () => {
    const r = await check(`create table notes (id serial primary key, who name not null); alter table notes enable row level security; create policy p on notes using (who = current_user); ${ROLE}`)
    expect(levels(r).notes).toBe('unknown'); expect(r.complete).toBe(false); expect(r.warnings.join()).toContain('could not tell how the rules know who is asking')
    // A function that looks someone up may answer with anyone, and a fallback is a person of its own.
    const lookup = await check(`create table notes (id serial primary key, user_id int not null); create table s (id int primary key, user_id int not null); alter table notes enable row level security;
create function me() returns int language sql stable security definer as $$ select user_id from s where user_id = current_setting('app.user_id', true)::int limit 1 $$; create policy p on notes using (user_id = me()); ${ROLE}`)
    expect(levels(lookup).notes).toBe('conditional')
    const fallback = await check(`create table notes (id serial primary key, user_id text not null); alter table notes enable row level security; create policy p on notes using (user_id = coalesce(current_setting('app.user_id', true), 'guest')); ${ROLE}`)
    expect(levels(fallback).notes).toBe('conditional')
  }, 40_000)
  it('does not call a table private when its rule needs a setting we cannot fill in', async () => {
    const r = await check(`${NOTES} drop policy mine on notes; create policy odd on notes using (user_id = current_setting('app.user_id')::uuid and current_setting('app.mode', true) = 'live'); ${ROLE}`)
    expect(uses(r)['app.mode']).toBe('unknown'); expect(levels(r).notes).toBe('unknown'); expect(why(r, 'notes')).toContain('app.mode')
  }, 30_000)
})

describe('the role the app connects as', () => {
  it('says that rules do not hold back the owner, unless they are forced', async () => {
    const unsaid = await check(NOTES), owner = await check(NOTES, 'owner'), forced = await check(`${NOTES} alter table notes force row level security;`, 'owner')
    expect([unsaid.facts.roleFrom, levels(unsaid).notes]).toEqual(['assumed', 'conditional']); expect(unsaid.warnings.join()).toContain('does not say which role')
    expect(levels(owner).notes).toBe('unlocked'); expect(why(owner, 'notes')).toContain('it owns the table'); expect(owner.fixes).toEqual([])
    expect(levels(forced)).toEqual({ notes: 'private', users: 'unlocked' })
  }, 40_000)
  it('uses the role the SQL names, and lists the ones it did not try', async () => {
    const r = await check(`${NOTES} ${ROLE} create role reporting login bypassrls; grant select on notes to reporting;`)
    expect([r.facts.role, r.facts.roleFrom, r.facts.otherRoles, levels(r).notes]).toEqual(['app_user', 'sql', ['reporting'], 'private'])
    const other = await check(`${NOTES} ${ROLE} create role reporting login bypassrls; grant select on notes to reporting;`, 'reporting'); expect(levels(other).notes).toBe('unlocked'); expect(row(other, 'notes.delete')[2]).toBe('deny')
    await expect(check(NOTES, 'nobody')).rejects.toThrow('no role called nobody')
  }, 40_000)
  it('assumes full access when the host makes the grants, and says so', async () => {
    const r = await check(`create table notes (id serial primary key, user_id text not null); create table open (id serial primary key, user_id text not null); alter table notes enable row level security; create policy p on notes to authenticated using ((select auth.user_id()) = user_id);`)
    expect(r.facts).toMatchObject({ role: 'authenticated', grantsAssumed: true }); expect(levels(r)).toEqual({ open: 'unlocked', notes: 'private' }); expect(r.warnings.join()).toContain('We assumed full access')
    expect(r.fixes[0]!.sql).toContain('auth.user_id()'); expect((await check(`create table notes (id serial primary key, user_id text not null); alter table notes enable row level security; create policy p on notes to authenticated using ((select auth.user_id()) = user_id); grant select on notes to authenticated;`)).facts.grantsAssumed).toBe(false)
  }, 40_000)
  it('counts a rule for a group the role belongs to', async () => {
    const r = await check(`create role staff_group; ${NOTES} create policy g on notes for select to staff_group using (body is not null and length(body) > 900); ${ROLE} grant staff_group to app_user;`)
    expect(levels(r).notes).toBe('conditional'); expect(why(r, 'notes')).toContain('"g"')
  }, 30_000)
})
