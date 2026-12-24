import { loadModule } from 'libpg-query'
import { fnName, names, parseSnippet, type Node } from './sql.ts'
import type { World } from './simulate.ts'
import { ACTIONS, PROMOTIONS, cellKey, type Action, type Callable, type Grid } from './types.ts'

/**
 * Who can get in, for one version of an app.
 *
 * The grid tries fixed rows, so it can miss a rule such as `using (is_public)`.
 * We therefore also read the rules in force, and report every one that could let
 * in someone the rows did not show. Nothing is called private on the grid alone.
 */
export type Level =
  /** Access rules were never turned on, and strangers or any signed-in user get in. */
  | 'unlocked'
  /** An ordinary user can give themselves a powerful role here, such as admin. */
  | 'promotable'
  /** A stranger gets in through a rule or a grant. May be meant. */
  | 'public'
  /** Any signed-in user reaches rows that are not theirs. May be meant. */
  | 'shared'
  /** Our strangers were kept out, but a rule can let in people our rows do not cover. */
  | 'conditional'
  /** Everyone but the owner was refused, and no rule says otherwise. */
  | 'private'
  /** Not tested in full, so nothing is claimed. */
  | 'unknown'
export interface Exposure {
  name: string; kind: 'table' | 'view' | 'function'; level: Level
  /** What each person managed to do to the owner's data. */
  stranger: string[]; other: string[]
  /** How an ordinary user gave themselves a powerful role, if they did. */
  raises: string[]
  /** Rules that depend on something our rows do not cover, by name. */
  rules: string[]
  untested: string[]
  why: string
}
export interface Today {
  things: Exposure[]
  counts: Record<Level, number>
  /** False when some of the SQL did not load. Then nothing is called private. */
  complete: boolean
}

type Role = 'anon' | 'authenticated'
type Outsider = 'stranger' | 'other'
interface Policy { name: string; table: string; permissive: boolean; roles: string[]; cmd: string; qual: string | null; check: string | null }
export interface Opening { id: string; rule: string; table: string; action: Action; person: Outsider }
/** A rule tied to the person in one column. */
export interface Named { rule: string; table: string; action: Action; column: string }
export interface Facts {
  kinds: Map<string, Exposure['kind']>
  locked: Set<string>
  /** Permissive rules that are not tied to the one person named on the row. */
  openings: Opening[]
  /** The rest: rules that let in only a person named on the row. */
  named: Named[]
  /** Restrictive rules, each with its full text. */
  limits: Map<string, string>
  /** `role privilege table.column`, for every column a role can use. */
  columns: Set<string>
  /** Functions and triggers, by signature, with their full text. */
  code: Map<string, string>
  /** Tables, views and rules outside `public`, which we do not attack. */
  elsewhere: Map<string, string>
}

const ROLE: Record<Outsider, Role> = { stranger: 'anon', other: 'authenticated' }

const unwrap = (n: Node): Node => (n?.TypeCast ? unwrap(n.TypeCast.arg) : n)
const uid = (n: Node): boolean => isMe(n, (f) => !!f?.FuncCall && fnName(f.FuncCall.funcname) === 'auth.uid')
/** Whether an expression means the person asking, on its own or as `(select ...)`. */
export function isMe(n: Node, direct: (n: Node) => boolean): boolean {
  n = unwrap(n)
  if (direct(n)) return true
  const s = n?.SubLink?.subLinkType === 'EXPR_SUBLINK' ? n.SubLink.subselect?.SelectStmt : null
  return !!s && !s.fromClause && !s.whereClause && s.targetList?.length === 1 && isMe(s.targetList[0].ResTarget.val, direct)
}
/** The columns naming the only people a rule lets in, or null when it can let in others. */
function ties(n: Node, table: string, people: Map<string, number>, me: (n: Node) => boolean): string[] | null {
  if (n?.BoolExpr?.boolop === 'AND_EXPR') return n.BoolExpr.args.map((a: Node) => ties(a, table, people, me)).filter((t: string[] | null) => t).sort((x: string[], y: string[]) => x.length - y.length || Math.max(0, ...x.map((c) => people.get(c)!)) - Math.max(0, ...y.map((c) => people.get(c)!)))[0] ?? null
  if (n?.BoolExpr?.boolop === 'OR_EXPR') { const all = n.BoolExpr.args.map((a: Node) => ties(a, table, people, me)); return all.every((t: string[] | null) => t) ? [...new Set<string>(all.flat())] : null }
  if (n?.A_Const?.boolval && !n.A_Const.boolval.boolval) return []
  const e = n?.A_Expr
  if (!e || e.kind !== 'AEXPR_OP' || names(e.name).at(-1) !== '=') return null
  const person = (x: Node) => { const f = names(unwrap(x)?.ColumnRef?.fields), c = f.at(-1)!; return people.has(c) && (f.length === 1 || f.at(-2) === table) ? [c] : null }
  return (me(e.lexpr) && person(e.rexpr)) || (me(e.rexpr) && person(e.lexpr)) || null
}

/** Reads what is in force, asked of the database itself. Call before the attack, which changes the tables. */
export async function readFacts({ db, app }: World, userIds: Set<string>): Promise<Facts> {
  await loadModule()
  const str = (s: string) => `'${s.replaceAll("'", "''")}'`, names = { anon: str(app?.roles.stranger ?? 'anon'), authenticated: str(app?.roles.user ?? 'authenticated') }
  /** Called anon and authenticated here, whatever the app calls them. */
  const roles = `(values ('anon', ${names.anon}), ('authenticated', ${names.authenticated})) r(label, role)`
  const rows = async <T,>(sql: string) => (await db.query<T>(sql)).rows
  const things = await rows<{ name: string; kind: string; locked: boolean }>(`select relname as name, relkind::text as kind,
    -- Access rules never apply to a role that may skip them, nor to a table's own role unless forced.
    relrowsecurity and not (select rolbypassrls or rolsuper from pg_roles where rolname = ${names.authenticated}) and (relforcerowsecurity or not pg_has_role(${names.authenticated}, relowner, 'usage')) as locked
    from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm')`)
  const fns = await rows<{ name: string }>(`select distinct proname as name from pg_proc p where pronamespace = 'public'::regnamespace and prokind = 'f' and prorettype <> 'trigger'::regtype and prorettype <> 'event_trigger'::regtype and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')`)
  const memberOf = Object.fromEntries(await Promise.all((['anon', 'authenticated'] as const).map(async (r) => [r, new Set((await rows<{ n: string }>(`select rolname as n from pg_roles where pg_has_role(${names[r]}, oid, 'usage')`)).map((x) => x.n))]))) as Record<Role, Set<string>>
  const policies = await rows<Policy>(`select policyname as name, tablename as table, permissive = 'PERMISSIVE' as permissive, roles::text[] as roles, lower(cmd) as cmd, qual, with_check as check from pg_policies where schemaname = 'public'`)
  const columns = new Set((await rows<{ key: string }>(`
    select r.label || ' ' || p.priv || ' ' || c.relname || '.' || a.attname as key from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped, ${roles}, unnest(array['select', 'insert', 'update']) p(priv)
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and has_column_privilege(r.role, c.oid, a.attnum, p.priv)
    union all select r.label || ' delete ' || c.relname || '.*' from pg_class c, ${roles} where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and has_table_privilege(r.role, c.oid, 'delete')`)).map((r) => r.key))
  const mayUse = new Set([...columns].map((k) => k.slice(0, k.lastIndexOf('.'))))
  const skip = `n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast', 'extensions') and not exists (select 1 from pg_depend d where d.objid = x.oid and d.deptype = 'e')`
  const code = await rows<{ id: string; def: string }>(`
    select 'function ' || x.oid::regprocedure as id, pg_get_functiondef(x.oid) as def from pg_proc x join pg_namespace n on n.oid = x.pronamespace where x.prokind in ('f', 'p') and ${skip}
    union all select 'trigger ' || x.tgname || ' on ' || x.tgrelid::regclass, pg_get_triggerdef(x.oid) from pg_trigger x where not x.tgisinternal`)
  const elsewhere = await rows<{ id: string; def: string }>(`
    select n.nspname || '.' || x.relname as id, concat(x.relrowsecurity, x.relacl::text, case when x.relkind = 'v' then pg_get_viewdef(x.oid) end, (select string_agg(p::text, '' order by p.policyname) from pg_policies p where p.schemaname = n.nspname and p.tablename = x.relname)) as def
    from pg_class x join pg_namespace n on n.oid = x.relnamespace where n.nspname not in ('public', 'auth') and x.relkind in ('r', 'p', 'v', 'm') and ${skip}`)

  const openings: Opening[] = [], named: Named[] = [], limits = new Map<string, string>()
  const locked = new Set(things.filter((t) => t.locked).map((t) => t.name))
  for (const p of policies) {
    const text = JSON.stringify([p.roles, p.cmd, p.qual, p.check]), id = `${p.table}: ${p.name}`
    if (!p.permissive) { limits.set(id, text); continue }
    if (!locked.has(p.table)) continue
    // A rule that names both the user and their company holds people to the user.
    const on = (keys: Iterable<string>, rank: number) => [...keys].filter((u) => u.startsWith(`${p.table}.`)).map((u): [string, number] => [u.slice(p.table.length + 1), rank])
    const people = new Map([...on(app?.groups.keys() ?? [], 1), ...on(userIds, 0)])
    // A missing condition lets everyone through. The exception: updates check new rows with `using` when `with check` is absent.
    let who: string[] | null = (p.cmd === 'insert' ? p.check : p.qual) === null ? null : []
    for (const part of [p.qual, p.check]) if (who && part !== null) {
      const parsed = await parseSnippet(`select ${part}`, 0).catch(() => null)
      const found = ties(parsed?.[0]?.SelectStmt?.targetList?.[0]?.ResTarget.val, p.table, people, app?.isMe ?? uid)
      who = found && [...new Set([...who, ...found])]
    }
    if (who) {
      for (const column of who) for (const action of ACTIONS) if ((p.cmd === 'all' || p.cmd === action) && mayUse.has(`authenticated ${action} ${p.table}`)) named.push({ rule: p.name, table: p.table, action, column })
      continue
    }
    for (const person of ['stranger', 'other'] as const) if (p.roles.includes('public') || p.roles.some((r) => memberOf[ROLE[person]].has(r)))
      for (const action of ACTIONS) if ((p.cmd === 'all' || p.cmd === action) && mayUse.has(`${ROLE[person]} ${action} ${p.table}`)) openings.push({ id: `${id} ${text}`, rule: p.name, table: p.table, action, person })
  }
  const kinds: Facts['kinds'] = new Map(things.map((t) => [t.name, t.kind === 'v' || t.kind === 'm' ? 'view' : 'table']))
  for (const f of fns) if (!kinds.has(f.name) && !app?.helpers.has(f.name)) kinds.set(f.name, 'function')
  return { kinds, locked, openings, named, limits, columns, code: new Map(code.map((c) => [c.id, c.def])), elsewhere: new Map(elsewhere.map((c) => [c.id, c.def])) }
}

/** An opening is settled once the grid shows that person getting in: the worst is already on the page. */
export const unsettled = (openings: Opening[], grid: Grid) => openings.filter((o) => grid[cellKey(o.table, o.action, o.person)]?.result !== 'allow')

const RAISES: Record<string, string> = { 'self-update': 'changing their own row', 'self-insert': 'adding a row for themselves', 'self-signup': 'asking for it when they sign up' }
const DOES: Record<string, string> = { select: 'read', insert: 'add', update: 'change', delete: 'delete', view: 'read', call: 'call' }
const list = (x: string[]) => (x.length < 2 ? (x[0] ?? '') : `${x.slice(0, -1).join(', ')} and ${x.at(-1)}`)

export function expose(facts: Facts, grid: Grid, callables: Callable[], complete = true, only?: Set<string>): Exposure[] {
  const out: Exposure[] = []
  for (const [name, kind] of facts.kinds) {
    if (only && !only.has(name)) continue
    const actions = kind === 'table' ? [...ACTIONS] : kind === 'view' ? (['view'] as const) : (['call'] as const)
    const cell = (action: string, person: string) => grid[`${name}.${action}.${person}`]
    const did = (person: string) => actions.filter((a) => cell(a, person)?.result === 'allow').map((a) => DOES[a]!)
    const stranger = did('stranger'), other = did('other'), owner = did('owner')
    const untested = actions.flatMap((a) => (['stranger', 'other'] as const).filter((p) => (cell(a, p)?.result ?? 'untested') === 'untested').map((p) => cellKey(name, a, p)))
    const raises = PROMOTIONS.filter((a) => cell(a, 'other')?.result === 'allow').map((a) => RAISES[a]!)
    untested.push(...PROMOTIONS.filter((a) => cell(a, 'other')?.result === 'untested').map((a) => cellKey(name, a, 'other')))
    const rules = kind === 'table' ? [...new Set(unsettled(facts.openings, grid).filter((o) => o.table === name).map((o) => o.rule))] : []
    // Our test rows name the owner in every column, so a second person on the row does not show in the grid.
    const seats = [...new Set(facts.named.filter((n) => n.table === name).map((n) => n.column))]
    const e: Exposure = { name, kind, level: 'private', stranger, other, raises, rules, untested, why: '' }
    const set = (level: Level, why: string) => { e.level = level; e.why = why }

    if (kind === 'table') {
      if (stranger.length && !facts.locked.has(name)) set('unlocked', `Access rules were never turned on. Anyone, even signed out, can ${list(stranger)} rows here.`)
      else if (other.length && !facts.locked.has(name)) set('unlocked', `Access rules were never turned on. Anyone who signs up can ${list(other)} rows here.`)
      else if (raises.length) set('promotable', `Any signed-in user can give themselves a powerful role by ${raises.join(' or ')} (${PROMOTIONS.map((a) => cell(a, 'other')).find((c) => c?.result === 'allow')!.detail}).${stranger.length || other.length ? ` ${stranger.length ? 'Signed-out visitors' : 'Other users'} can also ${list(stranger.length ? stranger : other)} rows.` : ''}`)
      else if (stranger.length) set('public', `A rule lets anyone, even signed out, ${list(stranger)} rows here. That is fine if it is meant to be public.`)
      else if (other.length) set('shared', `Anyone who signs up can ${list(other)} other people's rows here. That is fine if it is meant to be shared.`)
      else if (untested.length) set('unknown', facts.locked.has(name) ? 'Some attempts could not be tested, so check this one by hand.' : 'Access rules are not holding anyone back here, and we could not test it, usually because it has no primary key. Treat it as open to anyone who has a grant.')
      else if (rules.length) set('conditional', `Our test users were kept out. These rules can let in people our test rows do not cover: ${rules.map((r) => `"${r}"`).join(', ')}.`)
      else if (seats.length > 1) set('conditional', `Strangers were kept out. Everyone named in ${list(seats)} can get in, so check that each of them should.`)
      else set('private', owner.length ? 'Only the owner got in.' : 'Nobody got in, not even the owner. If the app needs this table, it is missing a grant or a rule.')
    } else if (kind === 'view') {
      const [n, total] = /^(\d+) of (\d+)/.exec(cell('view', 'other')?.detail ?? '')?.slice(1).map(Number) ?? [0, 0]
      if (stranger.length) set('public', 'Anyone, even signed out, can read this view. That is fine if it is meant to be public.')
      else if (untested.length) set('unknown', 'This view could not be tested, so check it by hand.')
      else if (n && n === total) set('shared', 'Anyone who signs up can read every row of this view.')
      else if (n) set('conditional', `Another user saw ${n} of ${total} rows. They may be their own, so check what the view shows.`)
      else set('conditional', 'Our test users saw nothing. A view can show different rows as the data changes, so check its condition.')
    } else {
      const f = callables.find((c) => c.name === name), aimed = !!f?.args.some((a) => a.userId || a.column)
      if (stranger.length) set('public', `Anyone, even signed out, can call this and get an answer (${cell('call', 'stranger')!.detail}). That is common for helper functions. Check what it gives away.`)
      else if (untested.length) set('unknown', 'This function could not be tested, so check it by hand.')
      else if (other.length && aimed) set('shared', `Anyone who signs up can call this about someone else's data (${cell('call', 'other')!.detail}).`)
      else if (other.length) set('conditional', `Answers anyone who signs up (${cell('call', 'other')!.detail}). It may only return their own data, so check.`)
      else if (!owner.length) set('unknown', 'It returned nothing for anyone with our test values, which proves nothing.')
      else set('private', 'Only the owner got an answer.')
    }
    if (!complete && (e.level === 'private' || e.level === 'conditional')) set('unknown', 'Some of the SQL did not load, so we cannot say this is private.')
    out.push(e)
  }
  const order: Level[] = ['unlocked', 'promotable', 'public', 'shared', 'unknown', 'conditional', 'private'], kinds = ['table', 'view', 'function']
  return out.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level) || kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || (a.name < b.name ? -1 : 1))
}

export function today(facts: Facts, grid: Grid, callables: Callable[], complete: boolean): Today {
  const things = expose(facts, grid, callables, complete)
  const counts: Today['counts'] = { unlocked: 0, promotable: 0, public: 0, shared: 0, conditional: 0, private: 0, unknown: 0 }
  for (const t of things) counts[t.level]++
  return { things, counts, complete }
}
