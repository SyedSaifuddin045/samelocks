import { bundleFiles } from './bundle.ts'
import { testChange, type ChangeInput } from './change.ts'
import type { Exposure } from './exposure.ts'
import { checkSupabase, run } from './index.ts'
import { natural } from './postgres.ts'
import { checkPostgres, checkProject, understandProject, type PostgresReport, type ProjectReport } from './project.ts'
import type { CodeFile } from './scan.ts'
import type { LoadError } from './simulate.ts'
import { parseFile } from './sql.ts'
import type { Cell, Grid, SqlFile, Verdict } from './types.ts'
import type { ChangeVerdict } from './change.ts'

/**
 * One short answer for every check, made for AI agents and the command line.
 * The same check always gives the same answer: nothing here is guessed or generated.
 */
export type CheckKind = 'supabase' | 'amplify' | 'postgres'
/** today: who can get in now. change: does a new migration let anyone in. move: does moving from Supabase to Amplify let anyone in. */
export type CheckName = 'today' | 'change' | 'move'
export type Status =
  /** Someone can get in who should not. Fix `problems`. */
  | 'problems'
  /** The SQL did not run, so nothing was tested. Fix `errors`. */
  | 'failed'
  /** Part of it could not be tested. Never a pass. */
  | 'incomplete'
  /** Tested in full. Some access may be meant, and only a person can say. */
  | 'review'
  | 'clear'
export interface AnswerItem {
  /** The table, view, function or rule. */
  what: string
  why: string
  who?: string; can?: string[]
  /** SQL that closes it. It was tried on a copy, and the owner kept their access. */
  fix?: string
}
export interface Answer {
  version: 1
  check: CheckName; kind: CheckKind; status: Status
  /** False when anything went untested, whatever the status. */
  complete: boolean
  summary: string
  problems: AnswerItem[]
  review: AnswerItem[]
  untested: AnswerItem[]
  /** Only the owner got in, and no rule says otherwise. */
  private: string[]
  errors: { file: string; line: number; message: string }[]
  /** To ask the person, not to guess. */
  questions: string[]
  next: string
  /** Items cut from the long lists above. Problems are never cut. */
  left_out: number
}
export interface Ask {
  check: CheckName; kind: CheckKind; files: SqlFile[]; code?: CodeFile[]
  /** New migrations to test, in order. Needed when `check` is `change`. */
  change?: SqlFile[]
  /** Postgres apps only: the role the app connects as. */
  connectsAs?: string
  /** `move` only: also return the moved project, under this name. Left out if anyone new would get in. */
  bundle?: string
}
export interface Checked { answer: Answer; shared: SharedCheck | SharedMove; files?: CodeFile[] }

/** A result as saved for a link. Names and verdicts only, never SQL or code. */
export interface SharedCheck {
  version: 2
  check: 'today' | 'change'; kind: CheckKind; status: Status; complete: boolean
  things: Pick<Exposure, 'name' | 'kind' | 'level' | 'stranger' | 'other' | 'raises'>[]
  /** today: `[now]`. change: `[before, after, verdict]`, where null means it did not exist. */
  cells: Record<string, [Cell] | [Cell | null, Cell | null, ChangeVerdict]>
}
export interface SharedMove {
  cells: Record<string, [before: Cell, after: Cell, verdict: Verdict]>
  checklist: { carried: number; changed: number; 'needs-you': number; 'could-not-read': number }
  passed: boolean
}

const WHO = { stranger: 'anyone, even signed out', other: 'any signed-in user', owner: 'the owner', admin: 'admins' } as const
/** The same words `Exposure` uses. */
const VERB: Record<string, string> = { select: 'read', view: 'read', insert: 'add', update: 'change', 'self-update': 'make themselves powerful by changing a row', 'self-insert': 'make themselves powerful by adding a row', 'self-signup': 'choose a powerful role at sign-up' }
const verb = (action: string) => VERB[action] ?? action
const split = (key: string) => { const p = key.split('.'); return { person: p.pop() as keyof typeof WHO, action: p.pop()!, what: p.join('.') } }
const MAX = 100
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
const list = (names: string[]) => (names.length > 8 ? `${names.slice(0, 8).join(', ')} and ${names.length - 8} more` : names.join(', '))
const item = (t: Exposure, fix?: string): AnswerItem => ({
  what: t.name, why: t.why,
  ...(t.level === 'promotable' ? { who: WHO.other, can: t.raises } : t.stranger.length ? { who: WHO.stranger, can: t.stranger } : t.other.length ? { who: WHO.other, can: t.other } : {}),
  ...(fix && { fix }),
})
const errorsOf = (e: LoadError[]) => e.map(({ file, line, message }) => ({ file, line, message }))
const slim = ({ name, kind, level, stranger, other, raises }: Exposure) => ({ name, kind, level, stranger, other, raises })
const NEVER_PASS = 'Do not tell the user this passed.'

type Draft = Omit<Answer, 'version' | 'left_out' | 'summary' | 'next'> & { summary?: string; next?: string }
function finish(d: Draft): Answer {
  const { problems: p, review: r, untested: u, errors: e } = d
  const summary = d.summary ?? {
    problems: `${many(p.length, 'problem')}: ${list([...new Set(p.map((x) => x.what))])}.`,
    failed: `The SQL did not run, so nothing was tested. ${e[0]?.message ?? ''}`.trim(),
    incomplete: `No problem was found, but not everything could be tested${e.length ? `: ${many(e.length, 'statement')} did not run` : u.length ? `: ${list(u.map((x) => x.what))}` : ''}. This is not a pass.`,
    review: `Nobody got in who clearly should not. ${many(r.length, 'thing needs', 'things need')} a person to look.`,
    clear: d.check === 'change' ? 'Nobody new gets in with this change.' : `Only the owner got in. ${many(d.private.length, 'table, view or function', 'tables, views and functions')} checked.`,
  }[d.status]
  const next = d.next ?? {
    problems: `Fix each problem, using its "fix" where there is one, in a new migration. Then check again.${d.complete ? '' : ' Part of it was not tested either.'}`,
    failed: `Correct the SQL named in "errors", then check again. ${NEVER_PASS}`,
    incomplete: `Look at "untested" and "errors". ${NEVER_PASS} Say what was not tested.`,
    review: 'Show the user the items in "review" and ask whether that access is meant.',
    clear: 'Nothing to fix.',
  }[d.status]
  const cut = <T,>(x: T[]) => x.slice(0, MAX)
  return { version: 1, check: d.check, kind: d.kind, status: d.status, complete: d.complete, summary, problems: p, review: cut(r), untested: cut(u), private: cut(d.private), errors: cut(e), questions: d.questions, next,
    left_out: [r, u, d.private, e].reduce((n, x) => n + Math.max(0, x.length - MAX), 0) }
}

const openQuestion = (things: Exposure[]) => {
  const at = (level: string) => things.filter((t) => t.level === level).map((t) => t.name), out: string[] = []
  if (at('public').length) out.push(`Is it meant that anyone, even signed out, can reach ${list(at('public'))}?`)
  if (at('shared').length) out.push(`Is it meant that any signed-in user can reach other people's data in ${list(at('shared'))}?`)
  return out
}
const ROLE = 'Which database role does your app connect as? Check again with that role, because it decides whether the rules apply.'

function fromToday(kind: CheckKind, r: ProjectReport | PostgresReport): { answer: Answer; shared: SharedCheck } {
  const problem = 'problem' in r ? r.problem : null, warnings = 'warnings' in r ? r.warnings : [], things = r.today.things
  const pickOut = (...levels: string[]) => things.filter((t) => levels.includes(t.level))
  const problems = pickOut('unlocked', 'promotable').map((t) => item(t, r.fixes.find((f) => f.table === t.name)?.sql))
  const review = [...pickOut('public', 'shared', 'conditional').map((t) => item(t)), ...warnings.map((why) => ({ what: 'how your app connects', why }))]
  const complete = !problem && things.length > 0 && r.today.complete && !r.errors.length && things.every((t) => t.level !== 'unknown') && (!('complete' in r) || r.complete)
  const status: Status = problems.length ? 'problems' : !complete ? 'incomplete' : review.length ? 'review' : 'clear'
  const answer = finish({
    check: 'today', kind, status, complete, problems, review, untested: pickOut('unknown').map((t) => item(t)), private: pickOut('private').map((t) => t.name), errors: errorsOf(r.errors),
    questions: [...openQuestion(things), ...('facts' in r && r.facts.roleFrom === 'assumed' && !problem ? [ROLE] : [])],
    ...(problem ? { summary: `Nothing was tested. ${problem.why}`, next: `Tell the user this could not be checked, and why. ${NEVER_PASS}` } : !things.length ? { summary: 'No tables, views or functions were found, so nothing was tested.' } : {}),
  })
  return { answer, shared: { version: 2, check: 'today', kind, status, complete, things: things.map(slim), cells: Object.fromEntries(Object.entries(r.grid).map(([k, c]) => [k, [c.result]])) } }
}

async function change({ kind, files, change: later = [], connectsAs }: Ask): Promise<{ answer: Answer; shared: SharedCheck }> {
  const seen = new Set<string>()
  const steps = later.map((c, i) => { const path = seen.has(c.path) ? `${c.path} (${i + 1})` : c.path; seen.add(path); return { path, sql: c.sql } })
  const empty = (await Promise.all(steps.map(async (s) => ((await parseFile(s)).length ? [] : [s])))).flat()
  if (!steps.length || empty.length) return failed(kind, empty.length ? empty.map((s) => ({ file: s.path, line: 1, message: 'There is no SQL here to test.' })) : [{ file: '', line: 0, message: 'No new migration was given.' }])
  // The new migration may already be saved in the project. It must not count as there before.
  const saved = steps.flatMap((s) => { const exact = files.filter((f) => f.path === s.path), ends = files.filter((f) => f.path.endsWith(`/${s.path}`) || s.path.endsWith(`/${f.path}`)); return exact.length ? exact : ends.length === 1 ? ends : [] })
  const rest = files.filter((f) => !saved.includes(f))
  const r = await testChange({ translation: await before(kind, rest, connectsAs), change: steps })
  if (r.outcome === 'failed') return failed(kind, errorsOf(r.errors))
  const problems: AnswerItem[] = [], review: AnswerItem[] = [], untested: AnswerItem[] = [], things = r.added, cells: SharedCheck['cells'] = {}, gains = new Map<string, string[]>()
  for (const [k, v] of Object.entries(r.verdicts)) {
    const { what, action, person } = split(k)
    cells[k] = [r.before[k]?.result ?? null, r.after[k]?.result ?? null, v]
    if (v === 'looser') { const key = `${what}\n${person}`; gains.set(key, [...(gains.get(key) ?? []), action]) }
    if (v === 'untested') untested.push({ what, who: WHO[person], can: [verb(action)], why: 'This could not be tried.' })
  }
  for (const [key, actions] of gains) {
    const [what, person] = key.split('\n') as [string, keyof typeof WHO], can = actions.map(verb), who = WHO[person]
    // People reaching their own rows, or admins, is usually the point of a change. Only a person can say.
    if (person === 'owner' || person === 'admin') review.push({ what, who, can, why: 'They could not do this before. That is fine if it is what this change is for.' })
    else problems.push({ what, who, can, why: actions.some((a) => a.startsWith('self-')) ? 'With this change, an ordinary user can give themselves a powerful role here.' : 'This change lets them in. They could not do this before.' })
  }
  for (const n of r.notes) (n.what === 'the project itself' || n.what.endsWith(': not tested') ? untested : review).push(n)
  const at = (...levels: string[]) => things.filter((t) => levels.includes(t.level))
  problems.push(...at('unlocked', 'promotable').map((t) => item(t))); review.push(...at('public', 'shared', 'conditional').map((t) => item(t))); untested.push(...at('unknown').map((t) => item(t)))
  const complete = !untested.length && Object.keys(cells).length > 0
  const status: Status = problems.length ? 'problems' : !complete ? 'incomplete' : review.length ? 'review' : 'clear'
  const answer = finish({ check: 'change', kind, status, complete, problems, review, untested, private: at('private').map((t) => t.name), errors: [], questions: [...openQuestion(things), ...(review.some((x) => x.what.startsWith('the role your app connects as')) ? [ROLE] : [])],
    ...(status === 'clear' && { next: 'This migration can be applied as far as access goes.' }), ...(status === 'problems' && { next: 'Change the migration so these people are kept out, then check it again before applying it. A new table needs access rules turned on and a rule that ties each row to its owner.' }) })
  return { answer, shared: { version: 2, check: 'change', kind, status, complete, things: things.map(slim), cells } }
}
function failed(kind: CheckKind, errors: Answer['errors']): { answer: Answer; shared: SharedCheck } {
  return { answer: finish({ check: 'change', kind, status: 'failed', complete: false, problems: [], review: [], untested: [], private: [], errors, questions: [] }), shared: { version: 2, check: 'change', kind, status: 'failed', complete: false, things: [], cells: {} } }
}
/** What the project holds now, as far as `testChange()` needs to be told. */
const before = async (kind: CheckKind, files: SqlFile[], connectsAs?: string): Promise<ChangeInput['translation']> =>
  kind === 'amplify' ? understandProject(files) : { files: [...files].sort(natural), userIds: {}, callables: [], ...(kind === 'supabase' ? { supabase: true } : { postgres: connectsAs ? { connectsAs } : {} }) }

async function move({ files, code = [], bundle }: Ask): Promise<Checked> {
  const r = await run({ sql: files, code }), verdicts = Object.entries(r.verdicts), at = (v: Verdict) => verdicts.filter(([, x]) => x === v).map(([k]) => k)
  const looser = at('looser').map((k): AnswerItem => { const { what, action, person } = split(k); return { what, who: WHO[person], can: [verb(action)], why: 'They could not do this before the move.' } })
  const open = r.today.things.filter((t) => t.level === 'unlocked' || t.level === 'promotable').map((t) => ({ ...item(t, r.translation.proposals.find((p) => p.table === t.name)?.original), why: `Already so in the original. ${t.why}` }))
  const untested = at('untested').map((k): AnswerItem => { const { what, action, person } = split(k); return { what, who: WHO[person], can: [verb(action)], why: 'This could not be tried on both sides.' } })
  const review = r.checklist.rows.filter((x) => x.status === 'needs-you' || x.status === 'could-not-read').map((x): AnswerItem => ({ what: `${x.what} (${x.file}:${x.line})`, why: x.why }))
  const problems = [...looser, ...open], errors = errorsOf([...r.errors.source, ...r.errors.target])
  const complete = !errors.length && !untested.length && verdicts.length > 0, status: Status = problems.length ? 'problems' : !complete ? 'incomplete' : review.length ? 'review' : 'clear'
  const c = r.checklist.counts
  const answer = finish({
    check: 'move', kind: 'supabase', status, complete, problems, review, untested, private: [], errors, questions: [],
    ...(looser.length ? {} : complete ? { summary: `Moving to Amplify lets nobody new in: ${verdicts.length} permissions compared.${open.length ? ` But ${many(open.length, 'was', 'were')} already open in the original: ${list(open.map((x) => x.what))}.` : ''}${c['needs-you'] ? ` ${many(c['needs-you'], 'part of the app needs', 'parts of the app need')} work by hand.` : ''}` } : {}),
    ...(status === 'review' && { next: 'Show the user the parts that need work by hand.' }), ...(status === 'clear' && { next: 'Ready to move.' }),
  })
  return { answer, ...(bundle !== undefined && !looser.length && complete && { files: await bundleFiles(bundle, r) }), shared: { cells: Object.fromEntries(verdicts.map(([k, v]) => [k, [r.source[k]?.result ?? 'untested', r.target[k]?.result ?? 'untested', v]])), checklist: { carried: c.carried, changed: c.changed, 'needs-you': c['needs-you'], 'could-not-read': c['could-not-read'] }, passed: r.passed } }
}

/** Runs one check and answers in the shared format, with the result to save if a link is wanted. */
export async function quickCheck(ask: Ask): Promise<Checked> {
  if (ask.check === 'move') return move(ask)
  if (ask.check === 'change') return change(ask)
  if (ask.kind === 'supabase') return fromToday('supabase', await checkSupabase(ask.files))
  if (ask.kind === 'amplify') return fromToday('amplify', await checkProject(ask.files))
  return fromToday('postgres', await checkPostgres(ask.files, ask.connectsAs ? { connectsAs: ask.connectsAs } : {}))
}
