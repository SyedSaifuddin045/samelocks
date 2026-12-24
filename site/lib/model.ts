import type { Exposure } from '@samelocks/engine'
import type { Cell, Grid, Person, Verdict } from '@samelocks/engine/types'
import { DOES, ONE, PEOPLE, RANK, TABLE_ACTS, WAYS, cap, count, list, type Act, type Half } from './words.ts'

/** What one person got when they tried one thing, on both sides. */
export interface Permission { key: string; thing: string; act: Act; person: Person; before: Half; after: Half; verdict: Verdict | null; notes: [string, string] }
export type Kind = Exposure['kind']
export interface Thing { name: string; kind: Kind; cells: Partial<Record<Person, Partial<Record<Act, Permission>>>> }
export interface Model { things: Thing[]; people: Person[]; all: Permission[] }

/** Names can hold dots, so a key is read from its end. */
export function readKey(key: string): { thing: string; act: Act; person: Person } {
  const b = key.lastIndexOf('.'), a = key.lastIndexOf('.', b - 1)
  return { thing: key.slice(0, a), act: key.slice(a + 1, b) as Act, person: key.slice(b + 1) as Person }
}
export const kindOf = (act: Act): Kind => (act === 'view' ? 'view' : act === 'call' ? 'function' : 'table')
export const actsOf = (kind: Kind): Act[] => (kind === 'view' ? ['view'] : kind === 'function' ? ['call'] : [...TABLE_ACTS])
export const isWay = (act: Act) => (WAYS as readonly Act[]).includes(act)

export function buildModel(all: Permission[]): Model {
  const things = new Map<string, Thing>()
  for (const p of all) {
    let t = things.get(p.thing)
    if (!t) things.set(p.thing, (t = { name: p.thing, kind: 'table', cells: {} }))
    if (!isWay(p.act)) t.kind = kindOf(p.act)
    ;(t.cells[p.person] ??= {})[p.act] = p
  }
  return { things: [...things.values()], people: PEOPLE.filter((p) => all.some((x) => x.person === p)), all }
}
/** The comparison, as the engine reported it. A permission missing from one side was not tested there. */
export const fromGrids = (source: Grid, target: Grid, verdicts: Record<string, Verdict>): Model => buildModel(Object.entries(verdicts).map(([key, verdict]) => {
  const a = source[key], b = target[key]
  return { key, ...readKey(key), before: a?.result ?? 'untested', after: b?.result ?? 'untested', verdict, notes: [a?.detail ?? '', b?.detail ?? ''] }
}))
/** One side only, for "Who can get in today". */
export const fromGrid = (grid: Grid): Model => buildModel(Object.entries(grid).map(([key, c]) => ({ key, ...readKey(key), before: c.result, after: c.result, verdict: null, notes: [c.detail, ''] })))
export const fromCells = (cells: Record<string, [Cell, Cell, Verdict]>): Model => buildModel(Object.entries(cells).map(([key, [before, after, verdict]]) => ({ key, ...readKey(key), before, after, verdict, notes: ['', ''] })))

const cellsOf = (t: Thing, person?: Person) => (person ? [t.cells[person]] : Object.values(t.cells)).flatMap((c) => Object.values(c ?? {}))
export const worst = (t: Thing, person?: Person) => Math.min(9, ...cellsOf(t, person).map((p) => (p.verdict ? RANK[p.verdict] : 9)))
const byKind = (a: Thing, b: Thing) => (a.kind === 'table' ? 0 : 1) - (b.kind === 'table' ? 0 : 1)
/** What needs a look comes first: looser, not tested, stricter, then the rest. */
export const ordered = (things: Thing[]) => [...things].sort((a, b) => worst(a) - worst(b) || byKind(a, b))

export const tally = (m: Model) => {
  const n = { same: 0, stricter: 0, looser: 0, untested: 0, total: m.all.length }
  for (const p of m.all) if (p.verdict) n[p.verdict]++
  return n
}
/** An ordinary user who could not make themselves an admin before, and now can. */
export const promoted = (m: Model) => m.all.some((p) => isWay(p.act) && p.verdict === 'looser')
export const changesFor = (m: Model, person: Person) => m.all.filter((p) => p.person === person && p.verdict && p.verdict !== 'same' && !isWay(p.act)).length + (person === 'other' && promoted(m) ? 1 : 0)
export const isChange = (p: Permission) => p.verdict !== null && p.verdict !== 'same'

export interface Cut { thing: string; before: Half; after: Half; verdict: Verdict | null }
/** The places on one person's key. The blade has room for about six names. */
export function cutsFor(m: Model, person: Person, { max = 6, opens = false, keep = false } = {}): Cut[] {
  const mine = m.things.filter((t) => actsOf(t.kind).some((a) => t.cells[person]?.[a]))
  const does = (t: Thing) => (actsOf(t.kind).some((a) => t.cells[person]?.[a]?.before === 'allow') ? 0 : actsOf(t.kind).some((a) => t.cells[person]?.[a]?.before === 'untested') ? 1 : 2)
  const sorted = keep ? mine : [...mine].sort((a, b) => (opens ? does(a) - does(b) : worst(a, person) - worst(b, person)) || byKind(a, b))
  // The worst six are kept, with tables first: four cuts each, so their names line up.
  const shown = sorted.slice(0, max)
  // An ordinary user is the one who tries it, so the cut is on that key.
  const admin: Cut[] = !keep && person === 'other' && promoted(m) ? [{ thing: 'admin', before: 'deny', after: 'allow', verdict: 'looser' }] : []
  return [...admin, ...(keep ? shown : shown.sort(byKind)).flatMap((t) => actsOf(t.kind).flatMap((a) => { const p = t.cells[person]?.[a]; return p ? [{ thing: t.name, before: p.before, after: p.after, verdict: p.verdict }] : [] }))]
}

const SAID: Act[] = [...TABLE_ACTS, 'view', 'call'], place = (a: Act) => SAID.indexOf(a)
const group = (all: Permission[]) => {
  const by = new Map<string, string[]>()
  for (const p of [...all].sort((a, b) => place(a.act) - place(b.act))) by.set(p.thing, [...(by.get(p.thing) ?? []), DOES[p.act]])
  return [...by]
}
/** "read, add and change invoices and call owns_job" */
export const phrase = (all: Permission[]) => list(group(all).map(([thing, does]) => `${list(does)} ${thing}`))
const mineOf = (m: Model, person: Person) => m.all.filter((p) => p.person === person && !isWay(p.act))

/** One line under the two keys, saying what this person's keys show. */
export function explain(m: Model, person: Person): string {
  const mine = mineOf(m, person), who = ONE[person]
  const gained = mine.filter((p) => p.verdict === 'looser'), lost = mine.filter((p) => p.verdict === 'stricter' && p.before === 'allow' && p.after !== 'allow'), un = mine.filter((p) => p.verdict === 'untested').length
  const more = gained.filter((p) => p.before === 'allow'), fresh = gained.filter((p) => p.before !== 'allow'), short = (all: Permission[]) => (group(all).length > 3 ? `reach ${count(all.length)} more places` : phrase(all))
  if (person === 'other' && promoted(m) && !fresh.length) return 'The outlined cut is new. On Amplify, an ordinary user can make themselves an admin. In the original they could not.'
  if (fresh.length) return `The outlined ${fresh.length === 1 ? 'cut is' : 'cuts are'} new. On Amplify, ${who} can ${short(fresh)}. In the original they could not.`
  if (more.length) return `The outlined cut lets in more than before: ${who} gets more rows from ${more[0]!.thing} on Amplify than in the original.`
  if (un) return `Hatched places were not tested for ${who}, so we cannot say if they opened. There ${un === 1 ? 'is one' : `are ${un}`}.`
  if (lost.length) return `In the original, ${who} could ${group(lost).length > 3 ? `reach ${count(lost.length)} places` : phrase(lost)}${group(lost).length > 3 ? ' that' : '. On Amplify,'} ${lost.length === 1 ? 'that one no longer opens' : `${group(lost).length > 3 ? '' : `those ${count(lost.length)} `}no longer open`}${group(lost).length > 3 ? ' on Amplify' : ''}.`
  const open = mine.filter((p) => p.after === 'allow').length
  return open ? `The two keys match. ${cap(who)} gets into the same ${open} of ${mine.length} places on both.` : `Both keys are blank. ${cap(who)} opens nothing on either side.`
}
/** What one person gets from one thing, for the place on the key someone points at. */
export function placeOn(m: Model, person: Person, thing: string, single = false): string {
  const mine = m.all.filter((p) => p.person === person && p.thing === thing && !isWay(p.act)).sort((a, b) => place(a.act) - place(b.act)), who = ONE[person]
  const can = (side: 'before' | 'after') => { const all = mine.filter((p) => p[side] === 'allow'); return all.length ? `can ${list(all.map((p) => DOES[p.act]))} ${thing}` : `gets nothing from ${thing}` }
  const un = mine.some((p) => p.before === 'untested' || p.after === 'untested') ? ' Part of it was not tested.' : ''
  if (single) return `${cap(who)} ${can('before')}.${un}`
  return can('before') === can('after') ? `${cap(who)} ${can('before')}, on both sides.${un}` : `In the original, ${who} ${can('before')}. On Amplify, ${who} ${can('after')}.${un}`
}
/** The same, when there is only one key. */
export function reach(m: Model, person: Person): string {
  const mine = mineOf(m, person), who = cap(ONE[person]), open = mine.filter((p) => p.before === 'allow'), un = mine.filter((p) => p.before === 'untested').length
  const says = !open.length ? `${who} opened nothing we tried.` : group(open).length <= 3 ? `${who} can ${phrase(open)}.` : `${who} gets into ${open.length} of ${mine.length} places.`
  return un ? `${says} Hatched places were not tested. There ${un === 1 ? 'is one' : `are ${un}`}.` : says
}
