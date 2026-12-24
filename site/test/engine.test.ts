import { describe, expect, it, vi } from 'vitest'
import { inWorker } from '../lib/engine.ts'
import { readyWorker } from '../lib/loading.ts'

vi.stubGlobal('Worker', class {})
/** A worker that says these things as soon as it is listened to. */
function fake(...stages: string[]): Worker {
  const w = Object.assign(new EventTarget(), { terminate: vi.fn() })
  setTimeout(() => stages.forEach((stage, i) => w.dispatchEvent(new MessageEvent('message', { data: { stage, got: (i + 1) * 1000 } }))))
  return w as never as Worker
}
/** Runs `inWorker` with a stand-in for each worker. Each step says how that worker ends. */
async function play(...steps: ('no-file' | 'crash' | 'done')[]) {
  const said: string[] = [], waits: number[] = [], make = vi.fn(() => fake(steps[0] === 'no-file' ? (steps.shift(), 'file-missing') : 'ready'))
  const result = await inWorker(async () => {
    if (steps.shift() === 'crash') throw new Error('memory')
    return 'report'
  }, { onAuto: (a) => a && said.push(a.says) }, make, async (ms) => void waits.push(ms)).catch((e) => e.trouble.code as string)
  return { result, said, workers: make.mock.calls.length }
}
describe('when the check itself breaks', () => {
  it('loads a missing file once more', async () => expect(await play('no-file', 'done')).toMatchObject({ result: 'report', workers: 2, said: [expect.stringContaining('Loading it again by ourselves')] }))
  it('then says it could not start', async () => expect(await play('no-file', 'no-file')).toMatchObject({ result: 'no-start', workers: 2 }))
  it('replaces a broken worker once', async () => expect(await play('crash', 'done')).toMatchObject({ result: 'report', workers: 2 }))
  it('then says that nothing was proved', async () => expect(await play('crash', 'crash')).toMatchObject({ result: 'crashed', workers: 2 }))
  it('stops for good when asked', async () => { const c = new AbortController(); c.abort(); await expect(inWorker(async () => 1, { signal: c.signal }, () => fake('ready'))).rejects.toMatchObject({ trouble: { code: 'stopped' } }) })
  it('stops while the files are still coming, and ends that worker', async () => { const c = new AbortController(), w = fake('loading'), p = inWorker(async () => 1, { signal: c.signal }, () => w); setTimeout(() => c.abort(), 20); await expect(p).rejects.toMatchObject({ trouble: { code: 'stopped' } }); expect(w.terminate).toHaveBeenCalled() })
})
describe('loading the check', () => {
  it('reports the bytes the worker counted, and no total when it is not known', async () => {
    const seen: unknown[] = []; await readyWorker({ make: () => fake('loading', 'loading', 'ready'), onLoad: (l) => seen.push(l) })
    expect(seen).toEqual([{ got: 0, total: null }, { got: 1000, total: null }, { got: 2000, total: null }, null])
  })
  it('does not wait for ever for a file that stops', async () => { vi.useFakeTimers(); const p = readyWorker({ make: () => fake('loading') }), e = expect(p).rejects.toThrow('stopped arriving'); await vi.advanceTimersByTimeAsync(32_000); await e; vi.useRealTimers() })
})
