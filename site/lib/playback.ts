import type { Cell, Verdict } from '@samelocks/engine/types'
import { buildModel, readKey, type Model, type Permission, type Thing } from './model.ts'
import type { Run } from './session.ts'
import { TABLE_ACTS, type Act } from './words.ts'

export type Phase = 'reading' | 'translated' | 'original' | 'amplify' | 'done'
export interface Seen { translated: boolean; source: number; sourceDone: boolean; target: number; done: boolean }
const HOLD = 350, SPREAD = 750

/**
 * Paces results that arrive faster than anyone can watch. It never shows a
 * result that has not arrived, and adds at most about two seconds.
 */
export class Player {
  phase: Phase = 'reading'
  left = 0
  right = 0
  #held = 0
  step(ms: number, now: Seen, rush = false): boolean {
    const was = `${this.phase} ${Math.floor(this.left)} ${Math.floor(this.right)}`
    this.#held += ms
    const go = (n: number, have: number) => (rush ? have : Math.min(have, n + (Math.max(have, 24) / SPREAD) * ms))
    if (this.phase === 'reading') { if (now.translated && (rush || this.#held >= HOLD)) this.#to('translated') }
    else if (this.phase === 'translated') { if (rush || this.#held >= HOLD) this.#to('original') }
    else if (this.phase === 'original') { this.left = go(this.left, now.source); if (now.sourceDone && this.left >= now.source) this.#to('amplify') }
    else if (this.phase === 'amplify') { this.right = go(this.right, now.target); if (now.done && this.right >= now.target) this.#to('done') }
    return was !== `${this.phase} ${Math.floor(this.left)} ${Math.floor(this.right)}`
  }
  #to(phase: Phase) { this.phase = phase; this.#held = 0 }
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
