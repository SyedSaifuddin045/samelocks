import { loadModule, parse } from 'libpg-query'
import type { SqlFile } from './types.ts'

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Node = any
export interface Statement { file: string; line: number; kind: string; node: Node; start: number; end: number; text: string }

/** The parser reports UTF-8 byte offsets; JavaScript strings use UTF-16 indexes. */
export function byteToIndex(sql: string): (byte: number) => number {
  if (/^[\x00-\x7f]*$/.test(sql)) return (b) => b
  const map: number[] = []
  let i = 0
  for (const ch of sql) {
    const cp = ch.codePointAt(0)!
    const bytes = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4
    for (let b = 0; b < bytes; b++) map.push(i)
    i += ch.length
  }
  map.push(i)
  return (b) => map[Math.min(b, map.length - 1)]!
}

/** Rewrites every `location` in a tree from bytes to string indexes, plus an offset. */
export function relocate(node: Node, at: (b: number) => number, base = 0): void {
  if (Array.isArray(node)) return node.forEach((n) => relocate(n, at, base))
  if (!node || typeof node !== 'object') return
  for (const [k, v] of Object.entries(node)) {
    if (k === 'location' && typeof v === 'number') node[k] = at(v) + base
    else relocate(v, at, base)
  }
}

/** Skips whitespace and comments, so a statement starts at its first keyword. */
function skipTrivia(sql: string, i: number): number {
  for (;;) {
    const m = /^(\s+|--[^\n]*(\n|$)|\/\*[\s\S]*?\*\/)/.exec(sql.slice(i))
    if (!m) return i
    i += m[0].length
  }
}

export const lineAt = (sql: string, i: number) => sql.slice(0, i).split('\n').length

/** Leftovers of the psql tool, such as `\\restrict` in a database dump, are not SQL. */
export const cleanSql = (sql: string) => sql.replace(/^\uFEFF/, ' ').replace(/^\\\w[^\n]*/gm, (m) => ' '.repeat(m.length))

export async function parseFile({ path, sql }: SqlFile): Promise<Statement[]> {
  await loadModule()
  sql = cleanSql(sql)
  if (!sql.trim()) return []
  const at = byteToIndex(sql)
  let stmts: Node[]
  try { stmts = ((await parse(sql)) as Node).stmts ?? [] }
  catch (e) {
    // Postgres would refuse this file too. Keep it as one unreadable piece so it is reported.
    const text = sql.trim(), start = sql.indexOf(text)
    return [{ file: path, line: lineAt(sql, start), kind: 'Unreadable', node: { message: (e as Error).message }, start, end: start + text.length, text }]
  }
  return stmts.map((s: Node) => {
    relocate(s.stmt, at)
    const from = s.stmt_location ?? 0
    const start = skipTrivia(sql, at(from))
    const end = s.stmt_len ? at(from + s.stmt_len) : sql.trimEnd().replace(/;$/, '').length
    const kind = Object.keys(s.stmt)[0]!
    return { file: path, line: lineAt(sql, start), kind, node: s.stmt[kind], start, end, text: sql.slice(start, end) }
  })
}

export async function parseSnippet(sql: string, base: number): Promise<Node[]> {
  await loadModule()
  const at = byteToIndex(sql)
  const { stmts = [] } = (await parse(sql)) as Node
  return stmts.map((s: Node) => (relocate(s.stmt, at, base), s.stmt))
}

export const names = (list: Node[] = []): string[] => list.map((n) => n.String?.sval ?? '*')
export const typeName = (t: Node): string => names(t?.names).filter((n) => n !== 'pg_catalog').join('.')
/** Tables outside `public` keep their schema so they never collide with one inside it. */
export const relName = (r: Node): string => (!r.schemaname || r.schemaname === 'public' ? r.relname : `${r.schemaname}.${r.relname}`)
export const fnName = (list: Node[]): string => names(list).filter((n) => n !== 'public').join('.')
