// Builds the command line and the check it runs into dist/, with nothing left to install.
// The site's server runs dist/check-worker.mjs too.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rolldown } from 'rolldown'

const here = dirname(fileURLToPath(import.meta.url)), dist = join(here, 'dist'), engine = join(here, '../engine')
const from = createRequire(join(engine, 'package.json')), find = (p) => from.resolve(p)
const pglite = dirname(find('@electric-sql/pglite')), parser = dirname(find('libpg-query'))
rmSync(dist, { recursive: true, force: true }); mkdirSync(dist)

/** The assets sit beside the script. And nothing in the simulated database may start a program on the real computer. */
const tidy = { name: 'tidy', transform(code, id) {
  if (!id.startsWith(pglite)) return
  return { code: code.replaceAll('new URL("../', 'new URL("./').replaceAll('require("child_process")', 'null') }
} }

for (const [input, file] of [[join(here, 'src/main.ts'), 'samelocks.mjs'], [join(engine, 'src/node-worker.ts'), 'check-worker.mjs']]) {
  const b = await rolldown({ input, platform: 'node', plugins: [tidy], onLog: (level, log) => { if (log.code !== 'EVAL') console.warn(`${level}: ${log.message}`) } })
  // One file each, so every asset path starts from dist/.
  const { output } = await b.write({ file: join(dist, file), format: 'esm', codeSplitting: false, minify: true })
  if (output.length !== 1) throw new Error(`${file} was split into ${output.length} files`)
  await b.close()
}
const text = readFileSync(join(dist, 'check-worker.mjs'), 'utf8')
if (/child_process/.test(text)) throw new Error('The check could start a program. Look at what changed in pglite.')
const at = (a) => join(a.startsWith('libpg-query') ? parser : pglite, a)
const assets = [...new Set([...text.matchAll(/["'`](?:\.\/)?([\w-]+\.(?:tar\.gz|wasm|data))["'`]/g)].map((m) => m[1]))].filter((a) => existsSync(at(a)))
for (const a of ['pglite.wasm', 'pglite.data', 'libpg-query.wasm', 'pgcrypto.tar.gz']) if (!assets.includes(a)) throw new Error(`${a} was not found in the bundle`)
for (const a of assets) copyFileSync(at(a), join(dist, a))
console.log(`Built dist/ with ${assets.length} assets: ${assets.join(', ')}`)
