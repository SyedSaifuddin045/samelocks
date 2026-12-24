import { attackSeeded, seed } from './attack.ts'
import { buildCatalog } from './catalog.ts'
import { ASSUMED, PROBLEMS, present, understand, SIGNUP, SIGNUPS, type ChangeInput } from './change.ts'
import { readFacts, today, type Exposure, type Today } from './exposure.ts'
import { proveFixes } from './fix.ts'
import { natural, openPostgres, type PostgresFacts, type PostgresOptions, type Problem } from './postgres.ts'
import { loadTarget, type LoadError } from './simulate.ts'
import { parseFile } from './sql.ts'
import type { Grid, SqlFile } from './types.ts'

/** Closes one open table. Tried on a copy of the project before it is offered. */
export interface ProjectFix { table: string; column: string; sql: string }
export interface ProjectReport {
  /** Pass this to `testChange()` or `testChanges()` to test a new migration. */
  project: ChangeInput['translation']
  today: Today
  grid: Grid
  fixes: ProjectFix[]
  errors: LoadError[]
}
/** What Amplify accepts. It refuses the whole folder over one bad name. */
const NAME = /^\d{14}_[^/]+\.sql$/
const base = (path: string) => path.split('/').pop()!
const inOrder = (files: SqlFile[]) => [...files].sort((a, b) => (base(a.path) < base(b.path) ? -1 : 1))

/** Works out user IDs and functions from an Amplify project's own SQL. Nothing from SameLocks is needed. */
export async function understandProject(files: SqlFile[]): Promise<ChangeInput['translation']> {
  files = inOrder(files)
  const cat = await buildCatalog((await Promise.all(files.map(parseFile))).flat())
  const { userIds, callables } = await understand({ files, userIds: {}, callables: [] }, cat, () => true)
  // Our own sign-up step acts only on the person calling it.
  return { files, userIds, callables: cat.tables.has(SIGNUPS) ? callables.filter((c) => c.name !== SIGNUP) : callables }
}

/** Who can get into an Amplify Gen 3 project today. `files` are its `migrations/*.sql`. */
export async function checkProject(files: SqlFile[], onCell?: (key: string, cell: Grid[string]) => void): Promise<ProjectReport> {
  const project = await understandProject(files)
  const misnamed = project.files.filter((f) => !NAME.test(base(f.path))).map((f): LoadError => ({ file: f.path, line: 0, statement: '', message: 'Amplify refuses this file name. It must be 14 digits, an underscore and a description, like 20270101090000_add_notes.sql.' }))
  const w = await loadTarget(project.files)
  try {
    // Each request starts a new session, so a setting left behind by a migration must not reach the attack.
    await w.db.exec(`set search_path = "$user", public, extensions; set row_security = on`)
    const errors = [...misnamed, ...w.errors], ids = new Set(Object.keys(project.userIds))
    const facts = await readFacts(w, ids), all = present(project.callables, facts)
    const s = await seed(w, ids), grid = await attackSeeded(w, s, all, onCell), now = today(facts, grid, all, !errors.length)
    // Amplify turns access rules on by itself, so here someone turned them off.
    const things = now.things.map((t) => (t.level === 'unlocked' ? { ...t, why: t.why.replace('Access rules were never turned on.', 'Access rules were turned off.') } : t))
    const open = things.filter((t) => t.kind === 'table' && t.level === 'unlocked').flatMap((t) => {
      const owners = Object.keys(project.userIds).filter((k) => k.slice(0, k.lastIndexOf('.')) === t.name).map((k) => k.slice(t.name.length + 1))
      return owners.length === 1 ? [{ table: t.name, column: owners[0]!, sql: '', why: '' }] : []
    })
    const fixes = (await proveFixes(w, s, grid, open)).flatMap((p) => (p.original ? [{ table: p.table, column: p.column, sql: p.original }] : []))
    return { project, today: { ...now, things }, grid, fixes, errors }
  } finally { await w.db.close() }
}

const NOBODY = 'We could not tell how the rules know who is asking. We follow settings read with current_setting() and login claims.'
export interface PostgresReport extends ProjectReport {
  /** Why nothing was tested, when nothing was. Then `today` is empty, which is not a pass. */
  problem: { kind: Problem; why: string } | null
  /** What we worked out about the app. Show it: if the role is wrong, so are the results. */
  facts: PostgresFacts
  /** True only when the app loaded in full and every attempt gave an answer. It does not mean everything is private. */
  complete: boolean
  warnings: string[]
}

/** Who can get into any Postgres app that keeps its access rules in the database. `files` are its schema or migrations. */
export async function checkPostgres(files: SqlFile[], options: PostgresOptions = {}, onCell?: (key: string, cell: Grid[string]) => void): Promise<PostgresReport> {
  files = [...files].sort(natural)
  const { w, userIds, callables, facts, problem } = await openPostgres(files, options)
  try {
    const project: ProjectReport['project'] = { files, userIds, callables, postgres: options }, errors = w.errors
    if (problem) return { project, today: { ...today({ kinds: new Map() } as Parameters<typeof today>[0], {}, [], false) }, grid: {}, fixes: [], errors, problem: { kind: problem, why: PROBLEMS[problem] }, facts, complete: false, warnings: [] }
    const ids = new Set(Object.keys(userIds)), known = await readFacts(w, ids), all = present(callables, known), groups = w.app!.groups
    const tables = (await w.db.query<{ name: string; on: boolean; forced: boolean }>(`select relname as name, relrowsecurity as on, relforcerowsecurity as forced from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')`)).rows
    const s = await seed(w, ids), grid = await attackSeeded(w, s, all, onCell), now = today(known, grid, all, !errors.length)
    const alone = w.app!.roles.stranger === w.app!.roles.user, unknown = facts.settings.filter((x) => x.means === 'unknown').map((x) => x.setting)
    const nobody = !facts.settings.some((x) => x.means !== 'unknown')
    const things = now.things.map((t): Exposure => {
      const table = t.kind === 'table' ? tables.find((x) => x.name === t.name) : undefined, held = known.named.filter((n) => n.table === t.name).map((n) => n.column), group = held.find((c) => groups.has(`${t.name}.${c}`))
      const out = { ...t, why: alone ? t.why.replace('Signed-out visitors', 'Requests with no user').replaceAll('Anyone, even signed out,', 'Any request, even one with no user,').replaceAll('anyone, even signed out,', 'any request, even one with no user,').replace('Anyone who signs up', 'Any user').replace('Any signed-in user can', 'The rules let any user') : t.why }
      if (t.level === 'unlocked') return { ...out, why: table?.on ? out.why.replace('Access rules were never turned on.', `Access rules are on, but they do not apply to the role your app connects as${facts.role === 'owner' ? ', because it owns the table and they are not forced' : ''}.`) : alone ? `${out.why} Only your app's own code can hold people back.` : out.why }
      if (Object.entries(grid).some(([k, c]) => k.startsWith(`${t.name}.`) && c.detail.startsWith('infinite recursion'))) return { ...out, level: 'unknown', why: 'A rule here refers back to its own table, so Postgres refuses every request with an error.' }
      if ((t.level === 'private' || t.level === 'conditional') && t.kind === 'table' && nobody) return { ...out, level: 'unknown', why: NOBODY }
      if (t.level === 'private' && !(['select', 'insert', 'update', 'delete', 'call'] as const).some((a) => grid[`${t.name}.${a}.owner`]?.result === 'allow') && unknown.length) return { ...out, level: 'unknown', why: `Nobody got in, not even the owner. The rules may depend on a setting we do not know how to fill in: ${unknown.join(', ')}.` }
      if (t.level === 'private' && table?.on && !table.forced && facts.roleFrom === 'assumed') return { ...out, level: 'conditional', why: `Strangers were kept out, but only if your app does not connect as the role that owns this table. Access rules do not hold back the owner unless they are forced.` }
      if (t.level === 'private' && group) return { ...out, why: `Only people with the same ${group} got in. The database does not tell them apart from each other here.` }
      return out
    })
    const counts = { ...now.counts }; for (const k of Object.keys(counts) as (keyof typeof counts)[]) counts[k] = things.filter((t) => t.level === k).length
    const open = things.filter((t) => t.kind === 'table' && t.level === 'unlocked' && !tables.find((x) => x.name === t.name)!.on).flatMap((t) => {
      const mine = [...ids, ...groups.keys()].filter((k) => k.slice(0, k.lastIndexOf('.')) === t.name).map((k) => k.slice(t.name.length + 1))
      return mine.length === 1 ? [{ table: t.name, column: mine[0]!, sql: '', why: '' }] : []
    })
    const fixes = (await proveFixes(w, s, grid, open)).flatMap((p) => (p.original ? [{ table: p.table, column: p.column, sql: p.original }] : []))
    const warnings = [
      ...(nobody ? [NOBODY] : []),
      ...(facts.roleFrom === 'assumed' ? [ASSUMED] : []),
      ...(facts.grantsAssumed ? [`The SQL gives the role ${facts.role} no access to any table, so it must happen elsewhere, for example in your host's settings. We assumed full access, so only the access rules were tested.`] : []),
      ...(facts.otherRoles.length ? [`We tried the role ${facts.role}. These can reach the tables too and were not tried: ${facts.otherRoles.join(', ')}.`] : []),
      ...(facts.elsewhere.length ? [`These tables are outside the public schema and were not tried: ${facts.elsewhere.join(', ')}.`] : []),
      ...(unknown.length ? [`Some rules read settings we do not understand, so we left them empty: ${unknown.join(', ')}.`] : []),
    ]
    const complete = !errors.length && !facts.elsewhere.length && things.length > 0 && things.every((t) => t.level !== 'unknown')
    return { project, today: { things, counts, complete: now.complete }, grid, fixes, errors, problem: null, facts, complete, warnings }
  } finally { await w.db.close() }
}
