import { randomBytes } from 'node:crypto'
import type { Cell, Verdict } from '@samelocks/engine/types'
import { Refusal, handler, json, limiter, readBody } from './http.ts'
import type { Rpc } from './store.ts'

/**
 * A shareable result. The check runs in the visitor's browser, so this is what
 * their browser reported, not something the server proved. Every page showing one
 * must say so and offer to run it again. It holds no SQL and no code.
 */
export interface Receipt {
  source: { kind: 'sample' | 'repo'; name: string; commit: string | null }
  /** For each permission: what happened in the original, then on Amplify, then the verdict. */
  cells: Record<string, [before: Cell, after: Cell, verdict: Verdict]>
  checklist: { carried: number; changed: number; 'needs-you': number; 'could-not-read': number }
  passed: boolean
}
/** The verdicts `compare()` can give. Two that both open may still differ in how many rows they show. */
const POSSIBLE: Record<string, Verdict[]> = { 'deny allow': ['looser'], 'allow deny': ['stricter'], 'allow allow': ['same', 'stricter', 'looser'], 'deny deny': ['same'] }
for (const x of ['allow', 'deny', 'untested']) POSSIBLE[`untested ${x}`] = POSSIBLE[`${x} untested`] = ['untested']
/** 3,000 permissions with names of 150 letters come to about 650 KB. The database limit is set to match. */
export const MAX_BODY = 800e3
const fail = () => new Refusal(400, 'bad_receipt', 'That result could not be saved.')
const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

export function readReceipt(x: unknown): Receipt {
  if (!isObject(x) || !isObject(x.source) || !isObject(x.cells) || !isObject(x.checklist)) throw fail()
  const { kind, name, commit } = x.source
  if (kind !== 'sample' && kind !== 'repo') throw fail()
  if (typeof name !== 'string' || !(kind === 'repo' ? /^[\w-]{1,39}\/[\w.-]{1,100}$/ : /^[a-z-]{1,40}$/).test(name)) throw fail()
  if (commit != null && !(typeof commit === 'string' && /^[0-9a-f]{40}$/.test(commit))) throw fail()
  const cells = Object.entries(x.cells)
  if (!cells.length || cells.length > 3000) throw fail()
  for (const [k, v] of cells) if (!/^[^\s<>]{1,150}\.(select|insert|update|delete|view|call|self-update|self-insert|self-signup)\.(stranger|owner|other|admin)$/.test(k) || !Array.isArray(v) || v.length !== 3 || !v.every((p) => typeof p === 'string') || !Object.hasOwn(POSSIBLE, `${v[0]} ${v[1]}`) || !POSSIBLE[`${v[0]} ${v[1]}`]!.includes(v[2] as Verdict)) throw fail()
  const counts = x.checklist as Receipt['checklist']
  const pick = Object.fromEntries((['carried', 'changed', 'needs-you', 'could-not-read'] as const).map((k) => { const n = counts[k]; if (!Number.isInteger(n) || n < 0 || n > 1e5) throw fail(); return [k, n] })) as Receipt['checklist']
  // The pass is worked out here, never taken from the visitor.
  const values = cells.map(([, v]) => (v as Receipt['cells'][string])[2]), passed = x.passed === true && !values.includes('looser') && !values.includes('untested')
  return { source: { kind, name, commit: (commit as string | null) ?? null }, cells: Object.fromEntries(cells) as Receipt['cells'], checklist: pick, passed }
}

export function receiptRoutes(rpc: Rpc) {
  const slow = limiter(10, 60_000)
  return {
    /** POST /api/receipt */
    POST: handler(async (req) => {
      slow(req)
      const raw = await readBody(req.body, MAX_BODY, fail)
      let body: unknown; try { body = JSON.parse(Buffer.from(raw).toString('utf8')) } catch { throw fail() }
      const id = randomBytes(9).toString('base64url')
      if (await rpc('save_receipt', { _id: id, _payload: readReceipt(body) }) !== true) throw new Refusal(429, 'full', 'Too many results were saved today. Your check still counts; try sharing it tomorrow.')
      return json({ id }, 201)
    }),
    /** GET /api/receipt?id=... */
    GET: handler(async (req) => {
      const id = new URL(req.url).searchParams.get('id') ?? ''
      const found = /^[\w-]{12}$/.test(id) ? await rpc('read_receipt', { _id: id }) : null
      if (!found) throw new Refusal(404, 'not_found', 'There is no result with that link.')
      return json(found, 200, { 'cache-control': 'public, max-age=3600' })
    }),
  }
}
