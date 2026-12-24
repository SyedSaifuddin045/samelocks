import type { Cell, Person, Verdict } from '@samelocks/engine/types'
import { buildModel, isWay, readKey, type Model, type Permission, type Thing } from './model.ts'
import type { Run } from './session.ts'
import { PEOPLE, TABLE_ACTS, type Act } from './words.ts'

export type Phase = 'reading' | 'translated' | 'original' | 'amplify' | 'done'
export interface Seen { translated: boolean; source: number; sourceDone: boolean; target: number; done: boolean; /** Whether the try with this number deserves a longer look. */ look?: (side: 'original' | 'amplify', n: number) => boolean }
const HOLD = 350, SPREAD = 750
/** Step by step: how long each step stays, how many tries are shown one at a time, and how long the rest may take. */
const SLOW = { reading: 3600, translated: 5000, rest: 1800, single: 24, original: { each: 430, rest: 6500 }, amplify: { each: 280, rest: 4500 }, look: 1500 }

/**
 * Paces results that arrive faster than anyone can watch. It never shows a
 * result that has not arrived, and adds at most about two seconds. Step by
 * step, the same results are shown slowly enough to read.
 */
export class Player {
  readonly slow: boolean
  constructor(slow = false) { this.slow = slow }
  phase: Phase = 'reading'
  left = 0
  right = 0
  #held = 0
  step(ms: number, now: Seen, rush = false): boolean {
    const was = `${this.phase} ${Math.floor(this.left)} ${Math.floor(this.right)}`
    this.#held += ms
    const go = (n: number, have: number) => (rush ? have : Math.min(have, n + ms / (this.slow ? this.#pace(n, have, now) : SPREAD / Math.max(have, 24)))), hold = (slow: number, fast: number) => rush || this.#held >= (this.slow ? slow : fast)
    if (this.phase === 'reading') { if (this.slow && !now.translated) this.#held = 0; if (now.translated && hold(SLOW.reading, HOLD)) this.#to('translated') }
    else if (this.phase === 'translated') { if (hold(SLOW.translated, HOLD)) this.#to('original') }
    else if (this.phase === 'original') { this.left = go(this.left, now.source); if (this.left < now.source) this.#held = 0; if (now.sourceDone && this.left >= now.source && hold(SLOW.rest, 0)) this.#to('amplify') }
    else if (this.phase === 'amplify') { this.right = go(this.right, now.target); if (this.right < now.target) this.#held = 0; if (now.done && this.right >= now.target && hold(SLOW.rest, 0)) this.#to('done') }
    return was !== `${this.phase} ${Math.floor(this.left)} ${Math.floor(this.right)}`
  }
  /** Milliseconds for the next try. The first few are slow enough to read, and then it speeds up. */
  #pace(n: number, have: number, now: Seen) {
    const side = this.phase === 'amplify' ? 'amplify' : 'original', { each, rest } = SLOW[side]
    return now.look?.(side, Math.floor(n)) ? SLOW.look : n < SLOW.single ? each : Math.min(each, rest / Math.max(1, have - SLOW.single))
  }
  #far = 0
  /** How far the current step is, from 0 to 1. A step that tries locks counts them, and keeps the last part for the pause after them. It never goes back. */
  progress(now: Seen): number {
    const part = (ms: number) => Math.min(1, this.#held / ms), tried = (n: number, all: number, ended: boolean) => (all ? Math.min(1, n / all) * 0.9 : 0) + (ended && n >= all ? part(SLOW.rest) * 0.1 : 0)
    const far = this.phase === 'reading' ? (now.translated ? part(SLOW.reading) : 0) : this.phase === 'translated' ? part(SLOW.translated) : this.phase === 'original' ? (now.sourceDone ? tried(this.left, now.source, true) : 0) : this.phase === 'amplify' ? tried(this.right, Math.max(now.source, now.target), now.done) : 1
    return (this.#far = Math.max(this.#far, far))
  }
  #to(phase: Phase) { this.phase = phase; this.#held = 0; this.#far = 0 }
}

const waiting = (thing: string, act: Act, person: Permission['person']): Permission => ({ key: `${thing}.${act}.${person}`, thing, act, person, before: 'pending', after: 'pending', verdict: null, notes: ['', ''] })
/** Rows known from reading the code, before any result: open tables first, because those will change. */
function expected(run: Run): Permission[] {
  const open = new Set(run.translation?.openTables ?? []), named = (kind: string) => [...new Set((run.checklist?.rows ?? []).filter((r) => r.feature === 'database' && r.what.startsWith(`${kind} `)).map((r) => r.what.slice(kind.length + 1)))].filter((n) => /^[\w$-]+$/.test(n))
  const tables = named('table').sort((a, b) => Number(open.has(b)) - Number(open.has(a)) || (a < b ? -1 : 1)), people = ['stranger', 'other', 'owner'] as const
  return [
    ...tables.flatMap((t) => people.flatMap((p) => TABLE_ACTS.map((a) => waiting(t, a, p)))),
    ...named('view').flatMap((t) => people.map((p) => waiting(t, 'view', p))),
    ...(run.translation?.callables ?? []).flatMap((f) => people.map((p) => waiting(f.name, 'call', p))),
  ]
}

/** Draws the chart as it stands after so many results on each side. Rows that did not change keep their identity. */
export class Film {
  #rows = new Map<string, { sig: string; thing: Thing }>()
  frame(run: Run, left: number, right: number, finished: boolean): Model {
    const source = run.cells.source, target = run.cells.target, all = new Map<string, Permission>()
    // Once the original has been tried in full, only real permissions are shown.
    if (!run.today) for (const p of expected(run)) all.set(p.key, p)
    const real = source.map(([key]) => ({ ...readKey(key), key }))
    for (const k of real) if (!all.has(k.key)) all.set(k.key, waiting(k.thing, k.act, k.person))
    const put = (key: string, side: 'before' | 'after', result: Cell, note: string) => {
      const p = all.get(key) ?? waiting(readKey(key).thing, readKey(key).act, readKey(key).person)
      all.set(key, { ...p, [side]: result, notes: side === 'before' ? [note, p.notes[1]] : [p.notes[0], note] })
    }
    for (const [key, c] of source.slice(0, left)) put(key, 'before', c.result, c.detail)
    for (const [key, c] of target.slice(0, right)) put(key, 'after', c.result, c.detail)
    // The verdict is the engine's. Until it arrives, a half that has no partner yet has none.
    if (finished && run.report) for (const [key, verdict] of Object.entries(run.report.verdicts) as [string, Verdict][]) { const p = all.get(key); if (p) all.set(key, { ...p, verdict }) }
    const open = new Set(run.translation?.openTables ?? []), m = buildModel([...all.values()])
    const rank = (t: Thing) => (open.has(t.name) ? 0 : t.kind === 'table' ? 1 : t.kind === 'view' ? 2 : 3)
    const things = m.things.map((t) => {
      const sig = Object.values(t.cells).flatMap((c) => Object.values(c)).map((p) => `${p.key}${p.before}${p.after}${p.verdict}`).join(), old = this.#rows.get(t.name)
      if (old?.sig === sig) return old.thing
      this.#rows.set(t.name, { sig, thing: t })
      return t
    }).sort((a, b) => rank(a) - rank(b) || (a.kind === 'table' && b.kind === 'table' ? (a.name < b.name ? -1 : 1) : 0))
    return { ...m, things }
  }
}

/** The latest try, and everything tried on the same table so far. */
export interface Now { person: Person; thing: string; act: Act; result: Cell; /** What the same try did on the other copy. */ was: Cell | null; acts: Act[]; people: Person[]; done: Record<string, Cell> }
export function nowTrying(cells: Run['cells']['source'], n: number, other: Run['cells']['source'] = []): Now | null {
  const last = cells[n - 1]
  if (!last) return null
  const { person, thing, act } = readKey(last[0]), mine = cells.map(([key, c]) => ({ ...readKey(key), result: c.result })).map((k, i) => ({ ...k, i })).filter((k) => k.thing === thing)
  return { person, thing, act, result: last[1].result, was: other.find(([key]) => key === last[0])?.[1].result ?? null, acts: [...new Set(mine.map((k) => k.act))].filter((a) => !isWay(a) || a === act), people: PEOPLE.filter((p) => mine.some((k) => k.person === p)), done: Object.fromEntries(mine.filter((k) => k.i < n).map((k) => [`${k.act} ${k.person}`, k.result])) }
}
/** The first few tries worth a longer look: a stranger, or another user, who gets in. */
export const worthALook = (cells: Run['cells']['source']) => new Set(cells.flatMap(([key, c], i) => (c.result === 'allow' && ['stranger', 'other'].includes(readKey(key).person) ? [{ key, n: i + 1 }] : [])).slice(0, 4).map((x) => x.key))
