import type { FullReport, Input, Progress } from './index.ts'

/**
 * Runs a check off the main thread. Pasted SQL can loop forever, so the worker is
 * stopped after `timeoutMs` whatever it is doing.
 */
export function runInWorker(worker: Worker, input: Input, { onProgress, timeoutMs = 90_000, signal }: { onProgress?: (p: Progress) => void; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<FullReport> {
  return new Promise<FullReport>((resolve, reject) => {
    const stop = (e: Error) => { clearTimeout(timer); worker.terminate(); reject(e) }
    const timer = setTimeout(() => stop(new Error('This took too long, so it was stopped. Nothing was proved either way.')), timeoutMs)
    signal?.addEventListener('abort', () => stop(new Error('Stopped.')), { once: true })
    worker.onerror = (e) => stop(new Error(e.message || 'The check could not start in this browser.'))
    worker.onmessage = ({ data }) => {
      if (data.stage === 'failed') stop(new Error(data.message))
      else if (data.stage === 'done') { clearTimeout(timer); worker.terminate(); resolve(data.report) }
      else onProgress?.(data)
    }
    worker.postMessage(input)
  })
}
