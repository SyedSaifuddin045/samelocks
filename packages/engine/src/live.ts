import type { SqlFile } from './types.ts'

/**
 * Reads the structure of a running Postgres database as SQL, so it can be
 * checked like any project. It reads the system catalog only, never a row of
 * anyone's data. One statement and one answer, so a person can also run it in
 * their own SQL editor and paste the result, without giving anyone a password.
 */
export type LiveKind = 'supabase' | 'amplify' | 'postgres'
export interface LiveDatabase { kind: LiveKind; files: SqlFile[]; tables: number }

const HOSTED = `'auth', 'storage', 'realtime', 'vault', 'graphql', 'graphql_public', 'extensions', 'pgbouncer', 'pgsodium', 'pgsodium_masks', 'cron', 'net', 'supabase_functions', 'supabase_migrations', '_realtime', '_analytics', '_supavisor', 'neon_auth'`
/** Extensions every host turns on by itself. Nobody chose them, so they are not part of the app. */
const BUILT_IN = `'plpgsql', 'pg_stat_statements', 'pg_graphql', 'supabase_vault', 'pgsodium', 'pgjwt', 'uuid-ossp', 'pgcrypto'`

export const LIVE_QUERY = `with kind as (select case
    when to_regclass('auth.users') is not null and exists (select 1 from pg_roles where rolname = 'anon') then 'supabase'
    when to_regclass('auth."user"') is not null and exists (select 1 from pg_roles where rolname = 'anon') then 'amplify'
    else 'postgres' end as k),
ns as (select n.oid, n.nspname, n.nspacl from pg_namespace n, kind where n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
    and (n.nspname not in (${HOSTED}) or (kind.k = 'postgres' and n.nspname in ('auth', 'storage')))
    and not exists (select 1 from pg_depend d where d.classid = 'pg_namespace'::regclass and d.objid = n.oid and d.deptype = 'e')),
rel as (select c.*, ns.nspname, format('%I.%I', ns.nspname, c.relname) as id from pg_class c join ns on ns.oid = c.relnamespace
    where not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')),
tab as (select * from rel where relkind in ('r', 'p')),
fn as (select p.*, ns.nspname, p.oid::regprocedure::text as id, format('%I.%I(%s)', ns.nspname, p.proname, pg_get_function_identity_arguments(p.oid)) as sig,
    exists (select 1 from pg_type t join pg_class c on c.oid = t.typrelid where t.oid = p.prorettype and c.relkind in ('v', 'm')) as after_views
    from pg_proc p join ns on ns.oid = p.pronamespace where p.prokind in ('f', 'p')
    and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')),
who as (select r.oid, r.rolname, r.rolbypassrls from pg_roles r, kind where not r.rolsuper and r.rolname !~ '^pg_'
    and case when kind.k = 'postgres' then not exists (select 1 from pg_class c join pg_database b on b.datdba = r.oid where b.datname = current_database())
        else r.rolname in ('anon', 'authenticated') end),
acl as (select c.id, 'table' as sort, a.privilege_type as p, a.grantee from rel c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a where c.relkind in ('r', 'p', 'v', 'm') and a.grantee <> c.relowner
    union all select c.id, 'sequence', a.privilege_type, a.grantee from rel c, aclexplode(coalesce(c.relacl, acldefault('s', c.relowner))) a where c.relkind = 'S' and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'i') and a.privilege_type = 'USAGE' and a.grantee <> c.relowner
    union all select f.sig, 'function', a.privilege_type, a.grantee from fn f, aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a where a.grantee <> f.proowner),
piece(step, nth, sql) as (
    select 0, 0, 'set check_function_bodies = off'
    union all select 1, 0, format('create extension if not exists %I', e.extname) from pg_extension e where e.extname not in (${BUILT_IN})
    union all select 2, 0, format('create role %I nologin%s', w.rolname, case when w.rolbypassrls then ' bypassrls' end) from who w, kind where kind.k = 'postgres'
        and (exists (select 1 from acl where acl.grantee = w.oid) or exists (select 1 from pg_policy p where w.oid = any(p.polroles)))
    union all select 3, 0, format('create schema if not exists %I', nspname) from ns where nspname <> 'public'
    union all select 4, 0, format('grant usage on schema %I to %s', ns.nspname, case when a.grantee = 0 then 'public' else quote_ident(w.rolname) end) from ns, aclexplode(ns.nspacl) a left join who w on w.oid = a.grantee where ns.nspname <> 'public' and a.privilege_type = 'USAGE' and (a.grantee = 0 or w.oid is not null)
    union all select 5, t.oid::bigint, format('create type %I.%I as enum (%s)', ns.nspname, t.typname, (select string_agg(quote_literal(e.enumlabel), ', ' order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid)) from pg_type t join ns on ns.oid = t.typnamespace where t.typtype = 'e' and not exists (select 1 from pg_depend d where d.classid = 'pg_type'::regclass and d.objid = t.oid and d.deptype = 'e')
    union all select 6, t.oid::bigint, format('create domain %I.%I as %s%s%s%s', ns.nspname, t.typname, format_type(t.typbasetype, t.typtypmod), ' default ' || t.typdefault, case when t.typnotnull then ' not null' end, (select string_agg(format(' constraint %I %s', k.conname, pg_get_constraintdef(k.oid)), '') from pg_constraint k where k.contypid = t.oid and k.contype = 'c')) from pg_type t join ns on ns.oid = t.typnamespace where t.typtype = 'd' and not exists (select 1 from pg_depend d where d.classid = 'pg_type'::regclass and d.objid = t.oid and d.deptype = 'e')
    union all select 7, c.oid::bigint, format('create type %s as (%s)', c.id, (select string_agg(format('%I %s', a.attname, format_type(a.atttypid, a.atttypmod)), ', ' order by a.attnum) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped)) from rel c where c.relkind = 'c'
    union all select 8, c.oid::bigint, format('create sequence %s', c.id) from rel c where c.relkind = 'S' and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'i')
    union all select 9, t.oid::bigint, case when t.relispartition then format('create table %s partition of %s %s', t.id, (select i.inhparent::regclass from pg_inherits i where i.inhrelid = t.oid), pg_get_expr(t.relpartbound, t.oid))
        else format(E'create table %s (\\n%s\\n)%s', t.id, (select string_agg(format('  %I %s%s%s', a.attname, format_type(a.atttypid, a.atttypmod),
            case when a.attgenerated <> '' then format(' generated always as (%s) stored', pg_get_expr(d.adbin, d.adrelid)) when a.attidentity = 'a' then ' generated always as identity' when a.attidentity = 'd' then ' generated by default as identity' end,
            case when a.attnotnull then ' not null' end), E',\\n' order by a.attnum) from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped),
            case when t.relkind = 'p' then ' partition by ' || pg_get_partkeydef(t.oid) end) end from tab t
    union all select case when f.after_views then 15 else 10 end, f.oid::bigint, rtrim(pg_get_functiondef(f.oid), E'\\n ') from fn f
    union all select 11, t.oid::bigint, format('alter table %s alter column %I set default %s', t.id, a.attname, pg_get_expr(d.adbin, d.adrelid)) from tab t join pg_attribute a on a.attrelid = t.oid join pg_attrdef d on d.adrelid = t.oid and d.adnum = a.attnum where a.attgenerated = '' and not a.attisdropped and not t.relispartition
    union all select case k.contype when 'f' then 13 else 12 end, k.oid::bigint, format('alter table %s add constraint %I %s', t.id, k.conname, pg_get_constraintdef(k.oid)) from pg_constraint k join tab t on t.oid = k.conrelid where k.contype in ('p', 'u', 'c', 'x', 'f') and k.conparentid = 0 and k.conislocal
    union all select 14, c.oid::bigint, format('create %s %s%s as %s', case c.relkind when 'm' then 'materialized view' else 'view' end, c.id, case when c.relkind = 'v' then ' with (' || array_to_string(c.reloptions, ', ') || ')' end, rtrim(pg_get_viewdef(c.oid), '; ')) from rel c where c.relkind in ('v', 'm')
    union all select 16, i.indexrelid::bigint, pg_get_indexdef(i.indexrelid) from pg_index i join rel c on c.oid = i.indrelid where c.relkind in ('r', 'p', 'm') and not c.relispartition and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid and k.contype in ('p', 'u', 'x'))
    union all select 17, g.oid::bigint, pg_get_triggerdef(g.oid) from pg_trigger g where not g.tgisinternal and g.tgparentid = 0 and g.tgfoid in (select oid from fn) and (g.tgrelid in (select oid from rel) or g.tgrelid = to_regclass('auth.users'))
    union all select 18, t.oid::bigint, format('alter table %s enable row level security', t.id) from tab t where t.relrowsecurity
    union all select 18, t.oid::bigint, format('alter table %s disable row level security', t.id) from tab t, kind where kind.k = 'amplify' and not t.relrowsecurity
    union all select 19, t.oid::bigint, format('alter table %s force row level security', t.id) from tab t where t.relforcerowsecurity
    union all select 20, p.oid::bigint, format('create policy %I on %I.%I%s for %s to %s%s%s', p.polname, n.nspname, c.relname, case when p.polpermissive then '' else ' as restrictive' end,
        case p.polcmd when 'r' then 'select' when 'a' then 'insert' when 'w' then 'update' when 'd' then 'delete' else 'all' end,
        case when 0 = any(p.polroles) then 'public' else (select string_agg(quote_ident(r.rolname), ', ' order by r.rolname) from pg_roles r where r.oid = any(p.polroles)) end,
        ' using (' || pg_get_expr(p.polqual, p.polrelid) || ')', ' with check (' || pg_get_expr(p.polwithcheck, p.polrelid) || ')')
        from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace where c.oid in (select oid from tab) or c.oid = to_regclass('storage.objects')
    union all select 21, 0, format('alter publication supabase_realtime add table %I.%I', p.schemaname, p.tablename) from pg_publication_tables p, kind where kind.k = 'supabase' and p.pubname = 'supabase_realtime' and p.schemaname in (select nspname from ns)
    union all select 22, 0, format('revoke all on %s %s from public%s', x.sort, x.id, case when kind.k = 'postgres' then '' else ', anon, authenticated' end) from (select f.sig as id, 'function' as sort from fn f union all select c.id, 'table' from rel c where c.relkind in ('r', 'p', 'v', 'm') union all select c.id, 'sequence' from rel c where c.relkind = 'S' and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'i')) x, kind
        where not (kind.k = 'supabase' and (select count(*) from acl join who w on w.oid = acl.grantee where acl.id = x.id and acl.sort = x.sort and acl.p in ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'EXECUTE', 'USAGE')) = case when x.sort = 'table' then 8 else 2 end)
        and not (kind.k = 'postgres' and x.sort = 'function' and exists (select 1 from acl where acl.id = x.id and acl.sort = 'function' and acl.grantee = 0))
    union all select 23, 0, format('grant %s on %s %s to %s', string_agg(distinct lower(acl.p), ', '), acl.sort, acl.id, case when acl.grantee = 0 then 'public' else quote_ident(w.rolname) end) from acl left join who w on w.oid = acl.grantee, kind
        where (acl.grantee = 0 or w.oid is not null) and acl.p in ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'EXECUTE', 'USAGE')
        and not (kind.k = 'supabase' and acl.grantee <> 0 and (select count(*) from acl b join who w2 on w2.oid = b.grantee where b.id = acl.id and b.sort = acl.sort and b.p in ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'EXECUTE', 'USAGE')) = case when acl.sort = 'table' then 8 else 2 end)
        and not (acl.sort = 'function' and acl.grantee = 0 and kind.k <> 'amplify') group by acl.id, acl.sort, acl.grantee, w.rolname
    union all select 24, 0, format('grant %s (%s) on table %s to %s', lower(a.privilege_type), string_agg(quote_ident(t.attname), ', ' order by t.attnum), c.id, case when a.grantee = 0 then 'public' else quote_ident(w.rolname) end) from rel c join pg_attribute t on t.attrelid = c.oid and t.attacl is not null, aclexplode(t.attacl) a left join who w on w.oid = a.grantee where a.privilege_type in ('SELECT', 'INSERT', 'UPDATE') and (a.grantee = 0 or w.oid is not null) group by c.id, a.privilege_type, a.grantee, w.rolname
)
select json_build_object('samelocks', 1, 'kind', (select k from kind), 'tables', (select count(*) from tab), 'sql', (select string_agg(sql, E';\\n\\n' order by step, nth, sql) || ';' from piece))::text as copy_this`

const LIMIT = 4e6
/** Reads the answer to `LIVE_QUERY`, whether it came from our server or was pasted by a person. Null when it is something else. */
export function readLive(answer: string): LiveDatabase | null {
  // Some editors copy a cell with its column name above it, or as CSV with every quote doubled.
  const from = answer.indexOf('{'), to = answer.lastIndexOf('}')
  if (from < 0 || to < from || answer.length > LIMIT) return null
  const text = answer.slice(from, to + 1)
  for (const t of [text, text.replaceAll('""', '"')]) try {
    const a = JSON.parse(t) as { samelocks?: number; kind?: LiveKind; tables?: number; sql?: string }
    if (a.samelocks !== 1 || typeof a.sql !== 'string' || !['supabase', 'amplify', 'postgres'].includes(a.kind!)) continue
    const name = '20260101000000_your_database.sql'
    return { kind: a.kind!, tables: Number(a.tables) || 0, files: [{ path: a.kind === 'supabase' ? `supabase/migrations/${name}` : `migrations/${name}`, sql: a.sql }] }
  } catch { /* Not this shape. */ }
  return null
}
