import type { ChangeInput, ChangeReport, ChangesInput } from './change.ts'
import type { FullReport, Input, Progress } from './index.ts'
import type { PostgresOptions } from './postgres.ts'
import type { PostgresReport, ProjectReport } from './project.ts'
import type { Grid, SqlFile } from './types.ts'

interface Options<P> { onProgress?: (p: P) => void; timeoutMs?: number; signal?: AbortSignal }
// Light enough for the page itself: it only reads and hashes text.
export { readMove, type Later } from './moved.ts'

export type ChangeProgress = { stage: 'cell'; side: 'before' | 'after'; key: string; cell: Grid[string] }

/**
 * Runs a check off the main thread. Pasted SQL can loop forever, so the worker is
 * stopped after `timeoutMs` whatever it is doing.
 */
function send<R, P>(worker: Worker, message: unknown, { onProgress, timeoutMs = 90_000, signal }: Options<P>): Promise<R> {
  return new Promise<R>((resolve, reject) => {
    const stop = (e: Error) => { clearTimeout(timer); worker.terminate(); reject(e) }
    const timer = setTimeout(() => stop(new Error('This took too long, so it was stopped. Nothing was proved either way.')), timeoutMs)
    signal?.addEventListener('abort', () => stop(new Error('Stopped.')), { once: true })
    worker.onerror = (e) => stop(new Error(e.message || 'The check could not start in this browser.'))
    worker.onmessage = ({ data }) => {
      if (data.stage === 'failed') stop(new Error(data.message))
      else if (data.stage === 'done') { clearTimeout(timer); worker.terminate(); resolve(data.report) }
      else onProgress?.(data)
    }
    worker.postMessage(message)
  })
}
export const runInWorker = (worker: Worker, input: Input, options: Options<Progress> = {}) => send<FullReport, Progress>(worker, input, options)
/** Tests one new migration. Needs a worker of its own: each stops when its check ends. */
export const testChangeInWorker = (worker: Worker, input: ChangeInput, options: Options<ChangeProgress> = {}) => send<ChangeReport, ChangeProgress>(worker, input, options)
export type ChangesProgress = ChangeProgress & { path: string }
/** Tests the migrations added since a move, in order. The time limit covers the whole list. */
export const testChangesInWorker = (worker: Worker, input: ChangesInput, options: Options<ChangesProgress> = {}) => send<{ path: string; report: ChangeReport }[], ChangesProgress>(worker, input, options)
export interface ProjectProgress { stage: 'cell'; key: string; cell: Grid[string] }
/** Checks any Amplify Gen 3 project from its `migrations/*.sql`, whether or not SameLocks wrote them. */
export const checkProjectInWorker = (worker: Worker, files: SqlFile[], options: Options<ProjectProgress> = {}) => send<ProjectReport, ProjectProgress>(worker, { project: files }, options)
/** Checks any Postgres app that keeps its access rules in the database, from its schema or migrations. */
export const checkPostgresInWorker = (worker: Worker, files: SqlFile[], app: PostgresOptions = {}, options: Options<ProjectProgress> = {}) => send<PostgresReport, ProjectProgress>(worker, { postgres: files, options: app }, options)
