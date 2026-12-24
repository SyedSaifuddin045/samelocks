import type { FullReport, PostgresReport, ProjectReport, Today } from '@samelocks/engine'
import type { Grid, OwnerPolicyProposal, Translation } from '@samelocks/engine/types'
import type { RepoFiles } from '@samelocks/server'
import type { LiveDatabase } from '@samelocks/engine/live'
import { useEffect, useSyncExternalStore } from 'react'
import { runCheck, runPostgres, runProject, type Watch } from './engine.ts'
import { choose, readRepo, type Auto, type Route, type Tools } from './repo.ts'
import { TOTAL, type Load } from './loading.ts'
import { orReload } from './reload.ts'
import { loadSample, type Sample } from './samples.ts'
import { keyOf, type Options, type Source } from './source.ts'
import { Failed, RUN_TROUBLE, TROUBLE, type Trouble } from './trouble.ts'

type Arrived = [key: string, cell: Grid[string]]
/** One check, kept in this tab's memory only. Pages read it, and it goes on when you move between them. */
export interface Run {
  key: string
  source: Source
  options: Options
  /** ask: the repo was already moved, so the person chooses what to check. */
  stage: 'reading' | 'running' | 'done' | 'trouble' | 'ask' | 'moved'
  route: Route | null
  files: Sample | null
  repo: RepoFiles | null
  auto: Auto | null
  /** What has arrived of the files the check needs. Null once they are all here. */
  load: Load | null
  translation: Translation | null
  checklist: FullReport['checklist'] | null
  today: Today | null
  proposals: OwnerPolicyProposal[]
  /** Results in the order they arrived. These grow in place, so read them, never compare them. */
  cells: { source: Arrived[]; target: Arrived[] }
  report: FullReport | null
  project: ProjectReport | PostgresReport | null
  trouble: Trouble | null
  /** The animation has been seen, so it is not shown again on the way back. */
  played: boolean
}

const runs = new Map<string, Run>(), stops = new Map<string, AbortController>(), repos = new Map<string, RepoFiles>(), listeners = new Set<() => void>()
const tell = () => { for (const l of listeners) l() }
const subscribe = (l: () => void) => { listeners.add(l); return () => void listeners.delete(l) }
function set(key: string, change: Partial<Run>) {
  const run = runs.get(key)
  if (!run) return
  runs.set(key, { ...run, ...change })
  tell()
}
const forgets = new Set<(address: string, by?: string) => void>()
/** For results of a repo that are kept somewhere else. `by` is whoever asked for the new copy. */
export const onForget = (f: (address: string, by?: string) => void) => void forgets.add(f)
/** Addresses this tab has asked for. The browser may still hold the first answer, so later reads go past it. */
const seen = new Set<string>()
export const wasRead = (address: string) => seen.has(address)
/** Puts a new copy in place of the old one, or none. Every result that came from the old copy goes, in all its variants, so an old result is never shown for new code. The check that asked for the new copy goes on. */
function replace(address: string, repo: RepoFiles | null, by?: string) {
  seen.add(address)
  if (repo) repos.set(address, repo)
  else repos.delete(address)
  for (const [key, r] of runs) if (key !== by && r.source.kind === 'repo' && r.source.address === address) { stops.get(key)?.abort(); stops.delete(key); runs.delete(key) }
  for (const f of forgets) f(address, by)
  tell()
}
/** Keeps a copy that was just read. A page that shows this repo starts its check again. */
export const keepRepo = (address: string, repo: RepoFiles, by?: string) => replace(address, repo, by)
/** A repo that was already read, or a new copy. */
export async function repoFor(address: string, tools: Tools = {}, by?: string): Promise<RepoFiles> {
  const had = tools.fresh ? null : repos.get(address), fresh = tools.fresh || wasRead(address)
  if (had) return had
  // The old results go now, and not once the new copy is here, because it may never come.
  replace(address, null, by)
  const repo = await readRepo(address, { ...tools, fresh })
  replace(address, repo, by)
  return repo
}
const databases = new Map<string, LiveDatabase>()
/** Keeps what a database looks like in this tab's memory, and nowhere else. A refresh forgets it. */
export function keepDatabase(live: LiveDatabase): Source {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => (n % 36).toString(36)).join('')
  databases.set(id, live)
  return { kind: 'database', id }
}
export const getRun = (key: string) => runs.get(key) ?? null
/** Plays the check again from the start. */
export const unplay = (key: string) => { if (runs.get(key)?.played) set(key, { played: false }) }
export const markPlayed = (key: string) => { if (!runs.get(key)?.played) set(key, { played: true }) }
export const stop = (key: string) => stops.get(key)?.abort()

const KEEP = 4
/** Starts the check unless it is already here. Only one runs at a time. */
export function begin(source: Source, options: Options, { fresh = false } = {}): string {
  const key = keyOf(source, options), have = runs.get(key)
  if (have && !fresh) return key
  for (const [k, c] of stops) { c.abort(); stops.delete(k); const other = runs.get(k); if (k !== key && other && other.stage !== 'done') runs.delete(k) }
  while (runs.size >= KEEP) runs.delete(runs.keys().next().value!)
  const control = new AbortController()
  stops.set(key, control)
  runs.set(key, { key, source, options, stage: 'reading', route: null, files: null, repo: null, auto: null, load: { got: 0, total: TOTAL }, translation: null, checklist: null, today: null, proposals: [], cells: { source: [], target: [] }, report: null, project: null, trouble: null, played: false })
  tell()
  void work(key, source, options, fresh, control)
  return key
}

async function work(key: string, source: Source, options: Options, fresh: boolean, control: AbortController) {
  const { signal } = control
  // A check that was replaced must not write over the new one.
  const mine = () => stops.get(key) === control
  const put = (change: Partial<Run>) => { if (mine()) set(key, change) }
  const watch: Watch = { signal, onAuto: (auto) => put({ auto }), onLoad: (load) => put({ load }), onStart: () => put({ auto: null, cells: { source: [], target: [] } }) }
  try {
    let files: Sample, route: Route | null = 'supabase', repo: RepoFiles | null = null
    if (source.kind === 'sample') files = await loadSample(source.name).catch(async (e: unknown) => { await orReload(e); throw new Failed(RUN_TROUBLE['no-start']) })
    else if (source.kind === 'database') {
      const live = databases.get(source.id)
      if (!live) throw new Failed(TROUBLE.database_gone)
      files = { sql: live.kind === 'supabase' ? live.files : [], code: [] }
      route = live.kind
      if (route !== 'supabase') repo = { repo: '', commit: null, root: '', sql: [], code: [], skipped: 0, moved: null, amplify: route === 'amplify' ? live.files : null, postgres: route === 'postgres' ? live.files : null }
    } else {
      repo = await repoFor(source.address, { signal, fresh, onAuto: (auto) => put({ auto }) }, key)
      files = { sql: repo.sql, code: repo.code }
      route = choose(repo)
      if (!route) throw new Failed(TROUBLE.unreadable)
      if (route === 'ask' || route === 'moved') {
        if (route === 'moved' || !options.original) return put({ stage: route, route, repo, files })
        route = 'supabase'
      }
    }
    put({ stage: 'running', route, repo, files })
    const cells = (side: 'source' | 'target') => (key2: string, cell: Grid[string]) => { if (mine()) runs.get(key)?.cells[side].push([key2, cell]) }
    if (route === 'supabase') {
      const report = await runCheck({ ...files, acceptOwnerPolicies: options.accept }, (p) => {
        if (p.stage === 'cell') cells(p.side)(p.key, p.cell)
        else if (p.stage === 'translated') put({ translation: p.translation, checklist: p.checklist })
        else put({ today: p.today, proposals: p.proposals })
      }, watch)
      put({ stage: 'done', report, today: report.today, proposals: report.translation.proposals, translation: report.translation, checklist: report.checklist, auto: null })
    } else {
      const add = cells('source'), on = (p: { key: string; cell: Grid[string] }) => add(p.key, p.cell)
      const project = route === 'amplify' ? await runProject(repo!.amplify!, on, watch) : await runPostgres(repo!.postgres!, options.as ? { connectsAs: options.as } : {}, on, watch)
      put({ stage: 'done', project, today: project.today, auto: null })
    }
  } catch (e) {
    put({ stage: 'trouble', auto: null, trouble: signal.aborted ? RUN_TROUBLE.stopped : e instanceof Failed ? e.trouble : RUN_TROUBLE.crashed })
  } finally { if (mine()) stops.delete(key) }
}

/** The check for this address, started if need be. Null for one moment, before the browser takes over. */
export function useRun(source: Source | null, options: Options): Run | null {
  const key = source ? keyOf(source, options) : ''
  const run = useSyncExternalStore(subscribe, () => runs.get(key) ?? null, () => null)
  const gone = !run
  useEffect(() => { if (source && gone) begin(source, options) }, [key, gone])
  // `key` stands for the source and the options, which are new objects each time.
  return run
}
