/**
 * Reads real databases on a real Postgres server, over an encrypted connection,
 * and checks that the answer is the same as for the SQL they were made from.
 *   node test/live-database.mts postgresql://postgres:local-test@127.0.0.1:55432/postgres
 * Add the name of a case to run only that one.
 * Use a throwaway server: this makes databases and roles, and drops them again.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { checkPostgres, checkProject, checkSupabase } from '@samelocks/engine'
import pg from 'pg'
import { unsupported } from '../../engine/src/rules.ts'
import { parseFile } from '../../engine/src/sql.ts'
import { readDatabase } from '../src/database.ts'

const admin = process.argv[2]!, at = (db: string, user?: string) => { const u = new URL(admin); u.pathname = `/${db}`; if (user) { u.username = user; u.password = 'reader' } return u.href }
const sql = async (db: string, text: string) => { const c = new pg.Client({ connectionString: at(db), ssl: { rejectUnauthorized: false } }); await c.connect(); try { await c.query(text) } finally { await c.end() } }
// The same stand-in for each host that the engine uses, without the parts that need a superuser's hosted extras.
const source = readFileSync(new URL('../../engine/src/simulate.ts', import.meta.url), 'utf8'), part = (n: string) => new RegExp('const ' + n + ' = `([\\s\\S]*?)`\\n').exec(source)![1]!
const roles = `drop role if exists anon, authenticated, service_role, app_admin, app_user, auditor, reader;`, host = (n: string) => part(n).replace('${COMMON}', () => part('COMMON')).replace('-- EXTENSIONS', '')
const sample = (n: string) => { const dir = new URL(`../../../samples/${n}/supabase/migrations/`, import.meta.url); return readdirSync(dir).sort().map((f) => ({ path: `supabase/migrations/${f}`, sql: readFileSync(new URL(f, dir), 'utf8') })) }

const NARROW = `create table public.notes (id bigint generated always as identity primary key, owner_id uuid not null references auth.users(id) on delete cascade, body text not null default 'x' check (body <> ''), size int generated always as (length(body)) stored);
create table public.wide (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id));
alter table public.notes enable row level security; create policy "it's mine" on public.notes for all to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
revoke all on public.wide from anon; revoke delete on public.wide from authenticated;
create function public.how_many() returns bigint language sql security definer set search_path = '' as $$ select count(*) from public.wide $$; revoke execute on function public.how_many() from public, anon;`
const ODD = `create role app_user nologin; create role auditor nologin bypassrls; create type mood as enum ('ok', 'it''s bad'); create domain short as text check (length(value) < 50);
create table people (id serial primary key, "Full Name" short, feeling mood default 'ok'); create table logs (person_id int not null, day date not null, note text, primary key (person_id, day)) partition by range (day);
create table logs_26 partition of logs for values from ('2026-01-01') to ('2027-01-01'); create table notes (id serial primary key, person_id int not null references people(id), body text);
create function me() returns int language plpgsql stable as $$ begin return nullif(current_setting('app.user_id', true), '')::int; end $$;
alter table people enable row level security; alter table notes enable row level security; alter table notes force row level security; alter table logs enable row level security;
create policy p on people using (id = me()); create policy n on notes using (person_id = me()); create policy r on notes as restrictive for delete using (body <> 'keep'); create policy l on logs for select to app_user using (person_id = me());
create view mine with (security_invoker = true) as select * from notes; create view everyones as select id, body from notes; create unique index one_body on notes (person_id, lower(body));
grant select, insert, update, delete on people, notes to app_user; grant select on logs, mine, everyones to app_user; grant usage on all sequences in schema public to app_user; grant select on people to auditor;`
const AMPLIFY = `create table public.memos (id uuid primary key default gen_random_uuid(), user_id text not null references auth."user"(id) on delete cascade, body text);
create policy mine on public.memos to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid())); grant select, insert on public.memos to authenticated;
create table public.board (id uuid primary key default gen_random_uuid(), user_id text not null, body text); alter table public.board disable row level security; grant select on public.board to anon, authenticated;`

const cases = [...['crewboard', 'team-roles', 'chat'].map((n) => ({ name: n, prelude: host('SUPABASE'), files: sample(n), check: checkSupabase })),
  { name: 'narrow grants', prelude: host('SUPABASE'), files: [{ path: 'supabase/migrations/1_a.sql', sql: NARROW }], check: checkSupabase },
  { name: 'plain Postgres', prelude: '', files: [{ path: 'a.sql', sql: ODD }], check: (f: typeof files) => checkPostgres(f) },
  { name: 'Amplify', prelude: host('AMPLIFY'), files: [{ path: 'migrations/20260101000000_a.sql', sql: AMPLIFY }], check: checkProject }]
const files: { path: string; sql: string }[] = []
let bad = 0
const only = process.argv[3]
for (const c of cases.filter((x) => !only || x.name === only)) {
  const db = 'live_check'
  await sql('postgres', `drop database if exists ${db} with (force)`); await sql('postgres', roles)
  await sql('postgres', `drop database if exists ${db} with (force)`); await sql('postgres', `create database ${db}`)
  try {
    await sql(db, `${c.prelude}; create role reader login password 'reader'`)
    // File storage and scheduled jobs come from the host. The engine leaves those lines out too.
    for (const f of c.files) await sql(db, c.name === 'chat' ? (await parseFile(f)).filter((x) => !unsupported(x)).map((x) => x.text).join(';\n') : f.sql)
    // Read once as the administrator and once as someone with no rights at all. The structure is the same for both.
    const live = await readDatabase(at(db), { anywhere: true }), low = await readDatabase(at(db, 'reader'), { anywhere: true })
    const [a, b] = [await c.check(c.files), await c.check(live.files)], plain = (g: typeof a.grid) => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.result]))
    const x = plain(a.grid), y = plain(b.grid), keys = new Set([...Object.keys(x), ...Object.keys(y)]), wrong = [...keys].filter((k) => x[k] !== y[k])
    if (wrong.length || b.errors.length || low.files[0]!.sql !== live.files[0]!.sql) { bad++; console.log(live.files[0]!.sql, b.errors, wrong.map((k) => `${k}: file ${x[k]}, live ${y[k]}`)) }
    console.log(`${c.name}: ${live.kind}, ${live.tables} tables, ${keys.size - wrong.length} of ${keys.size} the same, ${b.errors.length} errors`)
  } finally { await sql('postgres', `drop database if exists ${db} with (force)`) }
}
await sql('postgres', roles)
process.exit(bad ? 1 : 0)
