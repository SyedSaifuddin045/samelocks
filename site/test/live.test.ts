import { describe, expect, it } from 'vitest'
import type { ProbeState } from '@samelocks/server'
import { liveModel, liveSays } from '../lib/live.ts'
import { firstPerson } from '../lib/verdict.ts'

type R = 'allow' | 'deny' | 'untested'
const run = (cells: Record<string, [expected: R, result: R]>) => liveModel({ state: 'done', next_at: null, last: { finished_at: '2026-12-23T18:42:00Z', result: { ms: 1, matched: 0, total: Object.keys(cells).length, cells: Object.fromEntries(Object.entries(cells).map(([k, [expected, result]]) => [k, { expected, result, status: 200 }])) } } } as never as ProbeState)!
describe('what AWS did, beside what was expected', () => {
  it('let in someone who should have been refused: looser, and said first', () => {
    const m = run({ 'jobs.select.other': ['deny', 'allow'], 'jobs.select.owner': ['allow', 'allow'] }), s = liveSays(m)
    expect(m.all[0]!.verdict).toBe('looser'); expect(s).toMatchObject({ open: true, title: 'AWS let someone in who should have been kept out.' }); expect(s.line).toContain('Another user could read `jobs` on the deployed app.'); expect(s.line).toContain('1 of 2 matched.'); expect(firstPerson(m)).toBe('other')
  })
  it('refused someone who should get in: the mild one', () => {
    const m = run({ 'jobs.select.owner': ['allow', 'deny'], 'jobs.select.other': ['deny', 'deny'] }), s = liveSays(m)
    expect(m.all[0]!.verdict).toBe('stricter'); expect(s).toMatchObject({ open: false, title: '1 of 2 matched on AWS.' }); expect(s.line).toContain('AWS refused it')
  })
  it('all three together: letting someone in wins over the count, and untested is told', () => {
    const s = liveSays(run({ 'a.select.owner': ['allow', 'deny'], 'a.insert.owner': ['allow', 'untested'], 'a.select.stranger': ['deny', 'allow'], 'a.update.stranger': ['deny', 'allow'], 'a.delete.owner': ['allow', 'allow'] }))
    expect(s.open).toBe(true); expect(s.title).toMatch(/^AWS let someone in/); expect(s.line).toContain('in two places'); expect(s.line).toContain('1 of 5 matched. 1 could not be tested.')
  })
  it('untested never counts as a match, or as letting someone in', () => { const m = run({ 'a.select.owner': ['allow', 'untested'], 'a.select.stranger': ['untested', 'allow'] }); expect(m.all.map((p) => p.verdict)).toEqual(['untested', 'untested']); expect(liveSays(m)).toMatchObject({ open: false, title: '0 of 2 matched on AWS.' }) })
})
