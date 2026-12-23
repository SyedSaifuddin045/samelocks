import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { CodeFile, SqlFile } from '../src/index.ts'
export function sample(name: string): { sql: SqlFile[]; code: CodeFile[] } {
  const root = fileURLToPath(new URL(`../../../samples/${name}/`, import.meta.url))
  const all = readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !/node_modules|dist/.test(e.parentPath)).map((e) => { const full = `${e.parentPath}/${e.name}`.replaceAll('//', '/'); return { path: full.slice(root.length), text: readFileSync(full, 'utf8') } })
  return { sql: all.filter((f) => /migrations\/.*\.sql$/.test(f.path)).map((f) => ({ path: f.path, sql: f.text })), code: all.filter((f) => !f.path.endsWith('.sql')) }
}
