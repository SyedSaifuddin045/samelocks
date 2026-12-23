import type { ChangeInput } from './change.ts'
import type { SqlFile, Translation } from './types.ts'

/** Left in the moved project, so later migrations can still be checked. It holds names only: no SQL, no code. */
export interface SavedMove {
  version: 1
  /** Migrations SameLocks wrote, in order. sha256 of the text, line endings normalised to \n. */
  migrations: { path: string; sha256: string }[]
  userIds: Translation['userIds']
  callables: Translation['callables']
}
export type Later =
  /** `later` may be empty: nothing was added since the move. */
  | { status: 'ready'; base: ChangeInput['translation']; later: SqlFile[] }
  | { status: 'no-file' }
  /** Not JSON, the wrong version or the wrong shape. */
  | { status: 'bad-file' }
  /** A migration we wrote was changed or is missing, or a newer one would run before it. */
  | { status: 'edited'; paths: string[] }

export const MOVE_FILE = 'samelocks.json'
const MAX = { size: 2e6, migrations: 3000, userIds: 20_000, callables: 5000, args: 100, name: 400 }
const MIGRATION = /^migrations\/[^/\\\x00-\x1f]{1,250}\.sql$/

const plain = (s: string) => s.replaceAll('\r\n', '\n')
async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(plain(text)))
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function saveMove(t: ChangeInput['translation']): Promise<SavedMove> {
  return { version: 1, migrations: await Promise.all(t.files.map(async (f) => ({ path: f.path, sha256: await sha256(f.sql) }))), userIds: t.userIds, callables: t.callables }
}

const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const isName = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= MAX.name && !/[\x00-\x1f]/.test(x)
const isColumn = (x: unknown): x is string => isName(x) && /^.+\..+$/.test(x)

/** Anyone can edit this file, so every field is checked and copied. Extra fields are dropped. */
function parseMove(text: string): SavedMove | null {
  if (text.length > MAX.size) return null
  let x: unknown; try { x = JSON.parse(text.replace(/^\uFEFF/, '')) } catch { return null }
  if (!isObject(x) || x.version !== 1 || !Array.isArray(x.migrations) || !isObject(x.userIds) || !Array.isArray(x.callables)) return null
  const ids = Object.entries(x.userIds)
  if (!x.migrations.length || x.migrations.length > MAX.migrations || ids.length > MAX.userIds || x.callables.length > MAX.callables) return null
  const migrations: SavedMove['migrations'] = [], callables: SavedMove['callables'] = []
  for (const m of x.migrations as unknown[]) {
    if (!isObject(m) || typeof m.path !== 'string' || !MIGRATION.test(m.path) || typeof m.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(m.sha256)) return null
    // They were written in the order they run.
    if (migrations.length && m.path <= migrations.at(-1)!.path) return null
    migrations.push({ path: m.path, sha256: m.sha256 })
  }
  if (!ids.every(([k, v]) => isColumn(k) && (v === 'traced' || v === 'by name'))) return null
  for (const c of x.callables as unknown[]) {
    if (!isObject(c) || !isName(c.name) || !Array.isArray(c.args) || c.args.length > MAX.args) return null
    const args: SavedMove['callables'][number]['args'] = []
    for (const a of c.args as unknown[]) {
      // An argument may have no name.
      if (!isObject(a) || !(a.name === '' || isName(a.name)) || !(a.column === null || isColumn(a.column)) || typeof a.userId !== 'boolean') return null
      args.push({ name: a.name, column: a.column, userId: a.userId })
    }
    callables.push({ name: c.name, args })
  }
  return { version: 1, migrations, userIds: Object.fromEntries(ids) as SavedMove['userIds'], callables }
}

/**
 * Reads a moved project back. `files` may be the whole folder, with or without
 * its own name in front, as a browser's folder picker gives it.
 */
export async function readMove(files: { path: string; text: string }[]): Promise<Later> {
  const found = files.filter((f) => /(^|\/)samelocks\.json$/.test(f.path) && !/(^|\/)node_modules\//.test(f.path)).sort((a, b) => a.path.split('/').length - b.path.split('/').length || (a.path < b.path ? -1 : 1))[0]
  if (!found) return { status: 'no-file' }
  const saved = parseMove(found.text)
  if (!saved) return { status: 'bad-file' }
  const root = found.path.slice(0, -MOVE_FILE.length)
  const have = new Map(files.filter((f) => f.path.startsWith(root)).map((f) => [f.path.slice(root.length), plain(f.text)] as const).filter(([p]) => /^migrations\/[^/]+\.sql$/.test(p)))
  const ours = new Set(saved.migrations.map((m) => m.path)), last = saved.migrations.at(-1)!.path
  const hashes = await Promise.all(saved.migrations.map(async (m) => have.has(m.path) && (await sha256(have.get(m.path)!)) === m.sha256))
  const later = [...have.keys()].filter((p) => !ours.has(p)).sort((a, b) => (a < b ? -1 : 1))
  // One that sorts before ours would run in a different order from the one we test.
  const paths = [...saved.migrations.filter((_, i) => !hashes[i]).map((m) => m.path), ...later.filter((p) => p < last)].sort()
  if (paths.length) return { status: 'edited', paths }
  return { status: 'ready', base: { files: saved.migrations.map((m) => ({ path: m.path, sql: have.get(m.path)! })), userIds: saved.userIds, callables: saved.callables }, later: later.map((path) => ({ path, sql: have.get(path)! })) }
}
