import { readFileSync, readdirSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { check, type Report, type SqlFile } from '../src/index.ts'

const dir = new URL('../../../samples/crewboard/supabase/migrations/', import.meta.url)
const files: SqlFile[] = readdirSync(dir).map((f) => ({ path: `supabase/migrations/${f}`, sql: readFileSync(new URL(f, dir), 'utf8') }))
const of = (r: Report, v: string) => Object.entries(r.verdicts).filter(([, x]) => x === v).map(([k]) => k)

describe('Crewboard', () => {
  let locked: Report, accepted: Report
  beforeAll(async () => { [locked, accepted] = await Promise.all([check(files), check(files, { acceptOwnerPolicies: ['invoices'] })]) }, 60_000)

  it('loads in both databases', () => { expect(locked.errors).toEqual({ source: [], target: [] }); expect(accepted.errors.target).toEqual([]) })
  it('tests every permission: 5 tables x 4 actions x 3 people, plus 1 function x 3', () => { expect(Object.keys(locked.verdicts)).toHaveLength(63); expect(of(locked, 'untested')).toEqual([]) })
  it('never makes access looser', () => { expect(of(locked, 'looser')).toEqual([]); expect(of(accepted, 'looser')).toEqual([]) })
  it('traces user IDs through foreign keys, and keeps other IDs', () => {
    expect(locked.translation.userIds).toEqual({ 'profiles.id': 'traced', 'clients.user_id': 'traced', 'jobs.user_id': 'traced', 'invoices.user_id': 'by name' })
  })
  it('finds the table left open', () => { expect(locked.translation.openTables).toEqual(['invoices']); expect(locked.source['invoices.select.stranger']!.result).toBe('allow') })
  it('locks it, which locks out the owner too', () => { expect(of(locked, 'stricter')).toHaveLength(12); expect(locked.target['invoices.select.owner']!.result).toBe('deny') })
  it('gives the owner back their rows once the rule is accepted', () => {
    expect(of(accepted, 'stricter').every((k) => k.startsWith('invoices.') && !k.endsWith('.owner'))).toBe(true)
    expect(accepted.target['invoices.select.owner']!.result).toBe('allow'); expect(accepted.passed).toBe(true)
  })
  it('gives every statement one status', () => { expect(locked.translation.findings.every((f) => f.line > 0 && f.what && f.why)).toBe(true) })
})
