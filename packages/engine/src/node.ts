import { Worker } from 'node:worker_threads'
import type { Ask, Checked } from './answer.ts'

/** Node only. Runs one check in a thread of its own, for the server and the command line. */
export interface Limits { timeoutMs: number
  /** Where `check-worker.mjs` is, from `packages/cli/dist`. Tests give `SOURCE` in `node-source.ts` instead. */
  worker: string | URL }
export class TookTooLong extends Error { constructor() { super('This took too long, so it was stopped. Nothing was proved either way.') } }
/** The check stopped by itself, for example when it ran out of memory. Not a mistake in how it was called. */
export class CheckStopped extends Error {}
/** How much one check may add to this process. The simulated disk is in memory too, so SQL that fills a table counts.
 * On Amplify's servers, which have 2.5 GB, an ordinary check adds up to 1.3 GB and the site itself takes 0.4 GB. On a Mac the same check adds 0.5 GB. */
const MEMORY = 1600e6

/**
 * SQL can loop forever or ask for endless memory, so the thread is stopped from
 * outside. It gets an empty environment: no key or password of ours is in reach.
 */
export function checkApart(ask: Ask, { timeoutMs, worker }: Limits): Promise<Checked> {
  const w = new Worker(/* turbopackIgnore: true */ /* webpackIgnore: true */ worker, { env: {}, workerData: ask, resourceLimits: { maxOldGenerationSizeMb: 768 }, stdout: true, stderr: true })
  let timer: NodeJS.Timeout | undefined, watch: NodeJS.Timeout | undefined
  const before = process.memoryUsage.rss()
  return new Promise<Checked>((resolve, reject) => {
    timer = setTimeout(() => reject(new TookTooLong()), timeoutMs)
    watch = setInterval(() => { if (process.memoryUsage.rss() - before > MEMORY) reject(new CheckStopped('This needed too much memory, so it was stopped. Nothing was proved either way.')) }, 50)
    w.once('message', (m: { done?: Checked; failed?: string }) => (m.done ? resolve(m.done) : reject(new CheckStopped(m.failed))))
    w.once('error', (e) => reject(new CheckStopped((e as Error).message))); w.once('exit', () => reject(new CheckStopped('The check stopped before it finished.')))
  }).finally(async () => { clearTimeout(timer); clearInterval(watch); await w.terminate() })
}
