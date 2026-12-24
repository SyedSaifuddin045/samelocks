import { buildCatalog, type Catalog, type Fn } from './catalog.ts'
import { isMe } from './exposure.ts'
import { boot, canInstall, type AppIdentity, type Ids, type LoadError, type World } from './simulate.ts'
import { fnName, names, parseFile, parseSnippet, type Node, type Statement } from './sql.ts'
import { CLAIMS, Tracer, constant, settingCall } from './trace.ts'
import { USER_ID_NAMES } from './translate.ts'
import type { Callable, SqlFile, Translation } from './types.ts'

/**
 * Any Postgres app that keeps its access rules in the database.
 *
 * There is no fixed way to say who is asking. Apps fill in a setting such as
 * `app.user_id`, pass login claims, or use a function their host provides. So we
 * load the app, read its rules back from the database, and follow each setting
 * to the columns it is compared with. Names only break ties.
 */
export interface PostgresOptions {
  /** The role the app connects as, or `owner` for the one that runs the migrations. Worked out from the SQL when it can be. */
  connectsAs?: string
}
export interface SettingUse { setting: string; means: 'user' | 'group' | 'role' | 'unknown'; columns: string[] }
export interface PostgresFacts {
  /** The role requests were made as. */
  role: string
  /** sql: named in the project. you: given to us. assumed: the project names none, so we made one that does not own the tables. */
  roleFrom: 'sql' | 'you' | 'assumed'
  /** True when the SQL gives that role no access to any table. Hosts often do it outside the SQL, so we assumed full access. */
  grantsAssumed: boolean
  /** Other roles that can reach the tables. They were not tried. */
  otherRoles: string[]
  settings: SettingUse[]
  /** Tables outside `public`, which were not attacked. */
  elsewhere: string[]
}
export type Problem =
  /** No table has access rules, so the app's own code decides who gets in. */
  | 'no_rules'
  /** The SQL turns access rules on, but for tables that did not load, often because they are made in another file. */
  | 'not_loaded'
  /** Written for another database, such as MySQL. */
  | 'not_postgres'
export interface Opened { w: World; userIds: Translation['userIds']; callables: Callable[]; facts: PostgresFacts; problem: Problem | null }

const OWNER = 'samelocks_owner', APP = 'samelocks_app'
const BASE = `create role ${OWNER} nologin; create schema if not exists extensions; grant usage on schema extensions to public; set search_path = "$user", public;
-- EXTENSIONS
`
/** What hosts such as Neon provide. Only made when the project uses it and does not make its own. */
const HOSTED: [RegExp, string][] = [
  [/\bneon_auth\b/i, `create schema if not exists neon_auth; create table neon_auth.users_sync (raw_json jsonb not null default '{}', id text primary key, name text, email text, created_at timestamptz, updated_at timestamptz, deleted_at timestamptz)`],
  ...Object.entries({
    user_id: `text language sql stable as $$ select nullif(current_setting('${CLAIMS}', true), '')::jsonb ->> 'sub' $$`,
    uid: `uuid language sql stable as $$ select (nullif(current_setting('${CLAIMS}', true), '')::jsonb ->> 'sub')::uuid $$`,
    role: `text language sql stable as $$ select nullif(current_setting('${CLAIMS}', true), '')::jsonb ->> 'role' $$`,
    email: `text language sql stable as $$ select nullif(current_setting('${CLAIMS}', true), '')::jsonb ->> 'email' $$`,
    jwt: `jsonb language sql stable as $$ select nullif(current_setting('${CLAIMS}', true), '')::jsonb $$`,
    session: `jsonb language sql stable as $$ select nullif(current_setting('${CLAIMS}', true), '')::jsonb $$`,
  }).map(([f, def]): [RegExp, string] => [new RegExp(`\\bauth\\s*\\.\\s*"?${f}"?\\s*\\(`, 'i'), `create schema if not exists auth; grant usage on schema auth to public; create function auth.${f}() returns ${def}`]),
]
/** Goose, dbmate and sql-migrate keep the steps for undoing a migration at the end of the same file. */
const UNDO = /^--\s*(\+goose\s+down|migrate:down|\+migrate\s+down)\b[\s\S]*/im
const MYSQL = /\bengine\s*=\s*\w+|\bauto_increment\b|^\s*create\s+table\s+(if\s+not\s+exists\s+)?`/im
/** Nothing here says who may do what, and it often cannot run on its own. */
const SKIP = new Set(['TransactionStmt', 'CreatedbStmt', 'DropdbStmt', 'AlterDatabaseStmt', 'AlterDatabaseSetStmt', 'AlterSystemStmt', 'VacuumStmt', 'CheckPointStmt', 'CopyStmt', 'CreateSubscriptionStmt', 'AlterRoleSetStmt'])
/** If one of these fails, nobody gains or loses access. */
const HARMLESS = new Set(['InsertStmt', 'UpdateStmt', 'DeleteStmt', 'TruncateStmt', 'IndexStmt', 'CommentStmt', 'CreateStatsStmt', 'CreatePublicationStmt', 'AlterPublicationStmt'])
const q = (s: string) => `"${s.replaceAll('"', '""')}"`
const lit = (s: string) => `'${s.replaceAll("'", "''")}'`
/** `10_x.sql` comes after `9_x.sql`, as every migration tool has it. */
export const natural = (a: SqlFile, b: SqlFile) => a.path.localeCompare(b.path, 'en', { numeric: true })
const USER_SCHEMAS = `n.nspname !~ '^pg_' and n.nspname not in ('information_schema', 'extensions', 'neon_auth')`

async function load(files: SqlFile[]): Promise<{ db: World['db']; errors: LoadError[] }> {
  const db = await boot(BASE, files, 'public'), errors: LoadError[] = [], text = files.map((f) => f.sql).join('\n')
  for (const [used, sql] of HOSTED) { const name = /create function (auth\.\w+)/.exec(sql)?.[1]; if (used.test(text) && !(name && new RegExp(`create\\s+(or\\s+replace\\s+)?function\\s+"?auth"?\\s*\\.\\s*"?${name.slice(5)}\\b`, 'i').test(text))) await db.exec(sql) }
  let later: Statement[] = []
  const attempt = async (s: Statement, last: boolean) => {
    for (let tries = 0; ; tries++) try { return void (await db.exec(s.text)) } catch (e) {
      const { code, message } = e as { code?: string; message: string }, role = /^role "([^"]+)" does not exist/.exec(message)?.[1]
      // Roles are often made by hand, outside the project.
      if (role && tries < 20) { await db.exec(`create role ${q(role)} nologin`); continue }
      if ((HARMLESS.has(s.kind) && (last || !['42P01', '42703'].includes(code ?? ''))) || (s.kind === 'CreateRoleStmt' && code === '42710') || (s.kind === 'CreateSchemaStmt' && code === '42P06')) return
      // A folder of schema files need not be in order. Removing things late could undo what came after, so that is never retried.
      if (!last && s.kind !== 'DropStmt' && ['42P01', '42883', '42704', '3F000', '42703'].includes(code ?? '')) return void later.push(s)
      errors.push({ file: s.file, line: s.line, statement: s.text.slice(0, 120), message })
      return
    }
  }
  for (const f of files) for (const s of await parseFile(f)) {
    if (s.kind === 'Unreadable') { errors.push({ file: s.file, line: s.line, statement: '', message: s.node.message }); continue }
    if (SKIP.has(s.kind) || (s.kind === 'CreateExtensionStmt' && !canInstall(s.node.extname))) continue
    await attempt(s, false)
  }
  for (let left = Infinity; later.length && later.length < left;) { const now = later; left = now.length; later = []; for (const s of now) await attempt(s, false) }
  for (const s of later) await attempt(s, true)
  // Our own role is a superuser, which skips every rule. Hand everything to an ordinary one, as on a real host.
  await db.exec(`reset session authorization; reset role; reset all; set row_security = on; set search_path = "$user", public, extensions; grant usage, create on schema public to ${OWNER}`)
  const owned = await db.query<{ sql: string }>(`
    select format('alter %s %I.%I owner to ${OWNER}', case x.relkind when 'v' then 'view' when 'm' then 'materialized view' else 'table' end, n.nspname, x.relname) as sql from pg_class x join pg_namespace n on n.oid = x.relnamespace
      where x.relkind in ('r', 'p', 'v', 'm') and x.relowner = 10 and ${USER_SCHEMAS} and not exists (select 1 from pg_depend d where d.objid = x.oid and d.deptype = 'e')
    union all select format('alter schema %I owner to ${OWNER}', n.nspname) from pg_namespace n where n.nspowner = 10 and n.nspname <> 'public' and ${USER_SCHEMAS}
    union all select format('alter routine %s owner to ${OWNER}', x.oid::regprocedure) from pg_proc x join pg_namespace n on n.oid = x.pronamespace where x.prokind in ('f', 'p') and x.proowner = 10 and ${USER_SCHEMAS} and not exists (select 1 from pg_depend d where d.objid = x.oid and d.deptype = 'e')`)
  for (const { sql } of owned.rows) await db.exec(sql)
  return { db, errors }
}

/** The app as the database now holds it, written out as SQL. Rules made in a loop, renamed or dropped along the way all come out right. */
async function readBack(db: World['db']): Promise<Catalog> {
  const sql = (await db.query<{ sql: string }>(`
    with t as (select x.oid, x.relname, n.nspname, x.relkind from pg_class x join pg_namespace n on n.oid = x.relnamespace where ${USER_SCHEMAS} and not exists (select 1 from pg_depend d where d.objid = x.oid and d.deptype = 'e'))
    select 1 as step, format('create table %I.%I (%s)', nspname, relname, (select string_agg(format('%I %s%s', a.attname, format_type(a.atttypid, a.atttypmod), case when a.attgenerated = '' then ' default (' || pg_get_expr(d.adbin, d.adrelid) || ')' end), ', ' order by a.attnum) from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped)) as sql from t where relkind in ('r', 'p')
    union all select 2, format('alter table %I.%I add constraint %I %s', t.nspname, t.relname, k.conname, pg_get_constraintdef(k.oid)) from pg_constraint k join t on t.oid = k.conrelid where k.contype in ('p', 'f')
    union all select 3, format('create view %I.%I as %s', nspname, relname, rtrim(pg_get_viewdef(oid), ';')) from t where relkind = 'v'
    union all select 4, pg_get_functiondef(x.oid) from pg_proc x join pg_namespace n on n.oid = x.pronamespace where x.prokind = 'f' and ${USER_SCHEMAS} and not exists (select 1 from pg_depend d where d.objid = x.oid and d.deptype = 'e')
    union all select 5, pg_get_triggerdef(g.oid) from pg_trigger g join t on t.oid = g.tgrelid where not g.tgisinternal
    union all select 6, format('create policy %I on %I.%I for %s%s%s', p.policyname, p.schemaname, p.tablename, p.cmd, ' using (' || p.qual || ')', ' with check (' || p.with_check || ')') from pg_policies p
    order by 1`)).rows
  // One at a time, so one piece the parser cannot read costs nothing else.
  return buildCatalog((await Promise.all(sql.map((s, i) => parseFile({ path: `${i}`, sql: s.sql })))).flat())
}

const settingOf = (n: Node): string | null => {
  if (n?.TypeCast) return settingOf(n.TypeCast.arg)
  const call = n?.FuncCall && settingCall(fnName(n.FuncCall.funcname), n.FuncCall.args, [])
  if (call) return call.slice(2)
  const e = n?.A_Expr, key = e && constant(e.rexpr), from = e && (e.kind === 'AEXPR_NULLIF' || /^->>?$/.test(names(e.name).at(-1)!)) ? settingOf(e.lexpr) : null
  return from === null ? null : e.kind === 'AEXPR_NULLIF' ? from : key === null ? null : `${from}>${key}`
}

/** Matches expressions that can only stand for the person asking. Anything cleverer is left for a person to read. */
function meaning(known: Set<string>, cat: Catalog): { me: (n: Node) => boolean; helpers: (all: Fn[]) => Promise<Set<string>> } {
  const fns = new Set<string>()
  const direct = (n: Node): boolean => {
    if (n?.TypeCast) return direct(n.TypeCast.arg)
    const name = n?.FuncCall && fnName(n.FuncCall.funcname)
    if (name && !n.FuncCall.args?.length && fns.has(name)) return true
    // The app has its own version of a function hosts provide, and that one was not simple enough.
    if (name?.startsWith('auth.') && [...cat.functions.values()].some((f) => f.name === name)) return false
    if (n?.A_Expr?.kind === 'AEXPR_NULLIF') return constant(n.A_Expr.rexpr) !== null && me(n.A_Expr.lexpr)
    // A fallback other than "nobody" would be a person or group of its own.
    if (n?.CoalesceExpr) { const [first, ...rest] = n.CoalesceExpr.args; return me(first) && rest.every((x: Node) => constant(x) === '' || !!(x.TypeCast?.arg ?? x).A_Const?.isnull) }
    const s = settingOf(n)
    return s !== null && known.has(s)
  }
  const me = (n: Node) => isMe(n, direct)
  const helpers = async (all: Fn[]) => {
    for (let size = -1; size !== fns.size;) {
      size = fns.size
      for (const f of all) if (!f.args.length && !fns.has(f.name)) {
        const only = f.language === 'plpgsql' ? /^\s*begin\s+return\s+([^;]+);\s*end\s*;?\s*$/i.exec(f.body.replace(/--[^\n]*/g, ''))?.[1] : null
        const body = only ? await parseSnippet(`select ${only}`, 0).catch(() => null) : f.parsed
        if (body?.length === 1 && me({ SubLink: { subLinkType: 'EXPR_SUBLINK', subselect: body[0] } })) fns.add(f.name)
      }
    }
    return fns
  }
  return { me, helpers }
}

const NUMBER = /^(int\d?|smallint|bigint|integer|(small|big)?serial\d?|numeric)$/, TEXT = /^(text|varchar|bpchar|citext|name)$/
/** Three people, or three groups, with IDs of the type the app uses. */
function idsFor(types: string[], n: number, email: boolean): Ids | null {
  if (email) return { owner: 'owner@example.com', other: 'other@example.com', admin: 'admin@example.com' }
  if (types.some((t) => t !== 'uuid' && !NUMBER.test(t) && !TEXT.test(t))) return null
  const make = types.some((t) => NUMBER.test(t)) ? (i: number) => String(1000 * (n + 1) + [1, 2, 4][i]!) : types.includes('uuid') ? (i: number) => `0000000${n % 10}-0000-4000-8000-00000000000${'abc'[i]}` : (i: number) => `${n ? `group${n}` : 'user'}_${'abc'[i]}`
  return { owner: make(0), other: make(1), admin: make(2) }
}
const last = (setting: string) => setting.split(/[>.]/).at(-1)!
const userish = (s: string) => (/^(sub|(current_?)?(user|usr|u)_?(id|uuid)?)$/.test(last(s)) ? 3 : /user|account|member|person|customer|agent|profile|subject|actor|author|owner/.test(last(s)) ? 2 : 0)
const ROLEISH = /(^|_)roles?$|^is_?(super_?)?(admin|user|staff)$|admin$|^superuser$/
const HOST_ROLES = /^(anon|authenticated|service_role)$/, POWERFUL = /admin|owner|super|manager|staff|root/i

/** Picks the role that requests arrive as, from what the roles may do and what the rules say. */
async function pickRole(db: World['db'], wanted?: string): Promise<{ stranger: string; user: string; from: PostgresFacts['roleFrom']; others: string[]; opened: boolean }> {
  const roles = (await db.query<{ name: string; bypass: boolean; login: boolean; reach: number; ruled: number }>(`
    select r.rolname as name, r.rolbypassrls as bypass, r.rolcanlogin as login,
      (select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and (has_any_column_privilege(r.oid, c.oid, 'select, insert, update') or has_table_privilege(r.oid, c.oid, 'delete'))) as reach,
      (select count(*)::int from pg_policy p where r.oid = any(p.polroles)) as ruled
    from pg_roles r where r.rolname !~ '^pg_' and not r.rolsuper and r.rolname <> '${OWNER}'`)).rows
  const has = (n: string) => roles.find((r) => r.name === n)
  if (wanted === 'owner') return { stranger: OWNER, user: OWNER, from: 'you', others: [], opened: false }
  if (wanted && wanted !== APP && !has(wanted)) throw new Error(`The SQL has no role called ${wanted}.`)
  const usable = roles.filter((r) => r.reach || r.ruled), anon = roles.find((r) => /^(\w+_)?anon(ymous)?$/i.test(r.name))
  const score = (r: (typeof roles)[number]) => (r.name === 'authenticated' ? 20 : 0) + (r.ruled ? 3 : 0) + (r.login ? 1 : 0) + (/app|web|api|user|client|rls|tenant|member/i.test(r.name) ? 2 : 0) - (r.bypass ? 3 : 0) - (/admin|owner|service|migrat|read_?only|report|backup|super|bypass|worker|system|replic|monitor|authenticator|postgres|deploy|bootstrap/i.test(r.name) ? 6 : 0) + r.reach / 1000
  const best = wanted === APP ? undefined : wanted ? has(wanted)! : usable.filter((r) => r !== anon && score(r) >= 0).sort((a, b) => score(b) - score(a) || (a.name < b.name ? -1 : 1))[0]
  const others = usable.map((r) => r.name).filter((n) => n !== best?.name && n !== anon?.name)
  // Hosts that let browsers reach the database have a role for signed-out visitors, whether or not the SQL mentions it.
  if (best?.name === 'authenticated' && !anon) await db.exec('create role anonymous nologin')
  const stranger = anon?.name ?? (best?.name === 'authenticated' ? 'anonymous' : (best?.name ?? APP)), opened = !!best && !best.reach && !(anon && anon.reach)
  if (!best) await db.exec(`create role ${APP} nologin`)
  if (!best || opened) for (const to of new Set([stranger, best?.name ?? APP].map(q))) for (const { s } of (await db.query<{ s: string }>(`select nspname as s from pg_namespace n where ${USER_SCHEMAS}`)).rows) await db.exec(`grant usage on schema ${q(s)} to ${to}; grant select, insert, update, delete on all tables in schema ${q(s)} to ${to}; grant usage on all sequences in schema ${q(s)} to ${to}`)
  return { stranger, user: best?.name ?? APP, from: !best ? 'assumed' : wanted ? 'you' : 'sql', others, opened }
}

/** Loads the app and works out who is who. The caller closes `w.db`. */
export async function openPostgres(files: SqlFile[], options: PostgresOptions = {}): Promise<Opened> {
  files = files.map((f) => ({ ...f, sql: f.sql.replace(UNDO, '') }))
  if (files.some((f) => MYSQL.test(f.sql)) && !files.some((f) => /row\s+level\s+security/i.test(f.sql))) {
    const db = await boot(BASE, [], 'public')
    return { w: { db, kind: 'postgres', ids: idsFor(['uuid'], 0, false)!, errors: [] }, userIds: {}, callables: [], facts: { role: '', roleFrom: 'assumed', grantsAssumed: false, otherRoles: [], settings: [], elsewhere: [] }, problem: 'not_postgres' }
  }
  const { db, errors } = await load(files)
  try {
    const cat = await readBack(db), tracer = await new Tracer(cat, true).run()
    const columns = [...cat.tables.values()].flatMap((t) => [...t.columns.values()].map((c) => ({ key: `${t.name}.${c.name}`, table: t.name, name: c.name, type: c.type, isArray: c.isArray })))
    const reach = (s: string) => columns.filter((c) => !c.isArray && tracer.same(`s:${s}`, `c:${c.key}`))
    // `a` on its own is only the envelope when `a>b` is read out of it.
    const seen = [...tracer.found].filter((s) => s.includes('.') && ![...tracer.found].some((x) => x.startsWith(`${s}>`))).sort()
    const uses = seen.map((setting) => ({ setting, role: ROLEISH.test(last(setting)), columns: reach(setting), values: tracer.comparedWith(`s:${setting}`) }))
    const people = uses.filter((u) => !u.role && (u.columns.length || userish(u.setting) === 3))
    const rank = (u: (typeof uses)[number]) => Math.max(userish(u.setting), u.columns.some((c) => /^(users?|accounts?|profiles?)\.id$/.test(c.key)) ? 2 : 0) + (u.columns.length ? 0.5 : 0)
    const user = people.filter((u) => rank(u) >= 2).sort((a, b) => rank(b) - rank(a) || b.columns.length - a.columns.length)[0]

    // Settings compared with the same columns say the same thing, so they get the same value.
    const kinds: { settings: string[]; columns: typeof columns; ids: Ids; user: boolean }[] = [], unknown = new Set<string>()
    for (const u of [...(user ? [user] : []), ...people.filter((p) => p !== user)]) {
      const twin = kinds.find((k) => tracer.same(`s:${k.settings[0]}`, `s:${u.setting}`)) ?? (userish(u.setting) === 3 && !u.columns.length ? kinds.find((k) => k.user) : undefined)
      if (twin) { twin.settings.push(u.setting); continue }
      const email = last(u.setting) === 'email', ids = idsFor(u.columns.length ? u.columns.map((c) => c.type) : ['uuid'], kinds.length + (user ? 0 : 1), email)
      if (ids) kinds.push({ settings: [u.setting], columns: [...u.columns], ids, user: u === user })
      else unknown.add(u.setting)
    }
    const userIds: Translation['userIds'] = {}, groups: AppIdentity['groups'] = new Map(), taken = new Set(kinds.flatMap((k) => k.columns.map((c) => c.key)))
    for (const k of kinds) {
      for (const c of k.columns) if (k.user) userIds[c.key] = 'traced'; else groups.set(c.key, k.ids)
      // An open table has no rule to follow, but its columns are usually called the same.
      const same = new Set(k.columns.map((c) => c.name).filter((n) => !/^(id|name|email)$/.test(n))), types = new Set(k.columns.map((c) => c.type))
      for (const c of columns) if (!taken.has(c.key) && !c.isArray && !c.table.includes('.') && types.has(c.type) && (same.has(c.name) || (k.user && USER_ID_NAMES.test(c.name))) && !cat.fks.some((f) => f.table === c.table && f.column === c.name)) {
        taken.add(c.key); k.columns.push(c)
        if (k.user) userIds[c.key] = 'by name'; else groups.set(c.key, k.ids)
      }
    }
    const roles = uses.filter((u) => u.role).map((u) => {
      const own = u.values.filter((v) => !HOST_ROLES.test(v)), hosted = u.setting === `${CLAIMS}>role` && own.length < Math.max(1, u.values.length)
      if (/^is_|admin$|superuser/.test(last(u.setting)) && !own.some((v) => !/^(true|false|on|off|1|0|t|f|yes|no)$/i.test(v))) { const on = own.find((v) => /^(true|on|1|t|yes)$/i.test(v)) ?? 'true'; return { setting: u.setting, admin: on as string | null, plain: ({ on: 'off', 1: '0', t: 'f', yes: 'no' } as Record<string, string>)[on.toLowerCase()] ?? 'false' } }
      return { setting: u.setting, admin: own.find((v) => /admin|super/i.test(v)) ?? own.find((v) => POWERFUL.test(v)) ?? null, plain: hosted ? 'authenticated' : (own.find((v) => !POWERFUL.test(v)) ?? 'user') }
    })
    for (const u of uses) if (!u.role && !kinds.some((k) => k.settings.includes(u.setting))) unknown.add(u.setting)

    const connect = await pickRole(db, options.connectsAs), known = new Set(kinds.flatMap((k) => k.settings))
    const { me, helpers } = meaning(known, cat)
    const session: AppIdentity['session'] = (who) => {
      const out: Record<string, string> = {}, claims: Record<string, Node> = {}
      const put = (setting: string, v: string) => {
        const [name, ...path] = setting.split('>') as [string, ...string[]]
        if (!path.length) { out[name] = v; return }
        let at = (claims[name] ??= {}); for (const p of path.slice(0, -1)) at = at[p] = typeof at[p] === 'object' ? at[p] : {}
        at[path.at(-1)!] = v
      }
      const none = who === 'stranger'
      for (const k of kinds) for (const s of k.settings) put(s, none ? '' : who === 'newcomer' ? (k.user ? (/^\d+$/.test(k.ids.other) ? String(Number(k.ids.other) + 3) : `${k.ids.other.slice(0, -1)}d`) : k.ids.other) : k.ids[who])
      for (const r of roles) put(r.setting, none ? '' : who === 'admin' && r.admin ? r.admin : r.plain)
      const old: Record<string, string> = {}
      // Older hosts pass each claim as its own setting. An app may read either.
      for (const [k, v] of Object.entries(claims[CLAIMS] ?? {})) if (typeof v === 'string') old[`request.jwt.claim.${k}`] = v
      for (const [name, body] of Object.entries(claims)) out[name] = none ? (name === CLAIMS && connect.stranger !== connect.user ? '{"role":"anon"}' : '') : JSON.stringify(name === CLAIMS ? { role: 'authenticated', ...body } : body)
      return { ...old, ...out }
    }
    const helping = await helpers([...cat.functions.values()])
    // `set_user(id)` and the like fill in the settings. They reach no data.
    for (const f of cat.functions.values()) if (/\bset_config\s*\(/i.test(f.body) && !/\b(insert\s+into|update|delete\s+from|from)\b/i.test(f.body)) helping.add(f.name)
    const asks = (column: string) => {
      const k = kinds.find((x) => x.columns.some((c) => c.key === column)), type = columns.find((c) => c.key === column)?.type
      if (!k || !type) return null
      const cast = TEXT.test(type) ? '' : `::${type}`, [name, ...path] = k.settings[0]!.split('>') as [string, ...string[]]
      const hosted = k.settings[0] === `${CLAIMS}>sub` && [...cat.policies].some((p) => /"user_id"/.test(JSON.stringify(p.stmt.node)) && /"auth"/.test(JSON.stringify(p.stmt.node)))
      const value = hosted ? 'auth.user_id()' : `nullif(current_setting(${lit(name)}, true), '')${path.length ? `::json${path.map((p, i) => ` ->${i === path.length - 1 ? '>' : ''} ${lit(p)}`).join('')}` : ''}`
      return `(select ${cast ? `(${value})${cast}` : value})`
    }
    const w: World = { db, kind: 'postgres', errors, ids: kinds.find((k) => k.user)?.ids ?? idsFor(['uuid'], 0, false)!, app: { roles: connect, realRole: [OWNER, APP].includes(connect.user) ? null : connect.user, session, groups, admins: roles.some((r) => r.admin), isMe: me, asks, helpers: helping } }

    const callables = [...cat.functions.values()].filter((f) => f.returns !== 'trigger' && f.returns !== 'event_trigger' && !f.name.includes('.') && !helping.has(f.name)).map((f): Callable => ({ name: f.name, args: f.args.map((a, i) => {
      const at = `a:${f.key}.${i}`, column = tracer.columnFor(at), one = !!user && tracer.same(at, `s:${user.setting}`)
      return { name: a.name, column, userId: one || (!column && !!user && USER_ID_NAMES.test(a.name) && user.columns.some((c) => c.type === a.type)) }
    }) })).filter((f, i, all) => all.findIndex((x) => x.name === f.name) === i)
    const tables = (await db.query<{ name: string; schema: string; on: boolean }>(`select x.relname as name, n.nspname as schema, x.relrowsecurity as on from pg_class x join pg_namespace n on n.oid = x.relnamespace where x.relkind in ('r', 'p') and ${USER_SCHEMAS} and not exists (select 1 from pg_depend d where d.objid = x.oid and d.deptype = 'e') order by 1`)).rows
    const settings: SettingUse[] = [
      ...kinds.flatMap((k) => k.settings.map((setting): SettingUse => ({ setting, means: k.user ? 'user' : 'group', columns: k.columns.map((c) => c.key) }))),
      ...roles.map((r): SettingUse => ({ setting: r.setting, means: 'role', columns: [] })), ...[...unknown].map((setting): SettingUse => ({ setting, means: 'unknown', columns: [] })),
    ]
    const web = connect.user === 'authenticated' && connect.from === 'sql'
    const problem: Problem | null = tables.some((t) => t.on) ? null : files.some((f) => /row\s+level\s+security/i.test(f.sql)) ? 'not_loaded' : web ? null : 'no_rules'
    return { w, userIds, callables, problem, facts: { role: connect.user === OWNER ? 'owner' : connect.user, roleFrom: connect.from, grantsAssumed: connect.opened, otherRoles: connect.others, settings, elsewhere: tables.filter((t) => t.schema !== 'public').map((t) => `${t.schema}.${t.name}`) } }
  } catch (e) { await db.close(); throw e }
}
