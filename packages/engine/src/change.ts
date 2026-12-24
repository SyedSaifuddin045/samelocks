import { attack, compare } from './attack.ts'
import { buildCatalog, type Catalog } from './catalog.ts'
import { expose, readFacts, unsettled, type Exposure, type Facts } from './exposure.ts'
import { unsupported } from './rules.ts'
import { openPostgres, type Opened, type PostgresOptions, type Problem } from './postgres.ts'
import { loadSource, loadTarget, type LoadError, type World } from './simulate.ts'
import { parseFile, relName, type Node, type Statement } from './sql.ts'
import { Tracer } from './trace.ts'
import { translate, USER_ID_NAMES } from './translate.ts'
import { PROMOTIONS, cellKey, type Callable, type Grid, type SqlFile, type Translation, type Verdict } from './types.ts'

/**
 * Tests one new migration for an app SameLocks has already translated: attack it
 * as it is, attack it with the change, and report anyone new who gets in.
 */
export interface ChangeInput {
  translation: Pick<Translation, 'files' | 'userIds' | 'callables'> & {
    /** Set by `checkPostgres()` for an app that is not on Amplify. */
    postgres?: PostgresOptions
    /** The files are an original Supabase project, and the change is Supabase SQL. */
    supabase?: true
  }
  /** One migration, or several that will be applied together. Several are judged by where they end up, not step by step. */
  change: string | SqlFile[]
  /** The migration's own path, when it has one. Used in errors. */
  path?: string
}
/** From `readMove()`: the moved project, and the migrations added since. */
export interface ChangesInput { base: ChangeInput['translation']; later: SqlFile[] }
/** `new` and `removed` have nothing to compare with. */
export type ChangeVerdict = Verdict | 'new' | 'removed'
export interface ChangeNote { what: string; why: string }
export interface ChangeReport {
  /**
   * opens: someone gets in who could not before, a new table has no access rules, or people can give themselves a powerful role.
   * review: nobody new got in with our rows, but something needs a person to look.
   * untested: part of it could not be tested. failed: it did not run, so nothing was compared.
   * clear: everything was tested and nobody new got in.
   */
  outcome: 'opens' | 'review' | 'untested' | 'failed' | 'clear'
  before: Grid; after: Grid
  verdicts: Record<string, ChangeVerdict>
  /** Tables, views and functions the change adds, and who can get into them. */
  added: Exposure[]
  notes: ChangeNote[]
  errors: LoadError[]
  /** What the app holds with this change in it, for testing the next one. */
  userIds: Translation['userIds']; callables: Callable[]
}

export const PROBLEMS: Record<Problem, string> = {
  no_rules: "This database has no access rules, so your app's own code decides who gets in. We test rules inside the database and cannot check that code.",
  not_loaded: 'The SQL turns access rules on, but for tables that did not load here. They are often made in another file, so add that one too.',
  not_postgres: 'This SQL is for another kind of database. Only Postgres can keep access rules in the database, so there is nothing here for us to test.',
}
export const ASSUMED = 'The SQL does not say which role your app connects as. We tried one that does not own the tables. If your app connects as the role that owns them, access rules do not hold it back unless they are forced.'

/** A new migration runs last, whatever it is called. The original is loaded in name order, so it needs a name that sorts last. */
const LAST = /^\uffff\d+\//, last = (at: number, path: string) => `\uffff${String(at).padStart(6, '0')}/${path}`

/** Statements that would step outside the test, or that Amplify refuses. */
async function refuse(FILE: string, sql: string, empty: boolean, anything: boolean): Promise<LoadError[]> {
  const stmts = await parseFile({ path: FILE, sql })
  if (!stmts.length && !empty) return [{ file: FILE, line: 1, statement: '', message: 'There is no SQL here to test.' }]
  return stmts.flatMap((s) => {
    const why = anything ? null : s.kind === 'TransactionStmt' ? 'Amplify already runs each migration as one transaction, and refuses begin and commit.'
      : s.kind === 'VariableSetStmt' ? 'Settings such as role and row_security cannot be tested here. Remove this line.' : unsupported(s)
    return why ? [{ file: FILE, line: s.line, statement: s.text.slice(0, 120), message: why }] : []
  })
}

/** Parts of a SELECT that can only read. Anything else, such as a function, an operator or a cast, may run code of the project's own. */
const READS = new Set(['SelectStmt', 'ResTarget', 'A_Const', 'ColumnRef', 'A_Star', 'String', 'RangeVar', 'BoolExpr', 'NullTest'])
/** Whether a statement changes rows. A SELECT is cleared only when every part of it is known to read and no more. */
export function touches(s: Statement, isTable: (name: string) => boolean): 'yes' | 'maybe' | null {
  if (['InsertStmt', 'UpdateStmt', 'DeleteStmt', 'MergeStmt', 'CallStmt', 'TruncateStmt'].includes(s.kind)) return 'yes'
  if (['ExecuteStmt', 'ExplainStmt'].includes(s.kind)) return 'maybe'
  if (s.kind !== 'SelectStmt') return null
  let found: 'yes' | 'maybe' | null = null
  const look = (n: Node): void => {
    if (Array.isArray(n)) return n.forEach(look)
    if (!n || typeof n !== 'object') return
    for (const [k, v] of Object.entries<Node>(n)) {
      if (k === 'intoClause' || /^(Insert|Update|Delete|Merge)Stmt$/.test(k)) found = 'yes'
      // A view can call a function, and so can `t.name` when t has no such column.
      else if (found !== 'yes' && ((/^[A-Z]/.test(k) && !READS.has(k)) || (k === 'RangeVar' && !isTable(relName(v))) || (k === 'ColumnRef' && v.fields.length > 1 && !v.fields.at(-1).A_Star))) found = 'maybe'
      look(v)
    }
  }
  look(s.node)
  return found
}

/** Finds user IDs and functions again, now including the ones the change adds. */
export async function understand(translation: ChangeInput['translation'], cat: Catalog, isNew: (file: string) => boolean) {
  const known = new Set(Object.keys(translation.userIds)), tracer = new Tracer(cat)
  for (const key of known) { const dot = key.lastIndexOf('.'); tracer.markColumn(key.slice(0, dot), key.slice(dot + 1)) }
  await tracer.run()
  const userIds: Translation['userIds'] = { ...translation.userIds }
  for (const t of cat.tables.values()) for (const c of t.columns.values()) {
    const key = `${t.name}.${c.name}`
    if (tracer.isUserColumn(t.name, c.name)) userIds[key] ??= 'traced'
    else if (isNew(c.file) && c.type === 'text' && USER_ID_NAMES.test(c.name) && !cat.fks.some((f) => f.table === t.name && f.column === c.name)) { userIds[key] = 'by name'; tracer.markColumn(t.name, c.name) }
  }
  const mine = [...cat.functions.values()].filter((f) => isNew(f.stmt.file) && f.returns !== 'trigger' && !f.name.includes('.'))
  const fresh = mine.map((f): Callable => ({ name: f.name, args: f.args.map((a, i) => ({ name: a.name, column: tracer.columnFor(`a:${f.key}.${i}`), userId: tracer.isUserId(`a:${f.key}.${i}`) || (a.type === 'text' && USER_ID_NAMES.test(a.name)) })) }))
  const callables = [...translation.callables.filter((c) => !fresh.some((f) => f.name === c.name)), ...fresh.filter((f, i) => fresh.findIndex((x) => x.name === f.name) === i)]
  return { userIds, callables }
}

/** Ours: it only ever acts on the person calling it, and says nothing about whose data is reachable. */
export const SIGNUP = 'complete_signup', SIGNUPS = 'private.signups'
/**
 * The functions to call. One made inside a DO block, or left out of samelocks.json,
 * is not in the list we were given, but it is in the database, so it is tried too.
 */
export const present = (callables: Callable[], facts: Facts): Callable[] => [
  ...callables.filter((c) => facts.kinds.get(c.name) === 'function'),
  ...[...facts.kinds].filter(([n, k]) => k === 'function' && !(n === SIGNUP && facts.elsewhere.has(SIGNUPS)) && !callables.some((c) => c.name === n)).map(([name]) => ({ name, args: [] })),
]

export async function testChange(input: ChangeInput, onCell?: (side: 'before' | 'after', key: string, cell: Grid[string]) => void): Promise<ChangeReport> {
  const { userIds: knownIds, callables: known } = input.translation, supabase = !!input.translation.supabase
  const given = typeof input.change === 'string' ? [{ path: input.path ?? 'your change', sql: input.change }] : input.change
  const steps = given.map((s, i) => ({ path: supabase ? last(input.translation.files.length + i, s.path) : s.path, sql: s.sql })), mineOnly = new Set(steps.map((s) => s.path))
  const place = (s: { file: string; line: number }) => `line ${s.line}${steps.length > 1 ? ` of ${s.file.replace(LAST, '')}` : ''}`
  const failed = (errors: LoadError[]): ChangeReport => ({ outcome: 'failed', before: {}, after: {}, verdicts: {}, added: [], notes: [], errors: errors.map((e) => ({ ...e, file: e.file.replace(LAST, '') })), userIds: knownIds, callables: known })
  const refused = (await Promise.all(steps.map((s) => refuse(s.path, s.sql, !!input.path, !!input.translation.postgres || supabase)))).flat()
  if (refused.length) return failed(refused)
  const files = [...input.translation.files, ...steps]
  const worlds: World[] = []
  try {
    const plain = input.translation.postgres
    let a: World, b: World, was0: Opened | undefined, is0: Opened | undefined, original: { userIds: Translation['userIds']; callables: Callable[] } | undefined
    if (plain) {
      was0 = await openPostgres(input.translation.files, plain); worlds.push(a = was0.w)
      // The same role both times, even if the change adds one that looks more likely.
      is0 = await openPostgres(files, { connectsAs: was0.w.app?.roles.user === 'samelocks_owner' ? 'owner' : (was0.w.app?.roles.user ?? plain.connectsAs) }); worlds.push(b = is0.w)
      const mine = b.errors.filter((e) => mineOnly.has(e.file))
      if (mine.length) return failed(mine)
      if (is0.problem) return failed([{ file: steps[0]?.path ?? '', line: 0, statement: '', message: PROBLEMS[is0.problem] }])
    } else if (input.translation.supabase) {
      worlds.push(a = await loadSource(input.translation.files)); worlds.push(b = await loadSource(files))
      const mine = b.errors.filter((e) => mineOnly.has(e.file))
      if (mine.length) return failed(mine)
      original = await translate(files, { source: b })
      for (const w of worlds) await w.db.exec('reset role; set session_replication_role = origin')
    } else {
      a = await loadTarget(input.translation.files); worlds.push(a)
      if (a.errors.length) return failed(a.errors)
      b = await loadTarget(files); worlds.push(b)
      if (b.errors.length) return failed(b.errors)
    }
    // Each request to Amplify starts a new session, so a setting left behind by a migration must not reach the attack.
    for (const w of worlds) await w.db.exec(`set search_path = "$user", public, extensions; set row_security = on`)

    const { userIds: ids, callables } = is0 ?? original ?? await understand(input.translation, await buildCatalog((await Promise.all(files.map(parseFile))).flat()), (f) => mineOnly.has(f)), statements = (await Promise.all(steps.map(parseFile))).flat(), userIds = new Set(Object.keys(ids))
    const was = await readFacts(a, userIds), is = await readFacts(b, userIds)
    const now = present(callables, is)
    const before = await attack(a, userIds, present(was0?.callables ?? original?.callables ?? input.translation.callables, was), (k, c) => onCell?.('before', k, c))
    const after = await attack(b, userIds, now, (k, c) => onCell?.('after', k, c))

    const thing = (key: string) => key.split('.').slice(0, -2).join('.')
    const verdicts = Object.fromEntries(Object.entries(compare(before, after)).map(([k, v]): [string, ChangeVerdict] => {
      const [w, n] = [was.kinds.get(thing(k)), is.kinds.get(thing(k))]
      // The first role column on a table has no "before". Nobody could gain power there, so gaining it now is new.
      if (w && n && !before[k] && after[k] && PROMOTIONS.some((p) => k.endsWith(`.${p}.other`))) return [k, after[k].result === 'allow' ? 'looser' : after[k].result === 'deny' ? 'new' : 'untested']
      // Likewise nobody was an admin before the first role column. `explain` says what admins may do that others may not.
      if (w && n && !before[k] && after[k] && k.endsWith('.admin') && after[k].result !== 'untested') return [k, 'new']
      return [k, !n ? 'removed' : !w || w !== n ? 'new' : v]
    }))
    const added = expose(is, after, now, true, new Set([...is.kinds].filter(([n, k]) => was.kinds.get(n) !== k).map(([n]) => n)))
    const notes = explain(was, is, after, verdicts)
    for (const s of statements) {
      const data = touches(s, (t) => is.kinds.get(t) === 'table')
      if (data) notes.push({ what: `${place(s)}: ${data === 'yes' ? 'changes' : 'may change'} data`, why: `${data === 'yes' ? '' : 'It runs code that we do not look inside. '}We test rules, not your real rows. If this fills in roles, owners or members, check who it gives access to.` })
      if (s.kind === 'DoStmt') notes.push({ what: `${place(s)}: DO block`, why: 'We tested its result on empty tables. With real rows it may do something else.' })
    }
    // The original leaves these out when it loads, so without a note they would look tested.
    if (supabase) for (const s of statements) if (unsupported(s)) notes.push(/\b(policy|grant|revoke|row\s+level|storage)\b/i.test(s.text) ? { what: `${place(s)}: not tested`, why: 'This sets access to something other than your tables, views and functions, such as stored files. We cannot test that.' } : { what: `${place(s)}: left out`, why: 'This does not run in our copy, so we tested everything else without it.' })
    // Part of the app did not load, so nothing here can be called clear.
    if (b.errors.length) notes.push({ what: 'the project itself', why: `${b.errors.length === 1 ? 'One statement' : `${b.errors.length} statements`} in the project did not run here, so this was tested against only part of it.` })
    if (is0?.facts.roleFrom === 'assumed') notes.push({ what: 'the role your app connects as', why: ASSUMED })
    const all = Object.values(verdicts)
    const outcome = all.includes('looser') || added.some((e) => ['unlocked', 'promotable'].includes(e.level)) ? 'opens'
      : notes.length || added.some((e) => ['public', 'shared', 'conditional'].includes(e.level)) ? 'review'
      : all.includes('untested') || !all.length || added.some((e) => e.level === 'unknown') ? 'untested' : 'clear'
    return { outcome, before, after, verdicts, added, notes, errors: [], userIds: ids, callables }
  } finally { await Promise.all(worlds.map((w) => w.db.close())) }
}

/**
 * Tests several new migrations in order, each against everything before it.
 * Stops after the first that fails, because nothing after it can be tested.
 */
export async function testChanges(base: ChangesInput['base'], later: ChangesInput['later'], onCell?: (path: string, side: 'before' | 'after', key: string, cell: Grid[string]) => void): Promise<{ path: string; report: ChangeReport }[]> {
  const out: { path: string; report: ChangeReport }[] = []
  let translation = base
  for (const { path, sql } of later) {
    const report = await testChange({ translation, change: sql, path }, (side, key, cell) => onCell?.(path, side, key, cell))
    out.push({ path, report })
    if (report.outcome === 'failed') break
    translation = { ...translation, files: [...translation.files, { path: translation.supabase ? last(translation.files.length, path) : path, sql }], userIds: report.userIds, callables: report.callables }
  }
  return out
}

/** What changed that the fixed test rows cannot settle. */
function explain(was: Facts, is: Facts, after: Grid, verdicts: Record<string, ChangeVerdict>): ChangeNote[] {
  const notes: ChangeNote[] = [], changed = (a: Map<string, string>, b: Map<string, string>) => [...a].filter(([k, v]) => b.get(k) !== v).map(([k]) => k)
  const id = (o: Facts['openings'][number]) => `${o.id} ${o.action} ${o.person}`, old = new Set(was.openings.map(id))
  const byRule = new Map<string, Set<string>>()
  for (const o of unsettled(is.openings, after)) if (!old.has(id(o)) && was.kinds.has(o.table)) { const k = `rule "${o.rule}" on ${o.table}`; byRule.set(k, (byRule.get(k) ?? new Set()).add(o.person === 'stranger' ? 'signed-out visitors' : 'other signed-in users')) }
  const powers = Object.keys(after).filter((k) => k.endsWith('.admin') && verdicts[k] === 'new' && was.kinds.has(k.split('.').slice(0, -2).join('.')) && after[k]!.result === 'allow' && after[k.replace(/admin$/, 'other')]?.result !== 'allow')
  if (powers.length) notes.push({ what: 'admins', why: `This change introduces admins, who can do things other users cannot: ${powers.map((k) => k.replace(/\.admin$/, '')).join(', ')}.` })
  for (const [what, who] of byRule) notes.push({ what, why: `It is not limited to the one person who owns the row. Our test rows did not trigger it for ${[...who].join(' or ')}, but other rows might.` })
  // Our test rows name the owner in every column, so letting in a second named person looks like no change.
  const seat = (n: Facts['named'][number]) => `${n.table} ${n.action} ${n.column}`, seats = new Set(was.named.map(seat)), newSeats = new Map<string, Set<string>>()
  for (const n of is.named) if (was.kinds.has(n.table) && !seats.has(seat(n)) && verdicts[cellKey(n.table, n.action, 'owner')] !== 'looser') { const k = `rule "${n.rule}" on ${n.table}`; newSeats.set(k, (newSeats.get(k) ?? new Set()).add(n.column)) }
  for (const [what, cols] of newSeats) notes.push({ what, why: `It lets in whoever is named in ${[...cols].join(' and ')}, who could not do this before.` })
  for (const k of changed(was.limits, is.limits)) notes.push({ what: `restriction on ${k}`, why: 'This rule held people back, and it was changed or removed.' })
  // Access rules decide which rows. These decide which columns, and our attack uses only one or two of them.
  const columns = new Map<string, string[]>()
  const existed = new Set([...was.columns].map((c) => c.split(' ').slice(2).join(' ')))
  const whole = (t: string, facts: Facts, role: string, priv: string) => [...facts.columns].some((c) => c.startsWith(`${role} ${priv} ${t}.`))
  for (const c of is.columns) if (!was.columns.has(c)) {
    const [role, priv, ...rest] = c.split(' '), column = rest.join(' '), table = column.slice(0, column.lastIndexOf('.'))
    if (!was.kinds.has(table) || (!existed.has(column) && whole(table, was, role!, priv!))) continue
    const person = role === 'anon' ? 'stranger' : 'owner'
    if (verdicts[cellKey(table, was.kinds.get(table) === 'view' ? 'view' : (priv as 'select'), person)] === 'looser') continue
    const what = `${role === 'anon' ? 'signed-out visitors' : 'signed-in users'}: ${priv} on ${table}`
    columns.set(what, [...(columns.get(what) ?? []), column.slice(table.length + 1)])
  }
  for (const [what, cols] of columns) notes.push({ what, why: cols[0] === '*' ? 'This permission is new.' : `New access to these columns: ${cols.join(', ')}. Check that people may ${what.includes(': select') ? 'see' : 'set'} them on rows they can reach.` })
  for (const k of [...changed(is.code, was.code)].filter((k) => was.code.has(k) || k.startsWith('trigger'))) notes.push({ what: k, why: k.startsWith('trigger') ? 'A trigger runs its code whenever rows change. We tested it with one row only.' : 'Rules and triggers may depend on this function. We tested it with one set of values only.' })
  for (const k of changed(was.code, is.code)) if (!is.code.has(k)) notes.push({ what: k, why: 'This was removed. If it checked something, that check is gone.' })
  for (const k of changed(is.elsewhere, was.elsewhere)) notes.push({ what: k, why: 'This is outside the public schema, which we do not attack.' })
  return notes
}
