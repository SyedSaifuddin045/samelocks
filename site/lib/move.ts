import type { ChangeInput, ChangeReport } from '@samelocks/engine'
import type { SqlFile } from '@samelocks/engine/types'
import { useSyncExternalStore } from 'react'
import { runChanges } from './engine.ts'
import type { Auto } from './repo.ts'
import { onForget, repoFor } from './session.ts'
import { Failed, RUN_TROUBLE, TROUBLE, type Trouble } from './trouble.ts'

type TextFile = { path: string; text: string }
export type Tested = { path: string; sql: string; report: ChangeReport }
/** What was added to one moved app, and what each new migration does. Kept in this tab's memory only. */
export interface Move {
  key: string
  stage: 'reading' | 'testing' | 'none' | 'no-file' | 'bad-file' | 'edited' | 'done' | 'trouble'
  name: string
  /** How many migrations SameLocks wrote. */
  ours: number
  later: SqlFile[]
  /** The place of the one being tested. */
  at: number
  edited: string[]
  tested: Tested[]
  /** The app with every new migration in it, for testing one more. */
  base: ChangeInput['translation'] | null
  auto: Auto | null
  trouble: Trouble | null
}
const moves = new Map<string, Move>(), stops = new Map<string, AbortController>(), listeners = new Set<() => void>()
const tell = () => { for (const l of listeners) l() }
export const FILES = 'files'
const BY = 'move'
// The repo was read again somewhere else, so what we found in the old copy no longer counts.
onForget((address, by) => { if (by !== BY && moves.has(address)) { stops.get(address)?.abort(); stops.delete(address); moves.delete(address); tell() } })
export const stopMove = (key: string) => stops.get(key)?.abort()
export const getMove = (key: string) => moves.get(key) ?? null
export const useMove = (key: string): Move | null => useSyncExternalStore((l) => { listeners.add(l); return () => void listeners.delete(l) }, () => moves.get(key) ?? null, () => null)

function start(key: string, name: string, load: (signal: AbortSignal, onAuto: (a: Auto | null) => void) => Promise<{ name: string; files: TextFile[] }>) {
  for (const c of stops.values()) c.abort()
  const control = new AbortController(), { signal } = control
  stops.set(key, control)
  const put = (change: Partial<Move>) => { if (stops.get(key) !== control) return; moves.set(key, { ...moves.get(key)!, ...change }); tell() }
  moves.set(key, { key, stage: 'reading', name, ours: 0, later: [], at: 0, edited: [], tested: [], base: null, auto: null, trouble: null })
  tell()
  void (async () => {
    try {
      const got = await load(signal, (auto) => put({ auto }))
      put({ name: got.name })
      const { readMove } = await import('@samelocks/engine/moved')
      const found = await readMove(got.files)
      if (found.status === 'no-file' || found.status === 'bad-file') return put({ stage: found.status })
      if (found.status === 'edited') return put({ stage: 'edited', edited: found.paths })
      const { base, later } = found
      if (!later.length) return put({ stage: 'none', ours: base.files.length, base })
      put({ stage: 'testing', ours: base.files.length, later, base })
      const out = await runChanges({ base, later }, (p) => { const at = later.findIndex((f) => f.path === p.path); if (at !== moves.get(key)?.at) put({ at }) }, { signal, onAuto: (auto) => put({ auto }), onStart: () => put({ at: 0, auto: null }) })
      const tested = out.map((t) => ({ ...t, sql: later.find((f) => f.path === t.path)!.sql })), last = out.at(-1)!.report
      put({ stage: 'done', auto: null, tested, base: last.outcome === 'failed' ? null : { ...base, files: [...base.files, ...later], userIds: last.userIds, callables: last.callables } })
    } catch (e) {
      put({ stage: 'trouble', auto: null, trouble: signal.aborted ? RUN_TROUBLE.stopped : e instanceof Failed ? e.trouble : RUN_TROUBLE.crashed })
    } finally { if (stops.get(key) === control) stops.delete(key) }
  })()
}
export const checkMoved = (address: string, { fresh = false, again = fresh }: { fresh?: boolean; again?: boolean } = {}) => {
  if (!again && moves.has(address)) return
  start(address, address.replace(/^github\.com\//, ''), async (signal, onAuto) => { const r = await repoFor(address, { signal, onAuto, fresh }, BY); return { name: r.repo, files: r.moved ?? [] } })
}
const LIMIT = 20e6
/** Reads the files a person picked. They stay in this tab. */
export const checkFiles = (picked: File[]) => start(FILES, 'your app', async () => {
  const wanted = picked.filter((f) => /\.(sql|json)$/i.test(f.name))
  if (wanted.reduce((n, f) => n + f.size, 0) > LIMIT) throw new Failed({ ...TROUBLE.too_large, what: 'Those files are too large for this check.', fix: 'Pick only `samelocks.json` and what is in `migrations`.' })
  // A file picker gives bare names, so each one is put back where it belongs.
  return { name: 'your app', files: await Promise.all(wanted.map(async (f) => ({ path: f.webkitRelativePath || (f.name.endsWith('.sql') ? `migrations/${f.name}` : f.name), text: await f.text() }))) }
})
/** The ones that need a person come first. Within each kind, the order they run in. */
const URGENT: Record<ChangeReport['outcome'], number> = { failed: 0, opens: 1, untested: 2, review: 3, clear: 4 }
export const byNeed = (all: Tested[]) => [...all].sort((a, b) => URGENT[a.report.outcome] - URGENT[b.report.outcome])
