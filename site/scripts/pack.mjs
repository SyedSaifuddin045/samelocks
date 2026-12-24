// Makes compressed copies of the three large files a check needs, because not every host compresses them.
// Runs before `next build` and `next dev`. The names say nothing of gzip, so that no server unpacks them on the way.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const at = (p) => new URL(p, import.meta.url), modules = '../../node_modules/', out = '../generated/'
const FILES = { 'libpg-query': 'libpg-query/wasm/libpg-query.wasm', 'pglite-program': '@electric-sql/pglite/dist/pglite.wasm', 'pglite-data': '@electric-sql/pglite/dist/pglite.data' }
mkdirSync(at(out), { recursive: true })
const sizes = {}
for (const [name, file] of Object.entries(FILES)) {
  const full = readFileSync(at(modules + file)), packed = gzipSync(full, { level: 9 })
  packed[9] = 255 // The header names the system it was made on. "Unknown" keeps the file the same everywhere.
  writeFileSync(at(`${out}${name}.bin`), packed)
  sizes[name] = { packed: packed.length, full: full.length }
}
writeFileSync(at(`${out}sizes.json`), `${JSON.stringify(sizes, null, 2)}\n`)
