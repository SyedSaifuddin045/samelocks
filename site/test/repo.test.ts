import { describe, expect, it, vi } from 'vitest'
import { MINUTE, WAITS, choose, readRepo, type Auto, type Tools } from '../lib/repo.ts'
import { Failed, TROUBLE } from '../lib/trouble.ts'
import { answer, repo } from './helpers.ts'

const f = [{ path: 'a.sql', sql: '' }], t = [{ path: 'samelocks.json', text: '{}' }]
describe('which check fits a repo', () => {
  it.each([
    ['moved, and the original is still there', { moved: t, sql: f }, 'ask'], ['moved', { moved: t }, 'moved'], ['moved wins over Amplify', { moved: t, amplify: f }, 'moved'], ['Supabase', { sql: f }, 'supabase'],
    ['Supabase wins over Amplify', { sql: f, amplify: f }, 'supabase'], ['Amplify', { amplify: f }, 'amplify'], ['any Postgres', { postgres: f }, 'postgres'], ['nothing', {}, null], ['empty lists', { amplify: [], postgres: [] }, null],
  ])('%s', (_, r, route) => expect(choose(repo(r as never))).toBe(route))
})

/** Plays the given answers in turn, and records each wait without waiting. */
function play(...answers: (Response | Error)[]) {
  const waits: number[] = [], said: string[] = [], get = vi.fn(async () => { const a = answers.shift(); if (!a) throw new Error('asked once too often'); if (a instanceof Error) throw a; return a })
  const tools: Tools = { get: get as never, now: () => 0, sleep: async (ms) => void waits.push(ms), online: () => true, onAuto: (a: Auto | null) => a && said.push(a.says) }
  return { waits, said, get, tools }
}
const bad = (status: number, code: string) => answer(status, { code, message: '' })
describe('reading a repo', () => {
  const good = repo({ sql: f })
  it('tries again twice, with growing waits, and says so', async () => {
    const p = play(bad(502, 'github_down'), new TypeError('network'), answer(200, good))
    expect(await readRepo('github.com/a/b', p.tools)).toEqual(good); expect(p.waits).toEqual(WAITS); expect(p.said).toHaveLength(2); expect(p.said[0]).toContain('Trying again by ourselves')
  })
  it('gives up after the third failure', async () => {
    const p = play(bad(502, 'github_down'), bad(502, 'github_down'), bad(502, 'github_down'))
    await expect(readRepo('github.com/a/b', p.tools)).rejects.toMatchObject({ trouble: { code: 'github_down', again: true } }); expect(p.get).toHaveBeenCalledTimes(3)
  })
  it.each(['not_found', 'too_large', 'no_migrations', 'no_rules', 'not_postgres', 'no_database'])('does not try %s again, because waiting cannot help', async (code) => {
    const p = play(bad(422, code))
    await expect(readRepo('github.com/a/b', p.tools)).rejects.toBeInstanceOf(Failed); expect([p.get.mock.calls.length, p.waits]).toEqual([1, []])
  })
  it('leaves a repo that was too slow to the person, who may still try again', async () => {
    const p = play(bad(504, 'too_slow'))
    await expect(readRepo('github.com/a/b', p.tools)).rejects.toMatchObject({ trouble: { code: 'too_slow', again: true } }); expect([p.get.mock.calls.length, p.waits]).toEqual([1, []])
  })
  it('counts down one minute after too many requests, then tries once', async () => {
    const p = play(bad(429, 'slow_down'), bad(429, 'slow_down'))
    await expect(readRepo('github.com/a/b', p.tools)).rejects.toMatchObject({ trouble: { code: 'slow_down' } }); expect(p.waits).toEqual([MINUTE])
  })
  it('waits while offline, then carries on', async () => {
    const p = play(answer(200, good)); let on = false
    expect(await readRepo('github.com/a/b', { ...p.tools, online: () => on, whenOnline: async () => { on = true } })).toEqual(good); expect(p.said[0]).toMatch(/^You are offline/)
  })
  it('refuses an answer of the wrong shape', async () => {
    const p = play(...[1, 2, 3].map(() => answer(200, { repo: 'a/b', sql: 'x' })))
    await expect(readRepo('github.com/a/b', p.tools)).rejects.toMatchObject({ trouble: { code: 'unreadable' } })
  })
  it('stops when asked', async () => {
    const c = new AbortController(); c.abort()
    await expect(readRepo('github.com/a/b', { signal: c.signal, get: (async () => { throw new DOMException('x', 'AbortError') }) as never })).rejects.toMatchObject({ name: 'AbortError' })
  })
  it('has a drawing, a reason and a next step for every trouble', () => { for (const x of Object.values(TROUBLE)) { expect(x.what, x.code).toMatch(/\.$/); expect(x.fix, x.code).toMatch(/\.$/); expect(x.drawing).toBeTruthy() } })
})
