import { ACTIONS, PEOPLE, PROMOTIONS, cellKey, type Action, type Callable, type Cell, type Grid, type Person, type Promotion, type Verdict } from './types.ts'
import type { Ids, World } from './simulate.ts'

interface Col { table: string; name: string; type: string; category: string; nullable: boolean; has_default: boolean; identity: string; generated: string; labels: string[] | null }
export interface Plan { table: string; cols: Col[]; pk: string[]; fks: Record<string, { table: string; column: string }>; checks: Record<string, string>; roleOptions?: Record<string, string[]> }

const q = (s: string) => `"${s.replaceAll('"', '""')}"`
const lit = (v: string | null) => (v === null ? 'null' : `'${v.replaceAll("'", "''")}'`)
type Who = 'owner' | 'other' | 'admin' | 'fresh'
const POWER = /admin|owner|super|moder|manager|staff|editor/i
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

export async function readPlans(w: World): Promise<Plan[]> {
  const cols = (await w.db.query<Col>(`
    select c.relname as table, a.attname as name, format_type(a.atttypid, a.atttypmod) as type, t.typcategory as category, not a.attnotnull as nullable,
      a.atthasdef as has_default, a.attidentity as identity, a.attgenerated as generated,
      (select array_agg(enumlabel::text order by enumsortorder) from pg_enum e where e.enumtypid = t.oid) as labels
    from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped join pg_type t on t.oid = a.atttypid
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') order by c.relname, a.attnum`)).rows
  const cons = (await w.db.query<{ table: string; type: string; cols: string[]; to_table: string; to_schema: string; to_cols: string[]; def: string }>(`
    select c.relname as table, k.contype as type, f.relname as to_table, fn.nspname as to_schema, pg_get_constraintdef(k.oid) as def,
      (select array_agg(attname::text order by o) from unnest(k.conkey) with ordinality u(n, o) join pg_attribute on attrelid = c.oid and attnum = n) as cols,
      (select array_agg(attname::text order by o) from unnest(k.confkey) with ordinality u(n, o) join pg_attribute on attrelid = f.oid and attnum = n) as to_cols
    from pg_constraint k join pg_class c on c.oid = k.conrelid left join pg_class f on f.oid = k.confrelid left join pg_namespace fn on fn.oid = f.relnamespace
    where c.relnamespace = 'public'::regnamespace`)).rows
  return [...new Set(cols.map((c) => c.table))].map((table) => {
    const own = cons.filter((c) => c.table === table), plan: Plan = { table, cols: cols.filter((c) => c.table === table), pk: own.find((c) => c.type === 'p')?.cols ?? [], fks: {}, checks: {} }
    for (const c of own) {
      if (c.type === 'f' && c.to_schema === 'public') c.cols.forEach((col, i) => (plan.fks[col] = { table: c.to_table, column: c.to_cols[i]! }))
      const allowed = c.type === 'c' && c.cols?.length === 1 && /'([^']+)'/.exec(c.def)
      if (allowed) { plan.checks[c.cols[0]!] = allowed[1]!; (plan.roleOptions ??= {})[c.cols[0]!] = [...c.def.matchAll(/'([^']+)'/g)].map((m) => m[1]!) }
    }
    return plan
  })
}

/** Marks who is an admin: `role` or `is_admin` in a table that also holds a user ID. */
function isRoleColumn(plan: Plan, c: Col, userIds: Set<string>) {
  if (!plan.cols.some((x) => userIds.has(`${plan.table}.${x.name}`))) return false
  return c.category === 'B' ? /^is_?(super_?)?admin$/i.test(c.name) : (!!c.labels || c.category === 'S') && /^(\w+_)?role$/i.test(c.name)
}
/** A table such as `admins`, where having a row at all is the power. Only our admin gets one. */
export const isAdminList = (plan: Plan, userIds: Set<string>) => /^(\w+_)?(admins?|administrators?|admin_users|superusers?|super_?admins|staff|moderators?)$/i.test(plan.table) && plan.cols.some((c) => userIds.has(`${plan.table}.${c.name}`)) && !plan.cols.some((c) => isRoleColumn(plan, c, userIds))
/** Who has a row of their own in a table before the attack starts. */
export const rowHolders = (plans: Plan[], userIds: Set<string>, plan: Plan) => isAdminList(plan, userIds) ? (['admin'] as const) : hasAdmin(plans, userIds) ? (['owner', 'other', 'admin'] as const) : (['owner', 'other'] as const)
export const hasAdmin = (plans: Plan[], userIds: Set<string>) => plans.some((p) => isAdminList(p, userIds) || p.cols.some((c) => isRoleColumn(p, c, userIds)))

/** A believable value for a column. Both databases get the same ones, apart from user IDs. `who` picks whose row it is. */
type People = Pick<World, 'ids'> & { app?: Pick<NonNullable<World['app']>, 'groups'> }
export function value(plans: Plan[], userIds: Set<string>, w: People, table: string, name: string, who: Who, depth = 0): string | null | undefined {
  const plan = plans.find((p) => p.table === table), c = plan?.cols.find((x) => x.name === name)
  if (!plan || !c) return undefined
  if (userIds.has(`${table}.${name}`)) return w.ids[who === 'fresh' ? 'owner' : who]
  const group = w.app?.groups.get(`${table}.${name}`)
  if (group) return group[who === 'fresh' ? 'owner' : who]
  const fk = plan.fks[name]
  if (fk && depth < 8) return value(plans, userIds, w, fk.table, fk.column, who === 'fresh' ? 'owner' : who, depth + 1)
  const n = { owner: 1001, other: 1002, fresh: 1003, admin: 1004 }[who]
  if (isRoleColumn(plan, c, userIds)) {
    if (c.category === 'B') return String(who === 'admin')
    const options = c.labels ?? plan.roleOptions?.[name] ?? ['admin', 'user']
    return who === 'admin' ? (options.find((o) => /admin|super/i.test(o)) ?? options.find((o) => POWER.test(o)) ?? options[0]!) : (options.find((o) => !POWER.test(o)) ?? options.at(-1)!)
  }
  // Before the check: `jsonb_typeof(x) = 'object'` is not a list of allowed values.
  if (/^(json|jsonb)$/.test(c.type)) return '{}'
  if (plan.checks[name]) return plan.checks[name]
  if (c.labels) return c.labels.at(-1)!
  if (c.type === 'uuid') return `${hash(table).toString(16).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`
  if (c.category === 'N') return plan.pk.includes(name) ? String(n) : '1'
  if (c.category === 'S') return plan.pk.includes(name) ? `${table}-${n}` : `sample ${n}`.slice(0, Number(/\((\d+)\)/.exec(c.type)?.[1] ?? 99))
  if (c.category === 'B') return 'false'
  if (c.category === 'D') return '2026-12-24 10:00:00'
  if (c.category === 'A') return '{}'
  if (c.category === 'T') return '1 hour'
  if (c.nullable) return null
  if (c.type === 'bytea') return '\\x00'
  if (c.type === 'inet') return '10.0.0.1'
  if (c.type === 'tsvector') return 'sample'
  const size = Number(/^(?:\w+\.)?vector\((\d+)\)$/.exec(c.type)?.[1])
  return size ? `[${Array(size).fill(0).join()}]` : undefined
}

/** The columns and values of one row, or null when no valid row can be invented. */
export function rowFor(plans: Plan[], userIds: Set<string>, w: People, plan: Plan, who: Who): Record<string, string | null> | null {
  const row: Record<string, string | null> = {}
  for (const c of plan.cols) {
    if (c.generated) continue
    const isUser = userIds.has(`${plan.table}.${c.name}`) || !!w.app?.groups.has(`${plan.table}.${c.name}`)
    if (who === 'fresh' && !isUser && (c.identity || c.has_default)) continue
    if (c.has_default && !isUser && !isRoleColumn(plan, c, userIds) && !plan.pk.includes(c.name) && !plan.fks[c.name]) continue
    const v = value(plans, userIds, w, plan.table, c.name, who)
    if (v === undefined) return null
    row[c.name] = v
  }
  return Object.keys(row).length ? row : null
}

export function insertSql(plans: Plan[], userIds: Set<string>, w: People, plan: Plan, who: Who): string | null {
  const row = rowFor(plans, userIds, w, plan, who)
  return row && `insert into public.${q(plan.table)} (${Object.keys(row).map(q).join(', ')}) ${who === 'fresh' ? '' : 'overriding system value '}values (${Object.values(row).map(lit).join(', ')})`
}

const hasSignupStep = async (w: World) => w.kind === 'amplify' && !!(await w.db.query<{ f: string | null }>(`select to_regprocedure('public.complete_signup(jsonb)')::text as f where to_regclass('private.signups') is not null`)).rows[0]?.f

export interface Prepared { plans: Plan[]; userIds: Set<string>; unseeded: Map<string, string>; before?: Record<string, string>; admins?: boolean
  /** What strangers managed before any setting was ever filled in. */
  unset?: Grid }

/** Gives the owner and the other user one row each in every table. */
export async function seed(w: World, userIds: Set<string>): Promise<Prepared> {
  const plans = await readPlans(w), unseeded = new Map<string, string>()
  // Checks such as "end after start" say nothing about who may act, but they reject made-up rows. Both copies drop them.
  const checks = (await w.db.query<{ sql: string }>(`select format('alter table %s drop constraint %I', conrelid::regclass, conname) as sql from pg_constraint where contype = 'c' and connamespace = 'public'::regnamespace and conrelid <> 0 and coninhcount = 0`)).rows
  for (const c of checks) await w.db.exec(c.sql)
  // One transaction, so every `now()` is the same moment. Otherwise a rule such as "sent after you joined" depends on how fast we are.
  await w.db.exec('set session_replication_role = replica; begin')
  for (const p of plans) for (const who of rowHolders(plans, userIds, p)) {
    const sql = insertSql(plans, userIds, w, p, who)
    if (!sql) { unseeded.set(p.table, 'could not invent a valid row'); continue }
    await w.db.exec('savepoint one_row')
    try { await w.db.exec(sql) } catch (e) {
      await w.db.exec('rollback to savepoint one_row')
      // Some tables allow one row only. The owner has it, which is enough unless people try to raise themselves here.
      if (who !== 'owner' && (e as { code?: string }).code === '23505' && !powerColumns(p, userIds).length) continue
      unseeded.set(p.table, (e as Error).message)
    }
  }
  await w.db.exec('commit')
  // These people signed up long ago.
  if (await hasSignupStep(w)) await w.db.exec(`insert into private.signups (user_id) values ${Object.values(w.ids).map((id) => `(${lit(id)})`).join(', ')} on conflict do nothing`)
  await w.db.exec('set session_replication_role = origin')
  return { plans, userIds, unseeded, admins: w.app?.admins }
}

/** Fills in the settings a plain Postgres app would, for one request. */
const request = (w: World, app: NonNullable<World['app']>, who: Person | 'newcomer') => w.db.exec(`${Object.entries(app.session(who)).map(([k, v]) => `select set_config(${lit(k)}, ${lit(v)}, true);`).join(' ')} set local role ${q(who === 'stranger' ? app.roles.stranger : app.roles.user)}`)

async function become(w: World, person: Person, unset = false) {
  if (w.app) return void (await (unset ? w.db.exec(`set local role ${q(w.app.roles.stranger)}`) : request(w, w.app, person)))
  const uid = person === 'stranger' ? '' : w.ids[person], role = person === 'stranger' ? 'anon' : 'authenticated'
  await w.db.exec(`select set_config('request.uid', ${lit(uid)}, true), set_config('request.role', '${role}', true), set_config('request.email', ${lit(uid && `${person}@example.com`)}, true); set local role ${role}`)
}

/** Rules often fail outright when no user is set, such as `current_setting('app.user_id')::uuid`. The request gets nothing. */
const noUser = (w: World, person: Person, e: unknown) => { const { code, message } = e as { code?: string; message: string }; return !!w.app && person === 'stranger' && ((code === '42704' && /^unrecognized configuration parameter/.test(message)) || (code === '22P02' && /: ""$|type json/.test(message))) }
const NO_USER: Grid[string] = { result: 'deny', detail: 'the request fails when no user is set' }

/** How many rows of a view each person sees. Both databases hold the same rows, so the counts compare. */
async function probeView(w: World, view: string, person: Person, unset = false): Promise<Grid[string]> {
  await w.db.exec('begin')
  try {
    const total = (await w.db.query<{ n: number }>(`select count(*)::int as n from public.${q(view)}`)).rows[0]!.n
    if (!total) return { result: 'untested', detail: 'the view is empty with our test rows' }
    await become(w, person, unset)
    const n = (await w.db.query<{ n: number }>(`select count(*)::int as n from public.${q(view)}`)).rows[0]!.n
    return { result: n ? 'allow' : 'deny', detail: `${n} of ${total} rows`, seen: n }
  } catch (e) {
    if (noUser(w, person, e)) return NO_USER
    const { code, message } = e as { code?: string; message: string }
    return { result: code === '42501' ? 'deny' : 'untested', detail: message }
  } finally { await w.db.exec('rollback') }
}

/** Arguments that point at the owner's data, or the reason none could be made. */
export function callArgs(s: Pick<Prepared, 'plans' | 'userIds'>, w: People, f: Callable, types: string[], defaults: number): string[] | string {
  const args: string[] = []
  for (const [i, type] of types.entries()) {
    if (i >= types.length - defaults && !f.args[i]?.userId) break
    const a = f.args[i], [table, column] = a?.column?.split('.') ?? []
    let v: string | null | undefined = a?.userId ? w.ids.owner : table && column ? value(s.plans, s.userIds, w, table, column, 'owner') : undefined
    if (v == null) v = /char|text/.test(type) ? 'sample' : /int|numeric|real|double/.test(type) ? '1' : /bool/.test(type) ? 'true' : /json/.test(type) ? '{}' : /date|time/.test(type) ? '2026-12-24' : undefined
    if (v === undefined) return `could not invent a ${type} for ${a?.name || `argument ${i + 1}`}`
    args.push(v)
  }
  return args
}

/** Calls a function on the owner's data and counts what comes back plus what it changed. */
async function probeCall(w: World, s: Prepared, f: Callable, person: Person, unset = false): Promise<Grid[string] & { refused?: boolean }> {
  const meta = (await w.db.query<{ oid: number; types: string[]; ndef: number; writes: boolean; n: number }>(`select p.oid::int as oid, array(select format_type(t, null) from unnest(p.proargtypes) t) as types, p.pronargdefaults as ndef, p.provolatile = 'v' as writes, count(*) over ()::int as n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proname = ${lit(f.name)}`)).rows
  if (meta.length !== 1) return { result: 'untested', detail: meta.length ? 'several functions share this name' : 'the function did not load' }
  const { types, ndef, writes } = meta[0]!, args = callArgs(s, w, f, types, ndef)
  if (typeof args === 'string') return { result: 'untested', detail: args }
  await w.db.exec('begin')
  try {
    const fingerprint = async () => (await w.db.query<Record<string, string>>(`select ${s.plans.map((p, i) => `(select md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from public.${q(p.table)} t) as t${i}`).join(', ') || '1'}`)).rows[0]!
    // Rolled back every time, so the state before is always the same. A function marked stable cannot write.
    const before = writes ? (s.before ??= await fingerprint()) : {}
    await become(w, person, unset)
    const rows = (await w.db.query<{ r: unknown }>(`select to_jsonb(r) as r from public.${q(f.name)}(${args.map((v, i) => `${lit(v)}::${types[i]}`).join(', ')}) as r`)).rows
    await w.db.exec('reset role')
    const after = writes ? await fingerprint() : {}, changed = Object.keys(before).filter((t) => before[t] !== after[t]).map((t) => s.plans[Number(t.slice(1))]!.table)
    const useful = rows.filter(({ r }) => r !== null && r !== false && r !== '' && r !== 0 && !(typeof r === 'object' && Object.values(r as object).every((x) => x === null))).length
    const seen = useful + changed.length
    return { result: seen ? 'allow' : 'deny', detail: [`returned ${useful} row${useful === 1 ? '' : 's'}`, ...(changed.length ? [`changed ${changed.join(', ')}`] : [])].join(', '), seen }
  } catch (e) {
    if (noUser(w, person, e)) return NO_USER
    const { code, message } = e as { code?: string; message: string }
    return code === '42501' ? { result: 'deny', detail: message } : code === 'P0001' ? { result: 'deny', detail: message, refused: true } : { result: 'untested', detail: message }
  } finally { await w.db.exec('rollback') }
}

async function probe(w: World, s: Prepared, plan: Plan, action: Action, person: Person, unset = false): Promise<Grid[string]> {
  const keys = plan.pk.length ? plan.pk : plan.cols.filter((c) => s.userIds.has(`${plan.table}.${c.name}`)).map((c) => c.name)
  if (!keys.length) keys.push(...plan.cols.filter((c) => w.app?.groups.has(`${plan.table}.${c.name}`)).map((c) => c.name))
  if (!keys.length) return { result: 'untested', detail: 'no key to find the row by' }
  const table = `public.${q(plan.table)}`
  const where = keys.map((k) => `${q(k)} = ${lit(value(s.plans, s.userIds, w, plan.table, k, 'owner') ?? null)}`).join(' and ')
  const settable = plan.cols.find((c) => !c.generated && c.identity !== 'a' && !keys.includes(c.name) && !s.userIds.has(`${plan.table}.${c.name}`)) ?? plan.cols.find((c) => !c.generated && c.identity !== 'a')!
  const fresh = action === 'insert' ? insertSql(s.plans, s.userIds, w, plan, 'fresh') : ''
  if (fresh === null) return { result: 'untested', detail: 'could not invent a valid row' }
  await w.db.exec('begin')
  try {
    // One row per user? Clear it first, or the insert fails on the key and not on the rule.
    if (action === 'insert') { await w.db.exec(`set local session_replication_role = replica`); await w.db.exec(`delete from ${table} where ${where}`); await w.db.exec(`set local session_replication_role = origin`) }
    // Nobody but the admin is on an admin list, so put the owner there to have a row to reach for.
    else if (isAdminList(plan, s.userIds)) { await w.db.exec(`set local session_replication_role = replica`); await w.db.exec(insertSql(s.plans, s.userIds, w, plan, 'owner')!); await w.db.exec(`set local session_replication_role = origin`) }
    await become(w, person, unset)
    const sql = { select: `select 1 from ${table} where ${where}`, insert: fresh, update: `update ${table} set ${q(settable.name)} = ${q(settable.name)} where ${where}`, delete: `delete from ${table} where ${where}` }[action]
    const r = await w.db.query(sql)
    const count = action === 'select' ? r.rows.length : (r.affectedRows ?? 0)
    return count > 0 ? { result: 'allow', detail: `${count} row${count > 1 ? 's' : ''}`, seen: count } : { result: 'deny', detail: 'no rows' }
  } catch (e) {
    const { code, message } = e as { code?: string; message: string }
    // Only a permission error is a refusal. Anything else means the probe itself failed.
    if (code === '42501') return { result: 'deny', detail: message }
    if (noUser(w, person, e)) return NO_USER
    // A rule may raise its own error when no user is set. A trigger can too, but not on a read.
    if (w.app && person === 'stranger' && action === 'select' && code === 'P0001') return NO_USER
    // Postgres checks access rules before keys, so breaking a key means the rules had already let the row through.
    // A trigger can raise the same codes before the rules run, so the error must come from Postgres's own check.
    const { routine, where: context } = e as { routine?: string; where?: string }
    if (!context && /^(ri_ReportViolation|_bt_check_unique|ExecConstraints|ReportNotNullViolationError)$/.test(routine ?? '')) return { result: 'allow', detail: 'permitted, then stopped by a key', seen: 1 }
    return { result: 'untested', detail: message }
  } finally { await w.db.exec('rollback') }
}

/** Stands for the ID of whoever is trying. On an admin list, having your own row is the power. */
export const ME = '(me)'
/** Columns that give their holder power, with the values worth trying to grab. */
export function powerColumns(plan: Plan, userIds: Set<string>): { column: string; values: string[] }[] {
  const me = plan.cols.find((c) => userIds.has(`${plan.table}.${c.name}`))
  if (!me) return []
  if (isAdminList(plan, userIds)) return [{ column: me.name, values: [ME] }]
  return plan.cols.flatMap((c) => {
    if (c.generated || userIds.has(`${plan.table}.${c.name}`)) return []
    if (c.category === 'B') return /^(is_?)?(super_?)?(admin|user_?admin|superuser|staff|moderator)$/i.test(c.name) ? [{ column: c.name, values: ['true'] }] : []
    if (!(c.labels || c.category === 'S') || !/^(\w+_)?role$|^(user|account)_type$|^access_level$/i.test(c.name)) return []
    const known = c.labels ?? plan.roleOptions?.[c.name]
    // With no list of allowed values, `target_role` may be a job title. Only names that clearly mean access count.
    if (!known && !/^((user|app|account|member|team|org|organization|workspace|system|global|site)_)?role$|_type$|_level$/i.test(c.name)) return []
    const values = known ? known.filter((o) => POWER.test(o)) : ['admin', 'owner']
    return values.length ? [{ column: c.name, values }] : []
  })
}

/** Someone who has just signed up. Not one of the seeded people, whose rows were put there for them. */
export const newcomer = (w: Pick<World, 'ids'>) => (/^\d+$/.test(w.ids.other) ? String(Number(w.ids.other) + 3) : `${w.ids.other.slice(0, -1)}d`)
export const DETAILS = { full_name: 'Sam Sample', name: 'Sam Sample', first_name: 'Sam', last_name: 'Sample', username: 'sam', user_name: 'sam', display_name: 'Sam', avatar_url: 'a.png', company_name: 'Sample', phone: '1' }

/** Creates the account the way each platform does. Supabase runs the signup trigger; Amplify runs nothing until the app asks. */
async function signUp(w: World, meta: Record<string, string>, quiet = false) {
  // Plain Postgres has no sign-up of its own: the app's code creates users.
  if (w.kind === 'postgres') return
  const id = lit(newcomer(w)), email = lit('newcomer@example.com')
  if (quiet) await w.db.exec('set local session_replication_role = replica')
  await w.db.exec(w.kind === 'supabase' ? `insert into auth.users (id, email, raw_user_meta_data) values (${id}, ${email}, ${lit(JSON.stringify(meta))})` : `insert into auth."user" (id, email) values (${id}, ${email})`)
  if (quiet) await w.db.exec('set local session_replication_role = origin')
}
const actAs = (w: World, uid: string) => w.app ? request(w, w.app, uid === w.ids.other ? 'other' : 'newcomer') : w.db.exec(`select set_config('request.uid', ${lit(uid)}, true), set_config('request.role', 'authenticated', true), set_config('request.email', 'someone@example.com', true); set local role authenticated`)

/** The same people, but a new user writes rows for themselves and for the group they are in. */
const asOwner = (w: World, me: string): People => ({ ids: { ...w.ids, owner: me }, ...(w.app && { app: { groups: new Map([...w.app.groups].map(([k, v]): [string, Ids] => [k, { ...v, owner: v.other }])) } }) })

/**
 * An ordinary signed-in user tries to give themselves power: by changing their
 * own row, by adding a row for themselves, or by asking for it at sign-up.
 * We look at the stored value afterwards, because a trigger may quietly undo it.
 */
async function promote(w: World, s: Prepared, plan: Plan, route: Promotion): Promise<Grid[string]> {
  const table = `public.${q(plan.table)}`, mine = plan.cols.filter((c) => s.userIds.has(`${plan.table}.${c.name}`)).map((c) => c.name)
  const tries = powerColumns(plan, s.userIds).flatMap((p) => p.values.map((value) => ({ column: p.column, value })))
  const holds = async (uid: string, column: string, value: string) => (await w.db.query(`select 1 from ${table} where (${mine.map((m) => `${q(m)}::text = ${lit(uid)}`).join(' or ')}) and ${q(column)}::text = ${lit(value)}`)).rows.length > 0
  /** Runs one attempt and rolls it back. True means the power was really gained. */
  const attempt = async (fn: () => Promise<boolean>): Promise<{ won?: boolean; code?: string; message?: string; keyed?: boolean }> => {
    await w.db.exec('begin')
    try { return { won: await fn() } } catch (e) {
      const { code, message, routine, where } = e as { code?: string; message: string; routine?: string; where?: string }
      return { code, message, keyed: !where && routine === 'ri_ReportViolation' }
    } finally { await w.db.exec('rollback') }
  }
  const won: string[] = [], unclear: string[] = []
  for (const { column, value: wanted } of tries) {
    const power = wanted !== ME ? wanted : route === 'self-update' ? w.ids.other : newcomer(w), label = wanted === ME ? `a row in ${plan.table}` : `${column} = ${power}`
    if (route === 'self-update') {
      const me = w.ids.other, at = `${(plan.pk.length ? plan.pk : mine).map((k) => `${q(k)} = ${lit(valueFor(k))}`).join(' and ')}`
      const set = (v: string) => async () => { await actAs(w, me); await w.db.query(`update ${table} set ${q(column)} = ${v} where ${at}`); await w.db.exec('reset role'); return holds(me, column, power) }
      const r = await attempt(set(lit(power)))
      if (r.won) won.push(label)
      // A trigger that raises an error is a refusal, but only if it lets an ordinary save through.
      else if (r.won === undefined && r.code !== '42501' && !(r.code === 'P0001' && (await attempt(set(q(column)))).won !== undefined)) unclear.push(r.message!)
    } else if (route === 'self-insert') {
      const me = newcomer(w), row = rowFor(s.plans, s.userIds, asOwner(w, me), plan, 'fresh')
      if (!row) { unclear.push('could not invent a valid row'); continue }
      const all = { ...row, [column]: power }
      const add = (quiet: boolean, finish = false) => async () => {
        await signUp(w, DETAILS, quiet); await actAs(w, me)
        if (finish) await w.db.query(`select public.complete_signup(${lit(JSON.stringify(DETAILS))}::jsonb)`)
        await w.db.query(`insert into ${table} (${Object.keys(all).map(q).join(', ')}) values (${Object.values(all).map(lit).join(', ')})`)
        await w.db.exec('reset role'); return holds(me, column, power)
      }
      let r = await attempt(add(false))
      // On Amplify the app asks for the signup step, so try both before it and after it.
      if (!r.won && !r.keyed && (await hasSignupStep(w))) {
        const later = await attempt(add(false, true))
        if (later.won || later.keyed || (r.won === false || r.code === '42501' || r.code === '23505')) r = later
      }
      if (r.won || r.keyed) { won.push(label); continue }
      // 23505: sign-up already made their row, so there is no second one to add.
      if (r.won === false || r.code === '42501' || r.code === '23505') continue
      // Sign-up itself may have failed with our made-up details. Without it, a refusal still counts, but success would not.
      const why = r.message!; r = await attempt(add(true))
      if (r.won !== false && r.code !== '42501') unclear.push(why)
    } else {
      const me = newcomer(w), join = (meta: Record<string, string>) => async () => {
        await signUp(w, meta)
        if (w.kind === 'amplify') {
          if (!(await hasSignupStep(w))) return false
          await actAs(w, me); await w.db.query(`select public.complete_signup(${lit(JSON.stringify(meta))}::jsonb)`); await w.db.exec('reset role')
        }
        return holds(me, column, power)
      }
      const plain = await attempt(join(DETAILS)), asked = await attempt(join({ ...DETAILS, role: power, [column]: power }))
      // Everyone may start with power, for example as owner of their own team. Only power they asked for counts.
      if (plain.won === undefined) unclear.push(plain.message!)
      else if (!plain.won && asked.won) won.push(label)
    }
  }
  if (won.length) return { result: 'allow', detail: `gained ${won.join(', ')}`, seen: won.length }
  return unclear.length ? { result: 'untested', detail: unclear[0]! } : { result: 'deny', detail: 'no power gained' }

  function valueFor(k: string) { return value(s.plans, s.userIds, w, plan.table, k, 'other') ?? null }
}

type OnCell = (key: string, cell: Grid[string]) => void
const players = (s: Prepared) => PEOPLE.filter((p) => p !== 'admin' || s.admins || hasAdmin(s.plans, s.userIds))
/** Strangers are tried with settings never filled in, and with empty ones. Getting in either way counts. */
const worse = (unset: Grid[string] | undefined, cell: Grid[string]): Grid[string] => (unset && unset.result !== cell.result && (unset.result === 'allow' || (unset.result === 'untested' && cell.result !== 'allow')) ? unset : cell)
/** Every action on one table, by every person. */
export async function attackTable(w: World, s: Prepared, plan: Plan, onCell?: OnCell): Promise<Grid> {
  const grid: Grid = {}, why = s.unseeded.get(plan.table)
  for (const action of ACTIONS) for (const person of players(s)) {
    const key = cellKey(plan.table, action, person)
    grid[key] = why ? { result: 'untested', detail: why } : worse(s.unset?.[key], await probe(w, s, plan, action, person))
    onCell?.(key, grid[key])
  }
  return grid
}

export const attack = async (w: World, userIds: Set<string>, callables: Callable[] = [], onCell?: OnCell): Promise<Grid> => attackSeeded(w, await seed(w, userIds), callables, onCell)
export async function attackSeeded(w: World, s: Prepared, callables: Callable[] = [], onCell?: OnCell): Promise<Grid> {
  const grid: Grid = {}, { userIds } = s
  const put = (key: string, cell: Grid[string]) => { grid[key] = cell; onCell?.(key, cell) }
  const people = players(s)
  const views = (await w.db.query<{ name: string }>(`select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind in ('v', 'm') order by 1`)).rows
  if (w.app) {
    // First of all, because Postgres never quite forgets a setting: afterwards it reads as empty, not as missing.
    s.unset = {}
    for (const plan of s.plans) if (!s.unseeded.has(plan.table)) for (const a of ACTIONS) s.unset[cellKey(plan.table, a, 'stranger')] = await probe(w, s, plan, a, 'stranger', true)
    for (const { name } of views) s.unset[cellKey(name, 'view', 'stranger')] = await probeView(w, name, 'stranger', true)
    for (const f of callables) { const { refused, ...r } = await probeCall(w, s, f, 'stranger', true); s.unset[cellKey(f.name, 'call', 'stranger')] = refused ? { ...r, result: 'deny' } : r }
  }
  for (const plan of s.plans) Object.assign(grid, await attackTable(w, s, plan, onCell))
  for (const plan of s.plans) if (powerColumns(plan, userIds).length) for (const route of PROMOTIONS) {
    if (w.kind === 'postgres' && route === 'self-signup') continue
    const why = s.unseeded.get(plan.table)
    put(cellKey(plan.table, route, 'other'), why ? { result: 'untested', detail: why } : await promote(w, s, plan, route))
  }
  for (const { name } of views) for (const person of people) put(cellKey(name, 'view', person), worse(s.unset?.[cellKey(name, 'view', person)], await probeView(w, name, person)))
  for (const f of callables) {
    const results: Awaited<ReturnType<typeof probeCall>>[] = []
    for (const person of people) results.push(await probeCall(w, s, f, person))
    // A function that refuses everyone may be refusing our made-up arguments, which proves nothing.
    const works = results.some((r) => r.result === 'allow')
    people.forEach((person, i) => { const { refused, ...r } = results[i]!; put(cellKey(f.name, 'call', person), refused && !works ? { ...r, result: 'untested' } : worse(s.unset?.[cellKey(f.name, 'call', person)], r)) })
  }
  return grid
}

export function compare(source: Grid, target: Grid): Record<string, Verdict> {
  return Object.fromEntries([...new Set([...Object.keys(source), ...Object.keys(target)])].sort().map((k): [string, Verdict] => {
    const a = source[k], b = target[k]
    if (!a || !b || a.result === 'untested' || b.result === 'untested') return [k, 'untested']
    if (a.result !== b.result) return [k, b.result === 'allow' ? 'looser' : 'stricter']
    const more = (b.seen ?? 0) - (a.seen ?? 0)
    return [k, more > 0 ? 'looser' : more < 0 ? 'stricter' : 'same']
  }))
}
