import { describe, expect, it } from 'vitest'
import recorded from '../data/recorded.json' with { type: 'json' }
import { buildModel, cutsFor, explain, fromGrids, readKey } from '../lib/model.ts'
import { firstPerson, headline, outcomeOf, summary } from '../lib/verdict.ts'
import { todaySummary } from '../lib/today.ts'
import { grids } from './helpers.ts'

type Cells = Parameters<typeof grids>[0]
const model = (cells: Cells) => { const g = grids(cells); return fromGrids(g.source, g.target, g.verdicts) }
const PASS = 'Your locks still match.', same: Cells = { 'jobs.select.owner': ['allow', 'allow', 'same'], 'jobs.select.other': ['deny', 'deny', 'same'] }
describe('the headline', () => {
  it('says the locks match only when the engine passed it', () => {
    expect(headline(model(same), true)).toBe(PASS)
    for (const [cells, passed] of [[same, false], [{ ...same, 'x.select.other': ['deny', 'untested', 'untested'] }, true], [{ ...same, 'x.select.other': ['deny', 'allow', 'looser'] }, true], [{}, true]] as [Cells, boolean][]) { expect(headline(model(cells), passed)).not.toContain('match'); expect(outcomeOf(model(cells), passed)).not.toBe('passed') }
  })
  it('counts tighter by table, not by permission', () => {
    const four = Object.fromEntries(['select', 'insert', 'update', 'delete'].map((a) => [`invoices.${a}.stranger`, ['allow', 'deny', 'stricter']])) as Cells
    expect(headline(model({ ...same, ...four }), true)).toBe(`${PASS} One is tighter.`)
    expect(headline(model({ ...same, ...four, 'jobs.update.other': ['allow', 'deny', 'stricter'] }), true)).toBe(`${PASS} Some are tighter.`)
  })
  it('names who gained what', () => {
    expect(headline(model({ ...same, 'jobs.select.other': ['deny', 'allow', 'looser'] }), false)).toBe('Another user can now read jobs.')
    expect(headline(model({ 'jobs.select.stranger': ['deny', 'allow', 'looser'], 'jobs.update.stranger': ['deny', 'allow', 'looser'] }), false)).toBe('A stranger can now read and change jobs.')
    expect(headline(model({ 'profiles.self-insert.other': ['deny', 'allow', 'looser'] }), false)).toBe('Someone can now make themselves an admin.')
    expect(headline(model({ 'jobs.select.other': ['allow', 'allow', 'looser'] }), false)).toBe('Another user now gets more rows from jobs.')
  })
  it('never calls untested a pass in the line beside it', () => {
    expect(summary(model({ ...same, 'x.select.other': ['deny', 'untested', 'untested'] }), false)).toBe('1 of 3 permissions could not be tested. The other 2 are the same.')
    expect(summary(model({}), false)).toContain('not the same as being locked')
    expect(summary(model(same), true)).toBe('2 permissions compared. Nobody gained access and nobody lost it.')
  })
})
describe('Crewboard, as recorded from the engine', () => {
  const r = recorded.report as never as { source: never; target: never; verdicts: never; passed: boolean }, m = fromGrids(r.source, r.target, r.verdicts)
  it('reads as the design has it', () => {
    expect(headline(m, r.passed)).toBe(`${PASS} One is tighter.`)
    expect(summary(m, r.passed, { openTables: ['invoices'] })).toBe('51 permissions are the same. 12 are stricter, all on `invoices`. It was open to everyone, and now it lets nobody in.')
    expect(explain(m, 'stranger')).toBe('In the original, a stranger could read, add, change and delete invoices. On Amplify, those four no longer open.')
    expect(firstPerson(m)).toBe('stranger'); expect(cutsFor(m, 'stranger').map((c) => c.thing).filter((x, i, a) => a.indexOf(x) === i)).toEqual(['invoices', 'clients', 'job_notes', 'jobs', 'profiles', 'owns_job'])
  })
})
it('reads a key from its end, because names can hold dots', () => expect(readKey('my.odd.name.select.other')).toEqual({ thing: 'my.odd.name', act: 'select', person: 'other' }))

describe('who can get in today', () => {
  const base = { title: 'App', complete: true }, thing = (level: string, more = {}) => ({ name: 'notes', kind: 'table', level, why: 'Why.', stranger: [], other: [], raises: [], untested: [], ...more }) as never
  it('never says that an app is safe', () => {
    for (const x of [{ things: [], complete: true }, { things: [], complete: false }, { things: [thing('private')], complete: false }, { things: [thing('private')], complete: true }, { things: [thing('unknown', { untested: ['read'] })], complete: false }]) { const s = todaySummary({ ...base, ...x }); expect(`${s.title} ${s.line}`).not.toMatch(/\bsafe\b|secure|all locked/i) }
    expect(todaySummary({ ...base, things: [] })).toEqual({ title: 'Nothing was tested.', line: 'This is not a pass. We found no table, view or function to try.' })
    expect(todaySummary({ ...base, things: [thing('private')], complete: false }).title).toBe('This list is not complete.')
  })
  it('leads with the open table', () => {
    expect(todaySummary({ ...base, things: [thing('unlocked', { stranger: ['read', 'change'], other: ['read'] })] }).title).toBe('Anyone can change your notes.')
    expect(todaySummary({ ...base, things: [thing('promotable')] }).title).toBe('Anyone who signs up can become an admin.')
  })
})

describe('someone can make themselves an admin', () => {
  const m = buildModel([
    { key: 'profiles.select.other', thing: 'profiles', act: 'select', person: 'other', before: 'deny', after: 'deny', verdict: 'same', notes: ['', ''] },
    { key: 'profiles.self-insert.admin', thing: 'profiles', act: 'self-insert', person: 'admin', before: 'deny', after: 'allow', verdict: 'looser', notes: ['', ''] },
  ])
  it('is a new cut on the key of an ordinary user, never two blank keys', () => {
    expect(firstPerson(m)).toBe('other')
    expect(cutsFor(m, 'other')[0]).toEqual({ thing: 'admin', before: 'deny', after: 'allow', verdict: 'looser' })
    expect(explain(m, 'other')).toContain('can make themselves an admin')
  })
})
