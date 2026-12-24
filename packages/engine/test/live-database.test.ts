import { readFileSync, readdirSync } from 'node:fs'
import { expect, test } from 'vitest'
import { checkPostgres, run } from '../src/index.ts'
import { LIVE_QUERY, readLive } from '../src/live.ts'
import { loadSource } from '../src/simulate.ts'
import { openPostgres } from '../src/postgres.ts'

const root = new URL('../../../samples/', import.meta.url)
const sample = (name: string) => { const dir = new URL(`${name}/supabase/migrations/`, root); return readdirSync(dir).map((f) => ({ path: `supabase/migrations/${f}`, sql: readFileSync(new URL(f, dir), 'utf8') })) }

test.each(['crewboard', 'team-roles', 'chat'])('%s, read back from a running database, gives the same answer as its files', async (name) => {
  const files = sample(name), w = await loadSource(files)
  const answer = (await w.db.query<{ copy_this: string }>(LIVE_QUERY)).rows[0]!.copy_this
  await w.db.close()
  const live = readLive(answer)!
  expect(live.kind).toBe('supabase')
  const [a, b] = [await run({ sql: files }), await run({ sql: live.files })]
  expect(b.errors).toEqual({ source: [], target: [] })
  const plain = (g: typeof a.source) => Object.fromEntries(Object.entries(g).map(([k, c]) => [k, c.result]).sort())
  expect(plain(b.source)).toEqual(plain(a.source))
  expect(b.verdicts).toEqual(a.verdicts)
  expect(b.passed).toBe(a.passed)
}, 60_000)
