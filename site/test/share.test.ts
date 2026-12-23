import { describe, expect, it, vi } from 'vitest'
import { readReceipt } from '../../packages/server/src/receipts.ts'
import recorded from '../data/recorded.json' with { type: 'json' }
import { saveReceipt, toReceipt } from '../lib/share.ts'
import { answer } from './helpers.ts'

const receipt = toReceipt({ source: { kind: 'sample', name: 'crewboard' }, repo: null } as never, recorded.report as never), now = async () => {}
describe('sharing a result', () => {
  it('sends names, results and counts, and the server takes it as it is', () => {
    expect(readReceipt(JSON.parse(JSON.stringify(receipt)))).toEqual(receipt); expect(receipt.passed).toBe(true); expect(Object.keys(receipt.cells)).toHaveLength(63); expect(JSON.stringify(receipt)).not.toMatch(/create |policy|select \*/i)
  })
  const save = (...a: (Response | Error)[]) => { const get = vi.fn(async () => { const x = a.shift()!; if (x instanceof Error) throw x; return x }); return saveReceipt(receipt, get as never, now).then((r) => ({ r, asked: get.mock.calls.length })) }
  it('gives the link', async () => expect(await save(answer(201, { id: 'abcdefabcdef' }))).toEqual({ r: { id: 'abcdefabcdef' }, asked: 1 }))
  it('tries once more when the server says that nothing was saved', async () => expect(await save(answer(503, { code: 'failed' }), answer(201, { id: 'abcdefabcdef' }))).toMatchObject({ asked: 2, r: { id: 'abcdefabcdef' } }))
  it('gives up after that', async () => expect(await save(answer(502, {}), answer(502, {}))).toMatchObject({ asked: 2, r: { problem: 'failed' } }))
  it('never saves twice: a lost connection may already have saved it', async () => expect(await save(new TypeError('lost'))).toMatchObject({ asked: 1, r: { problem: 'failed' } }))
  it('does not try again when the day is full, or when there is no store', async () => { expect(await save(answer(429, { code: 'full', message: 'Too many.' }))).toEqual({ asked: 1, r: { problem: 'full', says: 'Too many.' } }); expect(await save(answer(503, { code: 'unavailable', message: 'Off.' }))).toMatchObject({ asked: 1 }) })
})
