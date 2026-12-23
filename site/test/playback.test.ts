import { describe, expect, it } from 'vitest'
import { Player } from '../lib/playback.ts'

const seen = (o = {}) => ({ translated: true, source: 63, sourceDone: true, target: 63, done: true, ...o })
describe('the pace of the picture', () => {
  it('ends within about three seconds when everything is already here', () => { const p = new Player(); let ms = 0; while (p.phase !== 'done' && ms < 10_000) { p.step(16, seen()); ms += 16 } expect(p.phase).toBe('done'); expect(ms).toBeLessThan(3000) })
  it('never shows a result that has not arrived', () => { const p = new Player(); for (let i = 0; i < 500; i++) { p.step(16, seen({ source: 7, sourceDone: false, target: 0, done: false })); expect(p.left).toBeLessThanOrEqual(7) } expect(p.phase).toBe('original') })
  it('does not finish before the engine has', () => { const p = new Player(); for (let i = 0; i < 1000; i++) p.step(16, seen({ done: false }), true); expect(p.phase).toBe('amplify') })
})
