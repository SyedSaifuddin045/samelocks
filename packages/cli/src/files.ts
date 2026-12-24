import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import type { TextFile } from '@samelocks/engine/pick'
import { picker } from '@samelocks/engine/pick'

const SKIP = /^(node_modules|\.git|dist|build|\.next|coverage|vendor|\.amplify|\.secrets)$/

/** Reads a folder the way the website reads a repo. Links are not followed, so nothing outside the folder is read. */
export function readFolder(root: string): { picked: ReturnType<ReturnType<typeof picker>['done']>; sql: TextFile[] } {
  const p = picker(), sql: TextFile[] = []
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = join(dir, e.name), path = relative(root, full).split(sep).join('/')
      if (e.isDirectory()) { if (!SKIP.test(e.name)) walk(full); continue }
      if (!e.isFile() || !p.want(path, statSync(full).size)) continue
      const text = readFileSync(full, 'utf8')
      if (/\.sql$/i.test(path)) sql.push({ path, text })
      p.add({ path, text })
    }
  }
  walk(resolve(root))
  return { get picked() { return p.done() }, sql }
}
