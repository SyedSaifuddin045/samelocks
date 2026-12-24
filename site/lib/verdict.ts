import type { FullReport } from '@samelocks/engine'
import type { Person } from '@samelocks/engine/types'
import { changesFor, isWay, promoted, tally, type Model, type Permission } from './model.ts'
import { DOES, WHO, cap, count, list, names, some } from './words.ts'

export type Outcome = 'passed' | 'looser' | 'incomplete'
/** Only the engine's own `passed` can make a pass. */
export function outcomeOf(m: Model, passed: boolean): Outcome {
  const n = tally(m)
  return n.looser ? 'looser' : passed && !n.untested && n.total > 0 ? 'passed' : 'incomplete'
}

function gainedLine(gained: Permission[]): string {
  if (gained.some((p) => isWay(p.act))) return 'Someone can now make themselves an admin.'
  const things = [...new Set(gained.map((p) => p.thing))], who = [...new Set(gained.map((p) => WHO[p.person].toLowerCase()))]
  if (things.length > 1) return `Someone new can now get into ${things.length > 2 ? `${count(things.length)} places` : list(things)}.`
  const does = [...new Set(gained.map((p) => DOES[p.act]))], subject = cap(who.length > 1 ? list(who.map((w) => (w === 'another user' ? w : `the ${w}`))) : who[0] === 'stranger' ? 'a stranger' : who[0] === 'another user' ? who[0] : `the ${who[0]}`)
  return gained.every((p) => p.before === 'allow') ? `${subject} now ${who.length > 1 ? 'get' : 'gets'} more rows from ${things[0]}.` : `${subject} can now ${list(does)} ${things[0]}.`
}

/** The big line. "Your locks still match." appears only for a pass. */
export function headline(m: Model, passed: boolean): string {
  const outcome = outcomeOf(m, passed)
  if (outcome === 'looser') return gainedLine(m.all.filter((p) => p.verdict === 'looser'))
  if (outcome === 'incomplete') return 'Not a pass yet.'
  // Counted by table, view or function, because twelve stricter permissions are often one table.
  const tighter = new Set(m.all.filter((p) => p.verdict === 'stricter').map((p) => p.thing)).size
  return `Your locks still match.${tighter === 1 ? ' One is tighter.' : tighter ? ' Some are tighter.' : ''}`
}

export interface Extra { openTables?: string[]; stillOpen?: boolean; rows?: FullReport['checklist']['rows']; loadErrors?: 'source' | 'target' | null }
/** The line beside it: the counts, and what changed. */
export function summary(m: Model, passed: boolean, { openTables = [], stillOpen = false, rows = [], loadErrors = null }: Extra = {}): string {
  const n = tally(m), outcome = outcomeOf(m, passed), tight = [...new Set(m.all.filter((p) => p.verdict === 'stricter').map((p) => p.thing))]
  if (outcome === 'looser') return 'They could not do this before the move, so there is no download. This is a fault in our translation, not in your app.'
  const many = new Set(m.all.filter((p) => !isWay(p.act)).map((p) => p.thing)).size
  if (outcome === 'incomplete') {
    const why = loadErrors ? `, because some of the ${loadErrors === 'source' ? 'original' : 'translated'} SQL did not load` : ''
    if (!n.total) return 'There was nothing here we could test. That is not the same as being locked.'
    if (!n.untested) return `Some of the SQL did not load, so this list may be missing something. The ${some(n.total, 'permission')} we could test ${n.stricter ? `are the same or stricter` : 'are the same'}.`
    return `${n.untested} of ${some(n.total, 'permission')} could not be tested${why}. ${n.same + n.stricter === 0 ? 'Nothing else was compared.' : n.stricter ? `${n.same} are the same${many > 12 ? ` across ${many} tables, views and functions` : ''} and ${n.stricter} ${n.stricter === 1 ? 'is' : 'are'} stricter.` : `The other ${n.same} ${n.same === 1 ? 'is' : 'are'} the same.`}`
  }
  if (n.stricter) {
    const only = tight.length === 1 ? tight[0]! : null, was = only && openTables.includes(only), after = m.all.filter((p) => p.thing === only && p.after === 'allow').map((p) => p.person)
    const now = !after.length ? 'now it lets nobody in' : after.every((p) => p === 'owner') ? 'now only the owner gets in' : 'now fewer people get in'
    return `${n.same} permissions are the same. ${n.stricter} ${n.stricter === 1 ? 'is' : 'are'} stricter, ${n.stricter === 1 ? '' : tight.length === 1 ? 'all ' : ''}on ${names(tight)}.${was ? ` It was open to everyone, and ${now}.` : ''}`
  }
  const need = rows.filter((r) => r.status === 'needs-you'), lost = [
    need.some((r) => r.feature === 'storage' || /\bstorage\b/.test(r.what)) && 'files', need.some((r) => r.feature === 'live' || /realtime/.test(r.what)) && 'live updates',
    need.some((r) => /\bcron\b/.test(r.what)) && 'a scheduled job'].filter((x): x is string => !!x)
  const tail = need.length ? ` ${cap(count(need.length))} ${need.length === 1 ? 'feature needs' : 'features need'} you.${lost.length ? ` ${cap(list(lost))} ${lost.length === 1 && lost[0] === 'a scheduled job' ? 'has' : 'have'} no match on Amplify.` : ''}`
    : stillOpen ? ' Some doors were open before the move and still are.' : ''
  return `${some(n.total, 'permission')} compared. Nobody gained access and nobody lost it.${tail}`
}

/** What to say about one permission in the detail panel. */
export function reason(p: Permission): string {
  const rows = (s: string) => Number(/^(\d+)/.exec(s)?.[1] ?? 1), who = p.person === 'stranger' ? 'A stranger' : p.person === 'other' ? 'Another user' : p.person === 'admin' ? 'An admin' : 'The owner'
  if (p.verdict === 'looser' && p.before === 'allow') return `Opens on both sides, but ${some(rows(p.notes[0]), 'row')} before and ${some(rows(p.notes[1]), 'row')} after. More rows count as gained access.`
  if (p.verdict === 'looser') return `${who} could not do this before the move. This blocks the download.`
  if (p.verdict === 'stricter') return p.after === 'allow' ? `${who} sees fewer rows than before. Check that nobody needs them.` : `${who} lost this. Check that nobody needs it.`
  if (p.verdict === 'untested') return 'We cannot say who gets in here. Check it by hand.'
  return 'The result is the same as before the move.'
}
/** Whose key to show first: whoever gained something, then whoever has a change. */
export function firstPerson(m: Model): Person {
  const looser = m.all.find((p) => p.verdict === 'looser' && !isWay(p.act))
  return looser?.person ?? (promoted(m) ? 'other' : undefined) ?? m.people.find((p) => changesFor(m, p)) ?? (m.people.includes('admin') ? 'admin' : m.people.find((p) => m.all.some((x) => x.person === p && x.before === 'allow'))) ?? m.people[0] ?? 'stranger'
}
