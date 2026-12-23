import { attackSeeded, seed } from './attack.ts'
import { buildCatalog } from './catalog.ts'
import { present, understand, SIGNUP, SIGNUPS, type ChangeInput } from './change.ts'
import { readFacts, today, type Today } from './exposure.ts'
import { proveFixes } from './fix.ts'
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
    // Amplify turns row rules on by itself, so here someone turned them off.
    const things = now.things.map((t) => (t.level === 'unlocked' ? { ...t, why: t.why.replace('Row rules were never turned on.', 'Row rules were turned off.') } : t))
    const open = things.filter((t) => t.kind === 'table' && t.level === 'unlocked').flatMap((t) => {
      const owners = Object.keys(project.userIds).filter((k) => k.slice(0, k.lastIndexOf('.')) === t.name).map((k) => k.slice(t.name.length + 1))
      return owners.length === 1 ? [{ table: t.name, column: owners[0]!, sql: '', why: '' }] : []
    })
    const fixes = (await proveFixes(w, s, grid, open)).flatMap((p) => (p.original ? [{ table: p.table, column: p.column, sql: p.original }] : []))
    return { project, today: { ...now, things }, grid, fixes, errors }
  } finally { await w.db.close() }
}
