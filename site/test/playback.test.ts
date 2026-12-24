import { describe, expect, it } from 'vitest'
import { Player, nowTrying, worthALook } from '../lib/playback.ts'

const seen = (o = {}) => ({ translated: true, source: 63, sourceDone: true, target: 63, done: true, ...o })
describe('the pace of the picture', () => {
  it('ends within about three seconds when everything is already here', () => { const p = new Player(); let ms = 0; while (p.phase !== 'done' && ms < 10_000) { p.step(16, seen()); ms += 16 } expect(p.phase).toBe('done'); expect(ms).toBeLessThan(3000) })
  it('never shows a result that has not arrived', () => { const p = new Player(); for (let i = 0; i < 500; i++) { p.step(16, seen({ source: 7, sourceDone: false, target: 0, done: false })); expect(p.left).toBeLessThanOrEqual(7) } expect(p.phase).toBe('original') })
  it('does not finish before the engine has', () => { const p = new Player(); for (let i = 0; i < 1000; i++) p.step(16, seen({ done: false }), true); expect(p.phase).toBe('amplify') })
})
describe('step by step', () => {
  const run = (o = {}) => { const p = new Player(true), at: Record<string, number> = {}; let ms = 0; while (p.phase !== 'done' && ms < 200_000) { p.step(16, seen(o)); ms += 16; at[p.phase] = (at[p.phase] ?? 0) + 16 } return { ms, at, p } }
  it('gives every step time to be read, and ends within a minute for a sample', () => { const { ms, at } = run({ look: (_s: string, n: number) => n < 5 }); expect(ms).toBeGreaterThan(25_000); expect(ms).toBeLessThan(60_000); for (const p of ['reading', 'translated', 'original', 'amplify']) expect(at[p], p).toBeGreaterThan(3000) })
  it('starts the clock on the first step when there is something to read', () => { const p = new Player(true); for (let i = 0; i < 1000; i++) p.step(16, seen({ translated: false })); for (let i = 0; i < 100; i++) p.step(16, seen()); expect(p.phase).toBe('reading') })
  it('fills each line from empty to full, without a jump and never backwards', () => {
    const p = new Player(true), top: Record<string, number> = {}; let phase = p.phase, was = 0
    for (let i = 0; i < 9000 && p.phase !== 'done'; i++) {
      p.step(16, seen()); const at = p.progress(seen())
      if (p.phase !== phase) { expect(was).toBeGreaterThan(0.97); if ((p.phase as string) !== 'done') expect(at).toBeLessThan(0.03); phase = p.phase } else { expect(at).toBeGreaterThanOrEqual(was); expect(at - was).toBeLessThan(0.03) }
      top[p.phase] = was = at
    }
    expect(Object.keys(top)).toEqual(['reading', 'translated', 'original', 'amplify', 'done'])
  })
  it('does not take longer for a big app', () => expect(run({ source: 5000, target: 5000 }).ms).toBeLessThan(60_000))
  it('never runs ahead of the engine', () => { const p = new Player(true); for (let i = 0; i < 5000; i++) p.step(16, seen({ source: 7, sourceDone: false, target: 0, done: false })); expect([p.phase, p.left]).toEqual(['original', 7]) })
  it('shows only what has been tried so far', () => {
    const c = (key: string, result: string) => [key, { result, detail: '' }] as never, cells = [c('jobs.select.stranger', 'deny'), c('bills.select.stranger', 'allow'), c('bills.select.owner', 'allow')]
    expect(nowTrying(cells, 0)).toBeNull(); expect(nowTrying(cells, 2, [c('bills.select.stranger', 'deny')])).toEqual({ person: 'stranger', thing: 'bills', act: 'select', result: 'allow', was: 'deny', acts: ['select'], people: ['stranger', 'owner'], done: { 'select stranger': 'allow' } })
    expect([...worthALook(cells)]).toEqual(['bills.select.stranger'])
  })
})
