import type { ChangeInput, ChangeReport, ChangesInput, FullReport, PostgresOptions, PostgresReport, Progress, ProjectReport } from '@samelocks/engine'
import type { ChangesProgress, ProjectProgress } from '@samelocks/engine/client'
import type { SqlFile } from '@samelocks/engine/types'
import { backOnline, isOnline, sleepFor, type Auto } from './repo.ts'
import { readyWorker, type Load } from './loading.ts'
import { orReload } from './reload.ts'
import { Failed, RUN_TROUBLE } from './trouble.ts'

/** One check may take this long, whatever it is doing. The clock starts once its files are here, so a slow connection does not use it up. */
export const LIMIT = 90_000
export interface Watch { signal?: AbortSignal; onAuto?: (a: Auto | null) => void; /** What has arrived of the files. Null once they are all here. */ onLoad?: (l: Load | null) => void; /** A new worker has started, so what arrived before no longer counts. */ onStart?: () => void }
type Client = typeof import('@samelocks/engine/client')
type Told = { stage: string }

/**
 * Runs one check in a worker of its own. A file that does not arrive is loaded
 * again once. A worker that breaks is replaced once. Neither can turn into a pass:
 * only a report that the engine finished is ever returned.
 */
export async function inWorker<R>(go: (client: Client, worker: Worker, watch: (p: Told) => void) => Promise<R>, { signal, onAuto, onLoad, onStart }: Watch = {}, make?: () => Worker, wait = sleepFor): Promise<R> {
  let loads = 0, breaks = 0
  const say = (says: string, until: number | null = null) => onAuto?.({ says, from: Date.now(), until })
  for (;;) {
    let ready = false, missing = false, began = Date.now()
    try {
      if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') throw new Failed(RUN_TROUBLE['no-start'])
      const client = await import('@samelocks/engine/client')
      if (signal?.aborted) throw new Failed(RUN_TROUBLE.stopped)
      onStart?.()
      const worker = await readyWorker({ ...(signal && { signal }), ...(onLoad && { onLoad }), ...(make && { make }) })
      ready = true
      began = Date.now()
      // Extensions are loaded later. A missing one ends this worker at once.
      return await new Promise<R>((resolve, reject) => {
        go(client, worker, (p) => {
          if (p.stage === 'file-missing') { missing = true; worker.terminate?.(); reject(new Error('A file did not arrive.')) }
        }).then(resolve, reject)
      })
    } catch (e) {
      if (signal?.aborted) throw new Failed(RUN_TROUBLE.stopped)
      if (e instanceof Failed) throw e
      if (ready && Date.now() - began >= LIMIT - 500) throw new Failed(RUN_TROUBLE.timeout)
      try {
        if (ready && !missing) {
          if (breaks++) throw new Failed(RUN_TROUBLE.crashed)
          say('The check broke off. Starting it again by ourselves, in a fresh worker.')
          await wait(600, signal)
        } else if (!isOnline()) {
          say('You are offline. The check will start as soon as you are back.')
          await backOnline(signal)
        } else {
          if (loads++) throw (await orReload(e)) ?? new Failed(RUN_TROUBLE['no-start'])
          say('Part of the check did not load. Loading it again by ourselves.')
          await wait(1200, signal)
        }
      } catch (stop) { throw stop instanceof Failed ? stop : new Failed(RUN_TROUBLE.stopped) }
      onAuto?.(null)
    }
  }
}

const pass = <P extends Told>(watch: (p: Told) => void, on?: (p: P) => void) => (p: P) => { watch(p); if (p.stage !== 'ready' && p.stage !== 'file-missing') on?.(p) }
const opts = <P extends Told>(w: Watch, watch: (p: Told) => void, on?: (p: P) => void) => ({ onProgress: pass(watch, on), timeoutMs: LIMIT, ...(w.signal && { signal: w.signal }) })

export const runCheck = (input: { sql: SqlFile[]; code: { path: string; text: string }[]; acceptOwnerPolicies: string[] }, on: (p: Progress) => void, w: Watch = {}) =>
  inWorker<FullReport>((c, worker, watch) => c.runInWorker(worker, input, opts(w, watch, on)), w)
export const runProject = (files: SqlFile[], on: (p: ProjectProgress) => void, w: Watch = {}) =>
  inWorker<ProjectReport>((c, worker, watch) => c.checkProjectInWorker(worker, files, opts(w, watch, on)), w)
export const runPostgres = (files: SqlFile[], app: PostgresOptions, on: (p: ProjectProgress) => void, w: Watch = {}) =>
  inWorker<PostgresReport>((c, worker, watch) => c.checkPostgresInWorker(worker, files, app, opts(w, watch, on)), w)
export const runChange = (input: ChangeInput, w: Watch = {}) =>
  inWorker<ChangeReport>((c, worker, watch) => c.testChangeInWorker(worker, input, opts(w, watch)), w)
export const runChanges = (input: ChangesInput, on: (p: ChangesProgress) => void, w: Watch = {}) =>
  inWorker<{ path: string; report: ChangeReport }[]>((c, worker, watch) => c.testChangesInWorker(worker, input, opts(w, watch, on)), w)
