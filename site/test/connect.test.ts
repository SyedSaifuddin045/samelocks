import { describe, expect, it, vi } from 'vitest'
import { connect, linkTrouble, readPasted } from '../lib/connect.ts'
import { keepDatabase } from '../lib/session.ts'
import { checkUrl, readPlace } from '../lib/source.ts'
import { answer } from './helpers.ts'

const LINK = 'postgresql://postgres.abc:hunter2@aws-0.example.com:5432/postgres'
describe('a link to a database', () => {
  it('names the usual mix-ups, and sends nothing for them', async () => {
    const get = vi.fn()
    for (const [typed, code] of [['', 'bad_link'], ['hello', 'bad_link'], ['https://github.com/a/b', 'bad_link'], ['https://abc.supabase.co', 'project_address'], ['https://supabase.com/dashboard/project/abc', 'project_address'], ['postgresql://postgres:[YOUR-PASSWORD]@db.example.com:5432/postgres', 'no_password'], ['mysql://a:b@c/d', 'other_database'], ['mongodb+srv://a:b@c/d', 'other_database'], ['Server=tcp:x.example.com;Database=y', 'other_database']] as const) {
      expect(linkTrouble(typed)?.code, typed).toBe(code); await expect(connect(typed, { get })).rejects.toMatchObject({ trouble: { code } })
    }
    expect(get).not.toHaveBeenCalled(); expect(linkTrouble(LINK)).toBeNull(); expect(linkTrouble(`psql "${LINK}"`)).toBeNull()
  })
  it('goes in the body, never in an address', async () => {
    const get = vi.fn(async (_url: string, _init: RequestInit) => answer(200, { kind: 'postgres', name: 'x', tables: 1, files: [{ path: 'a.sql', sql: '' }] }))
    expect(await connect(` ${LINK} `, { get: get as never })).toMatchObject({ kind: 'postgres', tables: 1 })
    const [url, init] = get.mock.calls[0]!; expect(url).toBe('/api/database'); expect(init.method).toBe('POST'); expect(init.body).toBe(JSON.stringify({ link: LINK }))
  })
  it('explains what the server answered', async () => { for (const code of ['wrong_password', 'ipv6_only', 'no_tables', 'slow_down']) await expect(connect(LINK, { get: (async () => answer(422, { code, message: '' })) as never })).rejects.toMatchObject({ trouble: { code } }) })
})
describe('what someone pastes', () => {
  it('takes our answer, or the SQL that makes the tables', () => {
    expect(readPasted(JSON.stringify({ samelocks: 1, kind: 'supabase', tables: 1, sql: 'create table a (id int);' }))).toMatchObject({ kind: 'supabase', tables: 1 })
    expect(readPasted('create table a (id uuid references auth.users(id));').kind).toBe('supabase'); expect(readPasted('CREATE TABLE a (id int);').kind).toBe('postgres')
  })
  it('refuses the rest', () => { for (const [t, code] of [['', 'not_an_answer'], ['{"samelocks": 1, "kind"', 'not_an_answer'], ['select 1', 'not_an_answer'], [JSON.stringify({ samelocks: 1, kind: 'supabase', tables: 0, sql: '' }), 'no_tables']] as const) expect(() => readPasted(t), t).toThrow(expect.objectContaining({ trouble: expect.objectContaining({ code }) })) })
})
it('the address of a database check holds an id and nothing about the database', () => {
  const source = keepDatabase({ kind: 'postgres', tables: 1, files: [{ path: 'a.sql', sql: 'create table wages (id int);' }] }), url = checkUrl({ source, view: 'today' })
  expect(url).toMatch(/^\/check\?db=[a-z0-9]{8}&view=today$/); expect(readPlace(new URLSearchParams(url.split('?')[1]))?.source).toEqual(source); expect(readPlace(new URLSearchParams('db=<b>'))).toBeNull()
})
