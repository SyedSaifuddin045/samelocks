import { describe, expect, it, vi } from 'vitest'
import { inWorker } from '../lib/engine.ts'

vi.stubGlobal('Worker', class {})
/** Runs `inWorker` with a stand-in for each worker. Each step says how that worker ends. */
async function play(...steps: ('no-file' | 'crash' | 'done')[]) {
  const said: string[] = [], waits: number[] = [], make = vi.fn(() => ({}) as Worker)
  const result = await inWorker(async (_c, _w, tell) => {
    const s = steps.shift()
    if (s === 'no-file') { tell({ stage: 'file-missing' }); throw new Error('x') }
    tell({ stage: 'ready' })
    if (s === 'crash') throw new Error('memory')
    return 'report'
  }, { onAuto: (a) => a && said.push(a.says) }, make, async (ms) => void waits.push(ms)).catch((e) => e.trouble.code as string)
  return { result, said, workers: make.mock.calls.length }
}
describe('when the check itself breaks', () => {
  it('loads a missing file once more', async () => expect(await play('no-file', 'done')).toMatchObject({ result: 'report', workers: 2, said: [expect.stringContaining('Loading it again by ourselves')] }))
  it('then says it could not start', async () => expect(await play('no-file', 'no-file')).toMatchObject({ result: 'no-start', workers: 2 }))
  it('replaces a broken worker once', async () => expect(await play('crash', 'done')).toMatchObject({ result: 'report', workers: 2 }))
  it('then says that nothing was proved', async () => expect(await play('crash', 'crash')).toMatchObject({ result: 'crashed', workers: 2 }))
  it('stops for good when asked', async () => { const c = new AbortController(); c.abort(); await expect(inWorker(async () => 1, { signal: c.signal }, () => ({}) as Worker)).rejects.toMatchObject({ trouble: { code: 'stopped' } }) })
})
