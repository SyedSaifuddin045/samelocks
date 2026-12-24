import { PGlite } from '@electric-sql/pglite'
import { parseFile, type Node, type Statement } from './sql.ts'
import { needless, unsupported } from './rules.ts'
import type { SqlFile } from './types.ts'

export interface LoadError { file: string; line: number; statement: string; message: string }
export interface Ids { owner: string; other: string; admin: string }
export interface World {
  db: PGlite; kind: 'supabase' | 'amplify' | 'postgres'; ids: Ids; errors: LoadError[]
  /** How a plain Postgres app tells the database who is asking. Other kinds always do it the same way. */
  app?: AppIdentity
}
export interface AppIdentity {
  /** The database roles a request runs as, without and with a user. Often the same one. */
  roles: { stranger: string; user: string }
  /** The role to name in SQL we hand over. Null when the role is one we made up, which exists only in our copy. */
  realRole: string | null
  /** Settings to fill in for a person. An empty value means there is no user. */
  session: (who: 'stranger' | 'owner' | 'other' | 'admin' | 'newcomer') => Record<string, string>
  /** Columns that identify something other than the user, such as a company, as `table.column`. */
  groups: Map<string, Ids>
  /** True when a setting marks admins. */
  admins: boolean
  /** Whether an expression in a rule can only mean the person asking, or their group. */
  isMe: (n: Node) => boolean
  /** SQL for the person or group a column names, for writing a fix. */
  asks: (column: string) => string | null
  /** Functions that only say who is asking, so there is nothing in them to reach. */
  helpers: Set<string>
}

const COMMON = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create role app_admin nologin;
create schema auth; create schema extensions;
grant usage on schema auth, extensions to public; grant usage on schema public to anon, authenticated; grant usage, create on schema public to app_admin;
set search_path = "$user", public, extensions;
-- Installed up front, so "create extension if not exists" succeeds without superuser, as it does on Amplify.
-- EXTENSIONS
create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.role', true), ''), 'anon') $$;
create function auth.email() returns text language sql stable as $$ select nullif(current_setting('request.email', true), '') $$;
create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('sub', nullif(current_setting('request.uid', true), ''), 'role', auth.role(), 'email', auth.email()) $$;`

/** Supabase as it behaves for these projects: uuid users, and tables open to both roles until RLS says otherwise. */
const SUPABASE = `${COMMON}
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}', created_at timestamptz default now(), updated_at timestamptz default now(),
  email_confirmed_at timestamptz, confirmed_at timestamptz, last_sign_in_at timestamptz, invited_at timestamptz, banned_until timestamptz, deleted_at timestamptz, encrypted_password text, phone text, phone_confirmed_at timestamptz,
  aud text default 'authenticated', role text default 'authenticated', instance_id uuid, is_anonymous boolean default false, is_super_admin boolean);
create publication supabase_realtime;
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
    -- Only when the migration did not choose. A view that says false still ignores access rules.
    if o.object_type = 'view' and not exists (select 1 from pg_class where oid = o.objid and reloptions::text like '%security_invoker=%') then execute format('alter view %s set (security_invoker = true)', o.object_identity); end if;
  end loop;
end $$;
grant execute on function auth.on_create() to app_admin;
create event trigger lock_new on ddl_command_end when tag in ('CREATE TABLE', 'CREATE VIEW') execute function auth.on_create();`

/** Loaded only when a project asks for them, to keep the download small. */
const EXTENSIONS: Record<string, () => Promise<unknown>> = {
  'uuid-ossp': async () => (await import('@electric-sql/pglite/contrib/uuid_ossp')).uuid_ossp,
  pgcrypto: async () => (await import('@electric-sql/pglite/contrib/pgcrypto')).pgcrypto,
  pg_trgm: async () => (await import('@electric-sql/pglite/contrib/pg_trgm')).pg_trgm,
  citext: async () => (await import('@electric-sql/pglite/contrib/citext')).citext,
  unaccent: async () => (await import('@electric-sql/pglite/contrib/unaccent')).unaccent,
  hstore: async () => (await import('@electric-sql/pglite/contrib/hstore')).hstore,
  ltree: async () => (await import('@electric-sql/pglite/contrib/ltree')).ltree,
  btree_gist: async () => (await import('@electric-sql/pglite/contrib/btree_gist')).btree_gist,
  btree_gin: async () => (await import('@electric-sql/pglite/contrib/btree_gin')).btree_gin,
  fuzzystrmatch: async () => (await import('@electric-sql/pglite/contrib/fuzzystrmatch')).fuzzystrmatch,
  vector: async () => (await import('@electric-sql/pglite/vector')).vector,
}
export const canInstall = (e: string) => e in EXTENSIONS || e === 'plpgsql'
export async function boot(sql: string, files: SqlFile[], schema = 'extensions') {
  const all = files.map((f) => f.sql).join('\n')
  // Supabase installs these two in every project, so migrations use them without asking.
  const wanted = Object.keys(EXTENSIONS).filter((e) => new RegExp(`create\\s+extension[^;]*\\b${e}\\b`, 'i').test(all) || (e === 'uuid-ossp' && /uuid_generate_v/i.test(all)) || (e === 'pgcrypto' && /\b(gen_random_bytes|crypt|gen_salt|digest|hmac)\s*\(/i.test(all)))
  const loaded = await Promise.all(wanted.map(async (e) => [e.replace('-', '_'), await EXTENSIONS[e]!()]))
  const db = new PGlite({ extensions: Object.fromEntries(loaded) })
  await db.exec(sql.replace('-- EXTENSIONS', wanted.map((e) => `create extension "${e}" with schema ${schema};`).join(' ')))
  return db
}

export async function loadSource(files: SqlFile[]): Promise<World> {
  const db = await boot(SUPABASE, files), errors: LoadError[] = []
  for (const f of [...files].sort((a, b) => (a.path < b.path ? -1 : 1))) for (const s of await parseFile(f)) {
    if (s.kind === 'Unreadable') { errors.push({ file: s.file, line: s.line, statement: '', message: s.node.message }); continue }
    if (unsupported(s) || (needless(s) && s.kind !== 'AlterDefaultPrivilegesStmt')) continue
    try { await db.exec(s.text) } catch (e) { errors.push({ file: s.file, line: s.line, statement: s.text.slice(0, 120), message: (e as Error).message }) }
  }
  const ids = { owner: '00000000-0000-4000-8000-00000000000a', other: '00000000-0000-4000-8000-00000000000b', admin: '00000000-0000-4000-8000-00000000000c' }
  // A migration may have left another role in place.
  await db.exec(`reset session authorization; reset role; set session_replication_role = replica; insert into auth.users (id, email) values ('${ids.owner}', 'owner@example.com'), ('${ids.other}', 'other@example.com'), ('${ids.admin}', 'admin@example.com'); set session_replication_role = origin;`)
  return { db, kind: 'supabase', ids, errors }
}

/** Loads migrations the way Amplify does: one transaction per file, as a role that is not a superuser. */
export async function loadTarget(files: SqlFile[]): Promise<World> {
  const db = await boot(AMPLIFY, files), errors: LoadError[] = []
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
