import { rowFor, value, type Plan } from '@samelocks/engine/attack'
import { ACTIONS, cellKey, type Cell } from '@samelocks/engine/types'
import { handler, json } from './http.ts'
import type { Rpc } from './store.ts'

/** What to ask the deployed sample, worked out by the engine ahead of time. */
export interface ProbePlan { plans: Plan[]; userIds: string[]; expected: Record<string, Cell> }
export interface ProbeTarget { url: string; key: string; owner: Login; other: Login }
export interface Login { email: string; password: string }
export interface ProbeResult { cells: Record<string, { result: Cell; expected: Cell; status: number }>; matched: number; total: number; ms: number }
type Person = 'stranger' | 'owner' | 'other'
type Row = Record<string, unknown>

/**
 * Attacks the deployed sample with two ordinary accounts and no admin access.
 * It creates its own rows, tries every action on them, then deletes them by ID.
 */
export async function runProbe({ plans, userIds, expected }: ProbePlan, t: ProbeTarget, get: typeof fetch = fetch): Promise<ProbeResult> {
  const began = Date.now(), base = t.url.replace(/\/$/, ''), ids = new Set(userIds)
  const call = async (method: string, path: string, o: { body?: unknown; jwt?: string; cookie?: string } = {}) => {
    const r = await get(base + path, { method, signal: AbortSignal.timeout(10_000), headers: { apikey: t.key, 'content-type': 'application/json', origin: new URL(base).origin, prefer: 'return=representation', ...(o.jwt && { authorization: `Bearer ${o.jwt}` }), ...(o.cookie && { cookie: o.cookie }) }, ...(o.body !== undefined && { body: JSON.stringify(o.body) }) })
    const text = await r.text(); let body: any = null; try { body = JSON.parse(text) } catch { /* not JSON */ }
    return { status: r.status, body, cookies: r.headers.getSetCookie() }
  }
  const signIn = async (who: Login) => {
    const r = await call('POST', '/auth/sign-in/email', { body: who })
    const cookie = r.cookies.map((c) => c.split(';')[0]!).filter((c) => !c.endsWith('=')).join('; ')
    const token = await call('GET', '/auth/token', { cookie })
    if (!token.body?.token) throw new Error(`Test sign-in failed (${r.status}, ${token.status})`)
    return { id: r.body.user.id as string, jwt: token.body.token as string }
  }
  const [owner, other] = await Promise.all([signIn(t.owner), signIn(t.other)])
  const w = { ids: { owner: owner.id, other: other.id, admin: '' } }
  const jwt = { stranger: undefined, owner: owner.jwt, other: other.jwt }
  const cells: ProbeResult['cells'] = {}, rows = new Map<string, Row>(), extra: { table: string; row: Row }[] = []
  const judge = (table: string, action: (typeof ACTIONS)[number], person: Person, r: { status: number; body: any }) => {
    const ok = r.status < 300 && Array.isArray(r.body) && r.body.length > 0
    const refused = r.status === 401 || r.status === 403 || (r.status < 300 && !ok) || (r.status === 409 && r.body?.code === 'WRITE_CONFLICT')
    const key = cellKey(table, action, person)
    cells[key] = { result: ok ? 'allow' : refused ? 'deny' : 'untested', expected: expected[key] ?? 'untested', status: r.status }
    return ok ? (r.body[0] as Row) : null
  }
  const ordered: Plan[] = []
  const place = (p: Plan) => { if (ordered.includes(p)) return; for (const f of Object.values(p.fks)) if (f.table !== p.table) place(plans.find((x) => x.table === f.table)!); ordered.push(p) }
  plans.forEach(place)
  const oneEach = (p: Plan) => p.pk.every((k) => ids.has(`${p.table}.${k}`))
  const where = (p: Plan, row: Row) => p.pk.map((k) => `${encodeURIComponent(k)}=eq.${encodeURIComponent(String(row[k]))}`).join('&')
  const people: Person[] = ['stranger', 'other', 'owner']

  try {
    for (const p of ordered) {
      const body = rowFor(plans, ids, w, p, 'fresh') as Row
      for (const [col, fk] of Object.entries(p.fks)) if (!ids.has(`${p.table}.${col}`) && rows.has(fk.table)) body[col] = rows.get(fk.table)![fk.column]
      for (const person of people) {
        const made = judge(p.table, 'insert', person, await call('POST', `/rest/${p.table}`, { jwt: jwt[person], body }))
        if (made && person === 'owner') rows.set(p.table, made); else if (made) extra.push({ table: p.table, row: made })
      }
      // A profile already exists for each account and cannot be added twice.
      if (!rows.has(p.table) && oneEach(p)) rows.set(p.table, { [p.pk[0]!]: owner.id })
    }
    await Promise.all(ordered.map(async (p) => {
      const row = rows.get(p.table); if (!row) return
      const col = p.cols.find((c) => !c.generated && !c.identity && !p.pk.includes(c.name) && !ids.has(`${p.table}.${c.name}`) && !p.fks[c.name])?.name ?? p.pk[0]!
      const same = row[col] ?? value(plans, ids, w, p.table, col, 'fresh')
      for (const person of people) {
        judge(p.table, 'select', person, await call('GET', `/rest/${p.table}?${where(p, row)}`, { jwt: jwt[person] }))
        judge(p.table, 'update', person, await call('PATCH', `/rest/${p.table}?${where(p, row)}`, { jwt: jwt[person], body: { [col]: same } }))
      }
    }))
    for (const p of [...ordered].reverse()) {
      const row = rows.get(p.table); if (!row) continue
      for (const person of people) if (judge(p.table, 'delete', person, await call('DELETE', `/rest/${p.table}?${where(p, row)}`, { jwt: jwt[person] }))) rows.delete(p.table)
    }
  } finally {
    for (const { table, row } of [...extra, ...[...ordered].reverse().filter((p) => rows.has(p.table) && !oneEach(p)).map((p) => ({ table: p.table, row: rows.get(p.table)! }))])
      await call('DELETE', `/rest/${table}?${where(plans.find((p) => p.table === table)!, row)}`, { jwt: owner.jwt }).catch(() => null)
  }
  for (const key of Object.keys(expected)) cells[key] ??= { result: 'untested', expected: expected[key]!, status: 0 }
  const all = Object.values(cells)
  return { cells, matched: all.filter((c) => c.result === c.expected).length, total: all.length, ms: Date.now() - began }
}

/** Always the same shape, whatever happened. */
export interface ProbeState {
  /** Of the most recent attempt. */
  state: 'never' | 'running' | 'done' | 'failed'
  /** The last run that finished, even when a newer one failed. */
  last: { finished_at: string; result: ProbeResult } | null
  /** When a new one may start. Null means now. */
  next_at: string | null
}

/**
 * GET /api/probe returns the current state. POST starts a run, at most every ten
 * minutes for all visitors together, then returns the state. During the wait it
 * returns the state too, which is not an error.
 */
export function probeRoutes(rpc: Rpc, run: () => Promise<ProbeResult>) {
  const state = async () => json(await rpc('last_probe') as ProbeState)
  return {
    GET: handler(state),
    POST: handler(async () => {
      const id = await rpc('claim_probe') as number | null
      if (id === null) return state()
      try { await rpc('finish_probe', { _id: id, _result: await run() }) } catch (e) {
        console.error(e)
        // Without a result, this records a failure. If even that fails, the run counts as failed after two minutes.
        await rpc('finish_probe', { _id: id, _result: null }).catch(console.error)
      }
      return state()
    }),
  }
}
