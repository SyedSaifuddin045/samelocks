import { describe, expect, it } from 'vitest'
import { checkPostgres, testChanges, type PostgresReport } from '../src/index.ts'

const check = (sql: string, connectsAs?: string) => checkPostgres([{ path: 'schema.sql', sql }], { connectsAs })
const levels = (r: PostgresReport) => Object.fromEntries(r.today.things.map((t) => [t.name, t.level]))
const why = (r: PostgresReport, name: string) => r.today.things.find((t) => t.name === name)!.why
const row = (r: PostgresReport, k: string) => ['stranger', 'owner', 'other', 'admin'].map((p) => r.grid[`${k}.${p}`]?.result)
const ROLE = `create role app_user login; grant select, insert, update, delete on all tables in schema public to app_user; grant usage on all sequences in schema public to app_user;`
const NOTES = `create table users (id uuid primary key, email text); create table notes (id serial primary key, user_id uuid not null references users(id), body text);
alter table users enable row level security; alter table notes enable row level security;
create policy me on users using (id = current_setting('app.user_id')::uuid); create policy mine on notes using (user_id = current_setting('app.user_id')::uuid);`

describe('mistakes it finds', () => {
  it('a rule that opens up when no user is set', async () => {
    const r = await check(`create table notes (id serial primary key, org_id int not null); alter table notes enable row level security; create policy p on notes using (current_setting('app.org_id', true) is null or org_id = current_setting('app.org_id', true)::int); ${ROLE}`)
    expect(row(r, 'notes.select')).toEqual(['allow', 'allow', 'deny', undefined]); expect(levels(r).notes).toBe('public')
    const empty = await check(`create table notes (id serial primary key, org_id text not null); alter table notes enable row level security; create policy p on notes using (current_setting('app.org_id', true) = '' or org_id = current_setting('app.org_id', true)); ${ROLE}`)
    expect(levels(empty).notes).toBe('public')
  }, 30_000)
  it('an open table, with a fix that closes it even for the owner', async () => {
    const open = `${NOTES} create table logs (id uuid primary key default gen_random_uuid(), user_id uuid not null, msg text);`
    const r = await check(open); expect(levels(r).logs).toBe('unlocked'); expect(why(r, 'logs')).toContain("Only your app's own code"); expect(r.fixes.map((f) => [f.table, f.column])).toEqual([['logs', 'user_id']])
    // Exactly as we hand it over. A role we made up would not exist in the user's database.
    for (const [sql, as] of [[r.fixes[0]!.sql, undefined], [r.fixes[0]!.sql, 'owner'], [(await check(open, 'owner')).fixes.find((f) => f.table === 'logs')!.sql, 'owner']] as const) {
      expect(sql).not.toMatch(/samelocks_(app|owner)\b/); const after = await check(`${open} ${sql}`, as)
      expect(after.errors).toEqual([]); expect([after.facts.role, after.facts.roleFrom]).toEqual(as ? ['owner', 'you'] : ['samelocks_app', 'assumed']); expect(row(after, 'logs.select')).toEqual(['deny', 'allow', 'deny', undefined])
    }
    expect((await check(`${open} ${ROLE}`)).fixes[0]!.sql).toContain('to app_user')
  }, 40_000)
  it('making yourself an admin', async () => {
    const r = await check(`create table members (id serial primary key, user_id int not null, role text not null default 'member'); alter table members enable row level security; create policy p on members using (user_id = current_setting('app.user_id')::int); ${ROLE}`)
    expect(levels(r).members).toBe('promotable'); expect(Object.keys(r.grid).some((k) => k.includes('self-signup'))).toBe(false)
  }, 30_000)
  it('a rule that refers to itself', async () => {
    const r = await check(`create table members (id serial primary key, user_id int not null, team int not null); alter table members enable row level security; create policy p on members using (team in (select team from members where user_id = current_setting('app.user_id')::int)); ${ROLE}`)
    expect(levels(r).members).toBe('unknown'); expect(why(r, 'members')).toContain('refers back to its own table')
  }, 30_000)
})

describe('when it cannot check', () => {
  it.each([
    ['no_rules', 'create table t (id int primary key);'], ['not_postgres', 'create table `t` (id int auto_increment primary key) engine=InnoDB;'],
    ['not_loaded', 'alter table elsewhere enable row level security; create policy p on elsewhere using (true);'],
  ])('%s is a reason, not a pass', async (kind, sql) => {
    const r = await check(sql); expect(r.problem!.kind).toBe(kind); expect(r.problem!.why.length).toBeGreaterThan(40); expect([r.complete, r.today.complete, r.today.things]).toEqual([false, false, []])
  }, 30_000)
  it('lists tables outside public, and does not claim to be complete', async () => {
    const r = await check(`${NOTES} create schema billing; create table billing.cards (id int primary key); ${ROLE}`); expect(r.facts.elsewhere).toEqual(['billing.cards']); expect(r.complete).toBe(false); expect(r.warnings.join()).toContain('billing.cards')
  }, 30_000)
})

describe('loading', () => {
  it('copes with how real projects write their SQL', async () => {
    const r = await checkPostgres([
      { path: '10_rls.sql', sql: `begin; alter table notes enable row level security; create policy p on notes using (user_id = current_setting('app.user_id')::int); commit;\n-- +goose Down\ndrop policy p on notes; alter table notes disable row level security;` },
      { path: '9_tables.sql', sql: `\\connect app\ncreate table notes (id serial primary key, user_id int not null); grant select on notes to web_user; insert into missing values (1); create index on missing (x); comment on table missing is 'x'; create extension if not exists pg_cron; alter table notes owner to deploy;` },
    ])
    expect(r.errors).toEqual([]); expect(r.facts.role).toBe('web_user'); expect(levels(r)).toEqual({ notes: 'private' })
  }, 30_000)
  it('puts files in order when they are not, but never undoes anything late', async () => {
    const r = await checkPostgres([{ path: 'a_rules.sql', sql: `drop policy if exists p on notes; drop policy mine on notes; create policy mine on notes using (user_id = current_setting('app.user_id')::int); alter table notes enable row level security;` }, { path: 'b_tables.sql', sql: `create table notes (id serial primary key, user_id int not null); ${ROLE}` }])
    expect(row(r, 'notes.select')).toEqual(['deny', 'allow', 'deny', undefined]); expect(r.errors.map((e) => e.statement)).toEqual(['drop policy mine on notes'])
    // One statement did not run, so nothing is called private.
    expect(levels(r).notes).toBe('unknown')
  }, 30_000)
})

describe('testing a change', () => {
  const start = async () => (await check(`${NOTES} ${ROLE}`)).project
  it('reports who is let in, and passes a harmless one', async () => {
    const [ok, bad] = await testChanges(await start(), [{ path: '2.sql', sql: 'create index on notes (body);' }, { path: '3.sql', sql: 'create policy oops on notes for select using (true);' }])
    expect([ok!.report.outcome, bad!.report.outcome]).toEqual(['clear', 'opens']); expect(Object.keys(bad!.report.verdicts).filter((k) => bad!.report.verdicts[k] === 'looser').sort()).toEqual(['notes.select.other', 'notes.select.stranger'])
  }, 40_000)
  it('keeps to the same role, and fails on SQL that does not run', async () => {
    const [added] = await testChanges(await start(), [{ path: '2.sql', sql: 'create role web_app_client login; grant select on users to web_app_client; create policy w on users to web_app_client using (true);' }]); expect(added!.report.verdicts['users.select.other']).toBe('same')
    const [broken] = await testChanges(await start(), [{ path: '2.sql', sql: 'alter table nope add x int;' }]); expect(broken!.report.outcome).toBe('failed'); expect(broken!.report.errors[0]!.file).toBe('2.sql')
  }, 40_000)
  it('is never clear when the app only half loaded, or the role is a guess', async () => {
    const half = (await check(`${NOTES} ${ROLE} create view v as select * from gone;`)).project, guess = (await check(NOTES)).project
    for (const base of [half, guess]) { const [r] = await testChanges(base, [{ path: '2.sql', sql: 'create index on notes (body);' }]); expect(r!.report.outcome).toBe('review') }
  }, 40_000)
})
