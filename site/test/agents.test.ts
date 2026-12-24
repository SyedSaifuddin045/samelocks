import { readFileSync } from 'node:fs'
import type { ChangeReport } from '@samelocks/engine'
import { describe as group, expect, it } from 'vitest'
import { fill } from '../lib/agents.ts'
import { describe } from '../lib/change.ts'

const read = (f: string) => readFileSync(new URL(`../../docs/agents/${f}`, import.meta.url), 'utf8'), site = 'https://locks.example'
group('what agents read', () => {
  for (const f of ['llms.txt', 'SKILL.md']) {
    it(`${f}: names the command only once it is published`, () => {
      const off = fill(read(f), { site, published: false }), on = fill(read(f), { site, published: true })
      expect(off).not.toMatch(/npx|SITE|<!--|--json/); expect(on).toContain('npx samelocks change'); expect(on).not.toMatch(/SITE|<!--/); for (const t of [on, off]) { expect(t).toContain(`${site}/api/check?repo=`); for (const s of ['problems', 'failed', 'incomplete', 'review', 'clear', 'not_checked']) expect(t).toContain(s) }
    })
    it(`${f}: keeps its tables whole`, () => { for (const published of [true, false]) { const rows = fill(read(f), { site, published }).split('\n\n').map((p) => p.split('\n').filter((l) => l.startsWith('|'))).filter((r) => r.length); for (const t of rows) { const n = t.map((l) => l.replace(/`[^`]*`/g, '').split('|').length); expect(new Set(n).size, t.join('\n')).toBe(1) } } })
  }
})
group('a change that lets owners do more', () => {
  const report = (person: string): ChangeReport => ({ outcome: 'opens', before: { [`notes.delete.${person}`]: { result: 'deny', detail: '' } }, after: { [`notes.delete.${person}`]: { result: 'allow', detail: '' } }, verdicts: { [`notes.delete.${person}`]: 'looser' }, added: [], notes: [], errors: [], userIds: {}, callables: [] }) as unknown as ChangeReport
  it('is a question for them, not an alarm', () => { expect(describe(report('owner'))).toMatchObject({ bad: false, title: 'Owner can do more with this change.' }); expect(describe(report('stranger'))).toMatchObject({ bad: true, title: 'This lets someone new in.' }) })
})
