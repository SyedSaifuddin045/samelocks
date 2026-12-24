import type { SqlFile } from './types.ts'

/** Finds the database rules in a list of files, from a repo, a folder or a request. Nothing is run. */
export interface TextFile { path: string; text: string }
export interface Picked { root: string; sql: SqlFile[]; code: TextFile[]; skipped: number
  /** `samelocks.json` and the `migrations/*.sql` beside it, for `readMove()`. Null when the repo was never moved. */
  moved: TextFile[] | null
  /** The `migrations/*.sql` of an Amplify Gen 3 project, for `checkProject()`. Null when it is not one. */
  amplify: SqlFile[] | null
  /** The SQL of any other Postgres app with access rules, for `checkPostgres()`. Only looked for when the repo is none of the above. */
  postgres: SqlFile[] | null }

/** Why a project cannot be checked, in words for the person who asked. */
export class Refused extends Error { code: string; constructor(code: string, message: string) { super(message); this.code = code } }

const LIMIT = { file: 500e3, total: 4e6, files: 3000 }
const MIGRATION = /^(.*?)supabase\/migrations\/[^/]+\.sql$/
const SAVED = /(^|\/)samelocks\.json$/, CONFIG = /(^|\/)amplify\.jsonc$/, ANY_MIGRATION = /(^|\/)migrations\/[^/]+\.sql$/
const SQL = /\.sql$/i, NOT_SCHEMA = /(^|\/)(seeds?|fixtures?|tests?|__tests__|examples?|samples?|docs?|queries)\/|\.down\.sql$|(^|\/)(seed|down|rollback|undo)[\w.-]*\.sql$/i
const LOCKS = /row\s+level\s+security/i, NAME = '(?:"?(\\w+)"?\\.)?"?(\\w+)"?'
const CODE = /(\.[cm]?[jt]sx?|\.vue|\.svelte|(^|\/)package\.json)$/
const NEVER = /(^|\/)(node_modules|dist|build|\.next|\.git|coverage|vendor)\/|\.min\.js$|(^|\/)\.env/

/**
 * Picks the folder that holds a Postgres app's schema: the one with the most row
 * rules, or the nearest one above it that also makes the tables those rules are for.
 */
export function findPostgres(all: TextFile[]): string | null {
  const dir = (p: string) => p.slice(0, p.lastIndexOf('/') + 1), count = new Map<string, number>()
  for (const f of all) if (LOCKS.test(f.text)) count.set(dir(f.path), (count.get(dir(f.path)) ?? 0) + 1)
  const start = [...count].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1))[0]?.[0]
  if (start === undefined) return null
  const found = (text: string, before: string) => [...text.matchAll(new RegExp(before + NAME, 'gi'))].map((m) => m[2]!.toLowerCase())
  for (let at = start; ; at = dir(at.slice(0, -1))) {
    const text = all.filter((f) => f.path.startsWith(at)).map((f) => f.text).join('\n'), made = new Set(found(text, 'create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?'))
    if (found(text, 'create\\s+policy\\s+(?:"[^"]+"|\\w+)\\s+on\\s+').every((t) => made.has(t))) return at
    if (!at) return start
  }
}

/** Ask `want()` before reading a file, give it to `add()`, then call `done()`. */
export function picker() {
  const tooLarge = () => new Refused('too_large', 'This project is too large to read here.')
  const files: TextFile[] = [], beside: TextFile[] = [], loose: TextFile[] = [], left: string[] = []
  let total = 0, skipped = 0, extra = 0, other = 0
  const want = (path: string, size: number) => {
    if (NEVER.test(path)) return false
    if (!MIGRATION.test(path) && !CODE.test(path)) {
      // Many repos have a migrations folder that is not ours. Until samelocks.json or amplify.jsonc is found, it must not count against the limits.
      if (!SAVED.test(path) && !CONFIG.test(path) && !ANY_MIGRATION.test(path)) {
        if (!SQL.test(path) || NOT_SCHEMA.test(path)) return false
        // Data dumps can be huge. They have a limit of their own, so they never crowd out the files above.
        if (size > LIMIT.file || other + size > LIMIT.total) { left.push(path); return false }
        other += size; return true
      }
      if (size > LIMIT.file || extra + size > LIMIT.total) { left.push(path); return false }
      extra += size; return true
    }
    if (size > LIMIT.file) { skipped++; return false }
    return true
  }
  const add = (f: TextFile) => {
    if (!MIGRATION.test(f.path) && !CODE.test(f.path)) { (SAVED.test(f.path) || CONFIG.test(f.path) || ANY_MIGRATION.test(f.path) ? beside : loose).push(f); return }
    total += new TextEncoder().encode(f.text).length
    if (total > LIMIT.total || files.length >= LIMIT.files) throw tooLarge()
    files.push(f)
  }
  const done = (): Picked => {
    const seen = [...beside.map((f) => f.path), ...left]
    const holding = (file: RegExp, name: string) => seen.filter((p) => file.test(p)).map((p) => p.slice(0, -name.length)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1))
    const inProject = (dir: string) => (p: string) => p.startsWith(dir) && /^migrations\/[^/]+\.sql$/.test(p.slice(dir.length))
    const homes = holding(SAVED, 'samelocks.json'), configs = holding(CONFIG, 'amplify.jsonc'), projects = configs.filter((d) => seen.some(inProject(d)))
    const roots = files.map((f) => MIGRATION.exec(f.path)?.[1]).filter((r): r is string => r !== undefined)
    if (!roots.length && !homes.length && configs.length && !projects.length) throw new Refused('no_database', 'This Amplify project has no migrations, so it has no database rules to check.')
    if (!roots.length && !homes.length && !projects.length) {
      const all = [...beside, ...loose].filter((f) => SQL.test(f.path) && !NOT_SCHEMA.test(f.path)), at = findPostgres(all), text = all.map((f) => f.text).join('\n')
      // The original of a Supabase app belongs in its migrations folder, and the message below says how to get it there.
      const mine = at === null ? [] : all.filter((f) => f.path.startsWith(at))
      if (at !== null && !mine.some((f) => /\bauth\s*\.\s*"?users\b/i.test(f.text))) {
        if (left.some((p) => SQL.test(p) && p.startsWith(at) && !NOT_SCHEMA.test(p))) throw tooLarge()
        return { root: at, sql: [], code: files, skipped, moved: null, amplify: null, postgres: mine.map((f) => ({ path: f.path.slice(at.length), sql: f.text })) }
      }
      if (at === null && /\bauto_increment\b|\bengine\s*=\s*\w+/i.test(text)) throw new Refused('not_postgres', 'This app uses a database such as MySQL, which has no access rules. Its own code decides who gets in, and we cannot check that.')
      if (at === null && /\bcreate\s+table\b/i.test(text)) throw new Refused('no_rules', "This database has no access rules, so the app's own code decides who gets in. We test rules inside the database and cannot check that code.")
    }
    if (!roots.length && !homes.length && !projects.length) throw new Refused('no_migrations', 'This app\'s database rules are not in the repo. Run "supabase db pull" in the project, commit the supabase/migrations folder, and try again.')
    // In a repo with several apps, take the one with the most migrations.
    const root = [...new Set(roots)].sort((a, b) => roots.filter((r) => r === b).length - roots.filter((r) => r === a).length || a.length - b.length)[0] ?? homes[0] ?? projects[0]!
    const home = homes.includes(root) ? root : homes[0], project = projects.includes(root) ? root : projects[0]
    const inHome = (p: string) => home !== undefined && p.startsWith(home) && /^(samelocks\.json|migrations\/[^/]+\.sql)$/.test(p.slice(home.length))
    // A missing file would look like one the owner deleted, so say what really happened.
    if (left.some(inHome) || (project !== undefined && left.some(inProject(project)))) throw tooLarge()
    const amplify = project === undefined ? null : beside.filter((f) => inProject(project)(f.path)).map((f) => ({ path: f.path.slice(project.length), sql: f.text }))
    const moved = home === undefined ? null : beside.filter((f) => inHome(f.path)).map((f) => ({ path: f.path.slice(home.length), text: f.text }))
    const mine = files.filter((f) => f.path.startsWith(root)).map((f) => ({ path: f.path.slice(root.length), text: f.text }))
    const isSql = (f: TextFile) => /^supabase\/migrations\/[^/]+\.sql$/.test(f.path)
    return { root, sql: mine.filter(isSql).map((f) => ({ path: f.path, sql: f.text })), code: mine.filter((f) => !isSql(f)), skipped, moved, amplify, postgres: null }
  }
  return { want, add, done }
}

/** The same, for files already in memory. */
export function pick(all: TextFile[]): Picked {
  const p = picker(), size = (t: string) => new TextEncoder().encode(t).length
  for (const f of all) if (p.want(f.path, size(f.text))) p.add(f)
  return p.done()
}
