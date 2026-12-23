import { attackTable, type Prepared } from './attack.ts'
import type { World } from './simulate.ts'
import { ident, qualified } from './translate.ts'
import { ACTIONS, cellKey, type Grid, type OwnerPolicyProposal } from './types.ts'

const NAME = 'samelocks_owner_only'

/**
 * Writes each proposal for the original Supabase project too, and tries it there.
 * It is offered only if strangers and other users are then kept out, and the
 * owner can still do everything they could before. Each is undone afterwards.
 */
export async function proveFixes(source: World, s: Prepared, before: Grid, proposals: OwnerPolicyProposal[]): Promise<OwnerPolicyProposal[]> {
  const out: OwnerPolicyProposal[] = []
  for (const p of proposals) {
    const plan = s.plans.find((x) => x.table === p.table)
    if (!plan || s.unseeded.has(p.table)) { out.push(p); continue }
    const me = source.app ? source.app.asks(`${p.table}.${p.column}`) : '(select auth.uid())'
    if (!me) { out.push(p); continue }
    const mine = `${me} = ${ident(p.column)}`, table = qualified(p.table), role = source.app ? source.app.realRole : 'authenticated'
    // A table's own role is only held back by forced rules, and plain Postgres apps often connect as it.
    const force = source.app ? `\nalter table ${table} force row level security;` : ''
    const original = `alter table ${table} enable row level security;${force}\ncreate policy "${NAME}" on ${table}\n  for all${role ? ` to ${ident(role)}` : ''}\n  using (${mine})\n  with check (${mine});`
    let works = false
    try {
      await source.db.exec(original)
      const after = await attackTable(source, { ...s, unset: undefined }, plan), can = (g: Grid, a: (typeof ACTIONS)[number], who: 'stranger' | 'owner' | 'other') => g[cellKey(p.table, a, who)]?.result
      works = ACTIONS.some((a) => can(after, a, 'owner') === 'allow')
        && ACTIONS.every((a) => can(after, a, 'stranger') === 'deny' && can(after, a, 'other') === 'deny' && can(after, a, 'owner') === can(before, a, 'owner'))
      await source.db.exec(`drop policy "${NAME}" on ${table}; alter table ${table} disable row level security${force && `; alter table ${table} no force row level security`}`)
    } catch { /* It does not run here, so it is not offered. */ }
    out.push(works ? { ...p, original } : p)
  }
  return out
}
