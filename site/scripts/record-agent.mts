/** Records the two answers shown on /agents, from the same code that answers /api/check. Run: npm run samples */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { quickCheck } from '@samelocks/engine'

const DIR = new URL('../../samples/crewboard/supabase/migrations/', import.meta.url), files = readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort().map((f) => ({ path: `supabase/migrations/${f}`, sql: readFileSync(new URL(f, DIR), 'utf8') }))
const table = 'create table public.receipts (\n  id uuid primary key default gen_random_uuid(),\n  user_id uuid not null references auth.users(id),\n  photo text\n);'
const rule = '\nalter table public.receipts enable row level security;\ncreate policy "Owners only" on public.receipts\n  for all to authenticated\n  using ((select auth.uid()) = user_id)\n  with check ((select auth.uid()) = user_id);'
const path = 'supabase/migrations/20270108090000_receipts.sql'
const tries = []
for (const sql of [table, table + rule]) {
  const { answer, shared } = await quickCheck({ check: 'change', kind: 'supabase', files, change: [{ path, sql }] })
  if (!('things' in shared)) throw new Error('Not a check of a change')
  tries.push({ sql, answer, cells: Object.fromEntries(Object.entries(shared.cells).filter(([k]) => k.startsWith('receipts.'))) })
}
if (tries[0]!.answer.status !== 'problems' || tries[1]!.answer.status !== 'clear') throw new Error(`Expected problems, then clear: ${tries.map((t) => t.answer.status)}`)
writeFileSync(new URL('../data/agent.json', import.meta.url), `${JSON.stringify({ path, tries }, null, 1)}\n`)
console.log(tries.map((t) => t.answer.summary).join('\n'))
