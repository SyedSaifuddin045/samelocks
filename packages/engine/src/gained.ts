import { buildCatalog, type Catalog } from './catalog.ts'
import { unsupported } from './rules.ts'
import type { World } from './simulate.ts'
import { parseFile, relName, type Statement } from './sql.ts'
import type { SqlFile, Verdict } from './types.ts'

/** A rule, view or function as written. `file` is empty and `line` 0 when code made it, so no one line did. */
export interface RuleRef { name: string; sql: string; file: string; line: number }
/** What is in force on both sides for a permission someone gained. It does not say which rule caused it. */
export interface Gained { key: string; before: RuleRef[]; after: RuleRef[] }

interface Rule { name: string; table: string; permissive: string; roles: string[]; cmd: string; qual: string | null; check: string | null }
/** Asked of the database, so rules that were dropped, or never loaded, are not listed. Only tables with access rules on. */
export async function rulesInForce({ db }: World): Promise<Rule[]> {
  return (await db.query<Rule>(`select policyname as name, tablename as table, permissive, roles::text[] as roles, lower(cmd) as cmd, qual, with_check as check from pg_policies p
    where schemaname = 'public' and (select relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relname = p.tablename) order by policyname`)).rows
}

const ref = (name: string, s: Statement): RuleRef => ({ name, sql: s.text, file: s.file, line: s.line })
const q = (s: string) => `"${s.replaceAll('"', '""')}"`
const spelled = (r: Rule) => `create policy ${q(r.name)} on public.${q(r.table)}${r.permissive === 'PERMISSIVE' ? '' : ' as restrictive'} for ${r.cmd} to ${r.roles.join(', ')}${r.qual === null ? '' : `\n  using (${r.qual})`}${r.check === null ? '' : `\n  with check (${r.check})`}`

interface Side { rules: Rule[]; cat: Catalog; stmts: Statement[] }
async function read(files: SqlFile[], rules: Rule[]): Promise<Side> {
  const stmts = (await Promise.all([...files].sort((a, b) => (a.path < b.path ? -1 : 1)).map(parseFile))).flat().filter((s) => !unsupported(s))
  return { rules, stmts, cat: await buildCatalog(stmts) }
}

function find({ rules, cat, stmts }: Side, key: string): RuleRef[] {
  const [action, person] = key.split('.').slice(-2) as [string, string], thing = key.split('.').slice(0, -2).join('.')
  const functions = (name: string) => [...cat.functions.values()].filter((f) => f.name === name).map((f) => ref(f.name, f.stmt))
  if (action === 'view') return cat.views.filter((v) => relName(v.node.view) === thing).map((v) => ref(thing, v))
  if (action === 'call') return functions(thing)
  // Signing up is not covered by access rules. Its own function decides what a new user starts with.
  if (action === 'self-signup') return [...new Set([...cat.triggers.filter((t) => t.table === 'auth.users').map((t) => t.fn), 'complete_signup'])].flatMap(functions)
  const cmd = action.replace('self-', ''), role = person === 'stranger' ? 'anon' : 'authenticated'
  return rules.filter((r) => r.table === thing && (r.cmd === 'all' || r.cmd === cmd) && (r.roles.includes('public') || r.roles.includes(role))).map((r) => {
    const changed = stmts.findLast((s) => s.kind === 'AlterPolicyStmt' && s.node.policy_name === r.name && relName(s.node.table) === thing)
    const made = cat.policies.findLast((p) => p.table === thing && p.stmt.node.policy_name === r.name)?.stmt
    // A rule altered later no longer reads as it was first written, so show it as the database has it.
    if (changed && (!made || stmts.indexOf(changed) > stmts.indexOf(made))) return { name: r.name, sql: spelled(r), file: changed.file, line: changed.line }
    return made ? ref(r.name, made) : { name: r.name, sql: spelled(r), file: '', line: 0 }
  })
}

export async function gained(verdicts: Record<string, Verdict>, before: { files: SqlFile[]; rules: Rule[] }, after: { files: SqlFile[]; rules: Rule[] }): Promise<Gained[]> {
  const keys = Object.keys(verdicts).filter((k) => verdicts[k] === 'looser')
  if (!keys.length) return []
  const [a, b] = await Promise.all([read(before.files, before.rules), read(after.files, after.rules)])
  return keys.map((key) => ({ key, before: find(a, key), after: find(b, key) }))
}
