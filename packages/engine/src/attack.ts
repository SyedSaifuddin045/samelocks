import { ACTIONS, PEOPLE, cellKey, type Action, type Cell, type Grid, type Person, type Verdict } from './types.ts'
import type { World } from './simulate.ts'

interface Col { table: string; name: string; type: string; category: string; nullable: boolean; has_default: boolean; identity: string; generated: string; labels: string[] | null }
export interface Plan { table: string; cols: Col[]; pk: string[]; fks: Record<string, { table: string; column: string }>; checks: Record<string, string> }

const q = (s: string) => `"${s.replaceAll('"', '""')}"`
const lit = (v: string | null) => (v === null ? 'null' : `'${v.replaceAll("'", "''")}'`)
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
      if (allowed) plan.checks[c.cols[0]!] = allowed[1]!
    }
    return plan
  })
}

/** A believable value for a column. Both databases get the same ones, apart from user IDs. `who` picks whose row it is. */
export function value(plans: Plan[], userIds: Set<string>, w: Pick<World, 'ids'>, table: string, name: string, who: 'owner' | 'other' | 'fresh', depth = 0): string | null | undefined {
  const plan = plans.find((p) => p.table === table), c = plan?.cols.find((x) => x.name === name)
  if (!plan || !c) return undefined
  if (userIds.has(`${table}.${name}`)) return w.ids[who === 'other' ? 'other' : 'owner']
  const fk = plan.fks[name]
  if (fk && depth < 8) return value(plans, userIds, w, fk.table, fk.column, who === 'fresh' ? 'owner' : who, depth + 1)
  const n = { owner: 1001, other: 1002, fresh: 1003 }[who]
  if (plan.checks[name]) return plan.checks[name]
  if (c.labels) return c.labels.at(-1)!
  if (c.type === 'uuid') return `${hash(table).toString(16).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`
  if (/^(json|jsonb)$/.test(c.type)) return '{}'
  if (c.category === 'N') return plan.pk.includes(name) ? String(n) : '1'
  if (c.category === 'S') return plan.pk.includes(name) ? `${table}-${n}` : `sample ${n}`.slice(0, Number(/\((\d+)\)/.exec(c.type)?.[1] ?? 99))
  if (c.category === 'B') return 'false'
  if (c.category === 'D') return '2026-12-24 10:00:00'
  if (c.category === 'A') return '{}'
  if (c.category === 'T') return '1 hour'
  return c.nullable ? null : undefined
}

/** The columns and values of one row, or null when no valid row can be invented. */
export function rowFor(plans: Plan[], userIds: Set<string>, w: Pick<World, 'ids'>, plan: Plan, who: 'owner' | 'other' | 'fresh'): Record<string, string | null> | null {
  const row: Record<string, string | null> = {}
  for (const c of plan.cols) {
    if (c.generated) continue
    const isUser = userIds.has(`${plan.table}.${c.name}`)
    if (who === 'fresh' && !isUser && (c.identity || c.has_default)) continue
    if (c.has_default && !isUser && !plan.pk.includes(c.name) && !plan.fks[c.name]) continue
    const v = value(plans, userIds, w, plan.table, c.name, who)
    if (v === undefined) return null
    row[c.name] = v
  }
  return Object.keys(row).length ? row : null
}

export function insertSql(plans: Plan[], userIds: Set<string>, w: Pick<World, 'ids'>, plan: Plan, who: 'owner' | 'other' | 'fresh'): string | null {
  const row = rowFor(plans, userIds, w, plan, who)
  return row && `insert into public.${q(plan.table)} (${Object.keys(row).map(q).join(', ')}) ${who === 'fresh' ? '' : 'overriding system value '}values (${Object.values(row).map(lit).join(', ')})`
}

export interface Prepared { plans: Plan[]; userIds: Set<string>; unseeded: Map<string, string> }

/** Gives the owner and the other user one row each in every table. */
export async function seed(w: World, userIds: Set<string>): Promise<Prepared> {
  const plans = await readPlans(w), unseeded = new Map<string, string>()
  await w.db.exec('set session_replication_role = replica')
  for (const p of plans) for (const who of ['owner', 'other'] as const) {
    const sql = insertSql(plans, userIds, w, p, who)
    if (!sql) { unseeded.set(p.table, 'could not invent a valid row'); continue }
    try { await w.db.exec(sql) } catch (e) { unseeded.set(p.table, (e as Error).message) }
  }
  await w.db.exec('set session_replication_role = origin')
  return { plans, userIds, unseeded }
}

async function probe(w: World, s: Prepared, plan: Plan, action: Action, person: Person): Promise<{ result: Cell; detail: string }> {
  const keys = plan.pk.length ? plan.pk : plan.cols.filter((c) => s.userIds.has(`${plan.table}.${c.name}`)).map((c) => c.name)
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
    const uid = person === 'stranger' ? '' : w.ids[person], role = person === 'stranger' ? 'anon' : 'authenticated'
    await w.db.exec(`select set_config('request.uid', ${lit(uid)}, true), set_config('request.role', '${role}', true), set_config('request.email', ${lit(uid && `${person}@example.com`)}, true); set local role ${role}`)
    const sql = { select: `select 1 from ${table} where ${where}`, insert: fresh, update: `update ${table} set ${q(settable.name)} = ${q(settable.name)} where ${where}`, delete: `delete from ${table} where ${where}` }[action]
    const r = await w.db.query(sql)
    const count = action === 'select' ? r.rows.length : (r.affectedRows ?? 0)
    return count > 0 ? { result: 'allow', detail: `${count} row` } : { result: 'deny', detail: 'no rows' }
  } catch (e) {
    const { code, message } = e as { code?: string; message: string }
    // Only a permission error is a refusal. Anything else means the probe itself failed.
    return code === '42501' ? { result: 'deny', detail: message } : { result: 'untested', detail: message }
  } finally { await w.db.exec('rollback') }
}

export async function attack(w: World, userIds: Set<string>): Promise<Grid> {
  const s = await seed(w, userIds), grid: Grid = {}
  for (const plan of s.plans) for (const action of ACTIONS) for (const person of PEOPLE) {
    const why = s.unseeded.get(plan.table)
    grid[cellKey(plan.table, action, person)] = why ? { result: 'untested', detail: why } : await probe(w, s, plan, action, person)
  }
  return grid
}

export function compare(source: Grid, target: Grid): Record<string, Verdict> {
  return Object.fromEntries([...new Set([...Object.keys(source), ...Object.keys(target)])].sort().map((k) => {
    const a = source[k]?.result ?? 'untested', b = target[k]?.result ?? 'untested'
    return [k, a === 'untested' || b === 'untested' ? 'untested' : a === b ? 'same' : b === 'allow' ? 'looser' : 'stricter']
  }))
}
