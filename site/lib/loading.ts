import { AGAIN } from './again.ts'
import { Failed, RUN_TROUBLE } from './trouble.ts'

/** The size of the three compressed files, from the build. Null if it is not known. */
export const TOTAL = Number(process.env.ENGINE_BYTES) || null
/** The database needs all three. A browser without them gets the recorded result, before anything is downloaded. */
export const canRun = () => typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && typeof DecompressionStream !== 'undefined'
/** How much has arrived. Real bytes only. */
export interface Load { got: number; total: number | null }
/** No word from the worker for this long means that a file is not coming. */
const SILENT = 30_000, IDLE = 120_000

interface Loading { worker: Worker; state: 'loading' | 'ready' | 'missing'; got: number; sure: boolean; heard: number; tell: () => void; idle?: ReturnType<typeof setTimeout> }
export const newWorker = (again = false) => new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module', name: again ? AGAIN : 'samelocks' })

function open(make: () => Worker): Loading {
  const l: Loading = { worker: make(), state: 'loading', got: 0, sure: true, heard: Date.now(), tell: () => {} }
  const hear = (e: MessageEvent<{ stage: string; got?: number; sure?: boolean }>) => {
    if (e.data.stage === 'loading') { l.got = e.data.got ?? l.got; l.sure = e.data.sure ?? l.sure }
    else if (e.data.stage === 'ready') l.state = 'ready'
    else if (e.data.stage === 'file-missing') l.state = 'missing'
    l.heard = Date.now()
    if (l.state !== 'loading') l.worker.removeEventListener('message', hear)
    l.tell()
  }
  l.worker.addEventListener('message', hear)
  l.worker.addEventListener('error', () => { if (l.state === 'loading') { l.state = 'missing'; l.tell() } })
  return l
}

let warm: Loading | null = null
const cool = () => { if (warm) { clearTimeout(warm.idle); warm.worker.terminate(); warm = null } }
/** Someone is about to start a check, so its worker starts loading now. The check then takes over this same worker. */
export function warmUp() {
  if (warm || !canRun()) return
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData || matchMedia('(prefers-reduced-data: reduce)').matches) return
  const mine = (warm = open(() => newWorker()))
  // A failure here is quiet. The check loads the files itself, and says so if they do not come.
  mine.tell = () => { if (warm === mine && mine.state === 'missing') cool() }
  mine.idle = setTimeout(() => { if (warm === mine) cool() }, IDLE)
}

/** A worker with everything in it, ready to start. Rejects when a file does not arrive, or on `signal`. */
export function readyWorker({ signal, onLoad, make, again = false }: { signal?: AbortSignal; onLoad?: (l: Load | null) => void; make?: () => Worker; /** Files came damaged or not at all, so fetch them anew. */ again?: boolean }): Promise<Worker> {
  const l = (!make && !again && warm) || open(make ?? (() => newWorker(again)))
  if (l === warm) { clearTimeout(l.idle); warm = null }
  return new Promise((resolve, reject) => {
    const end = () => { clearInterval(watch); signal?.removeEventListener('abort', stop); l.tell = () => {} }
    const fail = (e: Error) => { end(); l.worker.terminate(); reject(e) }
    const stop = () => fail(new Failed(RUN_TROUBLE.stopped))
    const look = () => {
      if (l.state === 'missing') return fail(new Error('A file did not arrive.'))
      if (l.state === 'ready') { end(); onLoad?.(null); return resolve(l.worker) }
      onLoad?.({ got: l.got, total: TOTAL && l.sure && l.got <= TOTAL ? TOTAL : null })
    }
    const watch = setInterval(() => { if (Date.now() - l.heard > SILENT) fail(new Error('A file stopped arriving.')) }, 1000)
    signal?.addEventListener('abort', stop, { once: true })
    l.tell = look
    look()
  })
}
