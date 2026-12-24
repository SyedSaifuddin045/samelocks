import { randomBytes } from 'node:crypto'
import type { SharedCheck, SharedMove } from '@samelocks/engine'
import { Refusal, handler, json, limiter, readBody } from './http.ts'
import type { Rpc } from './store.ts'

/**
 * A shareable result. It holds no SQL and no code.
 *
 * `ranBy: visitor` means a browser or the command line reported it, and the server
 * did not prove it. Every page showing one must say so and offer to run it again.
 * `ranBy: server` means our own server ran the check. Nobody can ask for that word.
 */
export type AnyReceipt = Receipt | LocalMove | CheckReceipt
/** `local` is a project on someone's computer, or files sent to us. Its name is only what they called it. */
export interface Source { kind: 'sample' | 'repo' | 'local'; name: string; commit: string | null }
/** Before and after a move. For each permission: the original, then Amplify, then the verdict. */
export interface Receipt extends SharedMove { source: Source & { kind: 'sample' | 'repo' } }
/** The same, for a project on someone's computer. There is no repo to open again. */
export interface LocalMove extends SharedMove { source: Source & { kind: 'local' } }
/** Who can get in today, or what a new migration changes. Told apart by `version: 2`. */
export interface CheckReceipt extends SharedCheck { source: Source }
export type SavedReceipt = AnyReceipt & { ranBy: 'visitor' | 'server'; created_at: string }
type Verdict = SharedMove['cells'][string][2]
/** The verdicts `compare()` can give. Two that both open may still differ in how many rows they show. */
const POSSIBLE: Record<string, Verdict[]> = { 'deny allow': ['looser'], 'allow deny': ['stricter'], 'allow allow': ['same', 'stricter', 'looser'], 'deny deny': ['same'] }
for (const x of ['allow', 'deny', 'untested']) POSSIBLE[`untested ${x}`] = POSSIBLE[`${x} untested`] = ['untested']
/** 3,000 permissions with names of 150 letters come to about 650 KB. The database limit is set to match. */
export const MAX_BODY = 800e3
const fail = () => new Refusal(400, 'bad_receipt', 'That result could not be saved.')
const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

function readSource(x: unknown): Source {
  if (!isObject(x)) throw fail()
  const { kind, name, commit } = x
  if (kind !== 'sample' && kind !== 'repo' && kind !== 'local') throw fail()
  if (typeof name !== 'string' || !(kind === 'local' ? /^[\w][\w .-]{0,59}$/ : kind === 'repo' ? /^[\w-]{1,39}\/[\w.-]{1,100}$/ : /^[a-z-]{1,40}$/).test(name)) throw fail()
  if (commit != null && !(typeof commit === 'string' && /^[0-9a-f]{40}$/.test(commit))) throw fail()
  return { kind, name, commit: (commit as string | null) ?? null }
}

const LEVELS = ['unlocked', 'promotable', 'public', 'shared', 'conditional', 'private', 'unknown'], STATUS = ['problems', 'failed', 'incomplete', 'review', 'clear'], CELL = ['allow', 'deny', 'untested']
const isName = (x: unknown): x is string => typeof x === 'string' && /^[^\x00-\x1f<>]{1,150}$/.test(x)
/** Every field is checked and copied, so nothing else can be saved. There is no free text for a stranger to fill in. */
function readCheck(x: Record<string, unknown>): CheckReceipt {
  const source = readSource(x.source), { check, kind, things, cells } = x
  if ((check !== 'today' && check !== 'change') || !['supabase', 'amplify', 'postgres'].includes(kind as string) || !STATUS.includes(x.status as string) || typeof x.complete !== 'boolean' || !Array.isArray(things) || things.length > 1000 || !isObject(cells)) throw fail()
  const words = (w: unknown): string[] => { if (!Array.isArray(w) || w.length > 10 || !w.every((s) => typeof s === 'string' && /^[a-z ]{1,60}$/.test(s))) throw fail(); return [...w] as string[] }
  const list = things.map((t): SharedCheck['things'][number] => {
    if (!isObject(t) || !isName(t.name) || !['table', 'view', 'function'].includes(t.kind as string) || !LEVELS.includes(t.level as string)) throw fail()
    return { name: t.name, kind: t.kind as 'table', level: t.level as 'private', stranger: words(t.stranger), other: words(t.other), raises: words(t.raises) }
  })
  const all = Object.entries(cells)
  if (all.length > 3000) throw fail()
  for (const [k, v] of all) {
    const name = /^(.+)\.(select|insert|update|delete|view|call|self-update|self-insert|self-signup)\.(stranger|owner|other|admin)$/.exec(k)?.[1]
    if (!isName(name) || !Array.isArray(v) || v.length !== (check === 'today' ? 1 : 3) || !v.slice(0, 2).every((c) => CELL.includes(c as string) || (check === 'change' && c === null))) throw fail()
    if (check === 'change' && !['same', 'stricter', 'looser', 'untested', 'new', 'removed'].includes(v[2] as string)) throw fail()
  }
  // The status is what they reported, but never better than what they sent.
  const open = list.some((t) => t.level === 'unlocked' || t.level === 'promotable') || all.some(([k, v]) => (v as unknown[])[2] === 'looser' && /\.(stranger|other)$/.test(k))
  const partly = !x.complete || !all.length || list.some((t) => t.level === 'unknown') || all.some(([, v]) => (v as unknown[])[2] === 'untested')
  const look = list.some((t) => ['public', 'shared', 'conditional'].includes(t.level)), said = x.status as SharedCheck['status']
  const status = said === 'failed' ? said : open ? 'problems' : partly ? (said === 'problems' ? said : 'incomplete') : look && said === 'clear' ? 'review' : said
  return { source, version: 2, check, kind: kind as SharedCheck['kind'], status, complete: !partly, things: list, cells: Object.fromEntries(all) as SharedCheck['cells'] }
}

export function readReceipt(x: unknown): AnyReceipt {
  if (isObject(x) && x.version === 2) return readCheck(x)
  if (!isObject(x) || !isObject(x.cells) || !isObject(x.checklist)) throw fail()
  const source = readSource(x.source)
  const cells = Object.entries(x.cells)
  if (!cells.length || cells.length > 3000) throw fail()
  for (const [k, v] of cells) if (!/^[^\s<>]{1,150}\.(select|insert|update|delete|view|call|self-update|self-insert|self-signup)\.(stranger|owner|other|admin)$/.test(k) || !Array.isArray(v) || v.length !== 3 || !v.every((p) => typeof p === 'string') || !Object.hasOwn(POSSIBLE, `${v[0]} ${v[1]}`) || !POSSIBLE[`${v[0]} ${v[1]}`]!.includes(v[2] as Verdict)) throw fail()
  const counts = x.checklist as SharedMove['checklist']
  const pick = Object.fromEntries((['carried', 'changed', 'needs-you', 'could-not-read'] as const).map((k) => { const n = counts[k]; if (!Number.isInteger(n) || n < 0 || n > 1e5) throw fail(); return [k, n] })) as SharedMove['checklist']
  // The pass is worked out here, never taken from the visitor.
  const values = cells.map(([, v]) => (v as SharedMove['cells'][string])[2]), passed = x.passed === true && !values.includes('looser') && !values.includes('untested')
  return { source, cells: Object.fromEntries(cells) as SharedMove['cells'], checklist: pick, passed } as Receipt | LocalMove
}

/** Checks a result, saves it and returns the end of its link. */
export async function saveShared(rpc: Rpc, body: unknown, ranBy: SavedReceipt['ranBy']): Promise<string> {
  const id = randomBytes(9).toString('base64url'), receipt = readReceipt(body)
  if (await rpc('save_receipt', { _id: id, _payload: { ...receipt, ranBy } }) !== true) throw new Refusal(429, 'full', 'Too many results were saved today. Your check still counts; try sharing it tomorrow.')
  return id
}

export function receiptRoutes(rpc: Rpc) {
  const slow = limiter(10, 60_000)
  return {
    /** POST /api/receipt */
    POST: handler(async (req) => {
      slow(req)
      const raw = await readBody(req.body, MAX_BODY, fail)
      let body: unknown; try { body = JSON.parse(Buffer.from(raw).toString('utf8')) } catch { throw fail() }
      return json({ id: await saveShared(rpc, body, 'visitor') }, 201)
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
