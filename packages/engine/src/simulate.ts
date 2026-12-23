import { PGlite } from '@electric-sql/pglite'
import { citext } from '@electric-sql/pglite/contrib/citext'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp'
import { parseFile, type Statement } from './sql.ts'
import { unsupported } from './translate.ts'
import type { SqlFile } from './types.ts'

export interface LoadError { file: string; line: number; statement: string; message: string }
export interface World { db: PGlite; kind: 'supabase' | 'amplify'; ids: { owner: string; other: string; admin: string }; errors: LoadError[] }

const COMMON = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create role app_admin nologin;
create schema auth; create schema extensions;
grant usage on schema auth, extensions to public; grant usage on schema public to anon, authenticated; grant usage, create on schema public to app_admin;
set search_path = "$user", public, extensions;
-- Installed up front, so "create extension if not exists" succeeds without superuser, as it does on Amplify.
create extension "uuid-ossp" with schema extensions; create extension pg_trgm with schema extensions; create extension citext with schema extensions;
create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.role', true), ''), 'anon') $$;
create function auth.email() returns text language sql stable as $$ select nullif(current_setting('request.email', true), '') $$;
create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('sub', nullif(current_setting('request.uid', true), ''), 'role', auth.role(), 'email', auth.email()) $$;`

/** Supabase as it behaves for these projects: uuid users, and tables open to both roles until RLS says otherwise. */
const SUPABASE = `${COMMON}
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}', created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;`

/** Amplify's documented rules, checked against its own local backend. See docs/evidence/03. */
const AMPLIFY = `${COMMON}
create table auth."user" (id text primary key, name text, email text, "emailVerified" boolean, "createdAt" timestamptz default now());
create function auth.uid() returns text language sql stable as $$ select nullif(current_setting('request.uid', true), '') $$;
grant select, references on auth."user" to app_admin;
alter default privileges revoke execute on functions from public;
alter default privileges for role app_admin revoke execute on functions from public;
create function auth.on_create() returns event_trigger language plpgsql as $$
declare o record; begin
  for o in select * from pg_event_trigger_ddl_commands() where schema_name = 'public' loop
    if o.object_type = 'table' then execute format('alter table %s enable row level security', o.object_identity); end if;
    if o.object_type = 'view' then execute format('alter view %s set (security_invoker = true)', o.object_identity); end if;
  end loop;
end $$;
grant execute on function auth.on_create() to app_admin;
create event trigger lock_new on ddl_command_end when tag in ('CREATE TABLE', 'CREATE VIEW') execute function auth.on_create();`

const boot = async (sql: string) => { const db = new PGlite({ extensions: { uuid_ossp, pg_trgm, citext } }); await db.exec(sql); return db }

export async function loadSource(files: SqlFile[]): Promise<World> {
  const db = await boot(SUPABASE), errors: LoadError[] = []
  for (const f of [...files].sort((a, b) => (a.path < b.path ? -1 : 1))) for (const s of await parseFile(f)) {
    if (unsupported(s)) continue
    try { await db.exec(s.text) } catch (e) { errors.push({ file: s.file, line: s.line, statement: s.text.slice(0, 120), message: (e as Error).message }) }
  }
  const ids = { owner: '00000000-0000-4000-8000-00000000000a', other: '00000000-0000-4000-8000-00000000000b', admin: '00000000-0000-4000-8000-00000000000c' }
  await db.exec(`set session_replication_role = replica; insert into auth.users (id, email) values ('${ids.owner}', 'owner@example.com'), ('${ids.other}', 'other@example.com'), ('${ids.admin}', 'admin@example.com'); set session_replication_role = origin;`)
  return { db, kind: 'supabase', ids, errors }
}

/** Loads migrations the way Amplify does: one transaction per file, as a role that is not a superuser. */
export async function loadTarget(files: SqlFile[]): Promise<World> {
  const db = await boot(AMPLIFY), errors: LoadError[] = []
  for (const f of files) {
    let current: Statement | undefined
    await db.exec('begin; set local role app_admin')
    try {
      for (current of await parseFile(f)) {
        // Migrations may create schemas. PGlite cannot grant that on its own database, so hand the schema over instead.
        if (current.kind === 'CreateSchemaStmt') await db.exec(`reset role; ${current.text}; alter schema "${current.node.schemaname}" owner to app_admin; set local role app_admin`)
        else await db.exec(current.text)
      }
      await db.exec('commit')
    } catch (e) {
      await db.exec('rollback')
      errors.push({ file: f.path, line: current?.line ?? 0, statement: current?.text.slice(0, 120) ?? '', message: (e as Error).message })
    }
  }
  const ids = { owner: 'yVuc9fMRvPf0aeLvZgLvFpsC4jPERjTa', other: 'yVuc9fMRvPf0aeLvZgLvFpsC4jPERjTb', admin: 'yVuc9fMRvPf0aeLvZgLvFpsC4jPERjTc' }
  await db.exec(`insert into auth."user" (id, email) values ('${ids.owner}', 'owner@example.com'), ('${ids.other}', 'other@example.com'), ('${ids.admin}', 'admin@example.com')`)
  return { db, kind: 'amplify', ids, errors }
}
