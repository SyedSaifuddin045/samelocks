// Writes the files in data/: the bundled samples, a recorded result and the live check's plan.
// Everything comes from the real engine: npm run samples -w @samelocks/site
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { attack, compare, loadTarget, run } from '@samelocks/engine'
import { readPlans } from '@samelocks/engine/attack'

const root = fileURLToPath(new URL('../../samples/', import.meta.url)), out = fileURLToPath(new URL('../data/', import.meta.url))
export function readSample(name: string) {
  const files = readdirSync(root + name, { recursive: true, encoding: 'utf8' }).map((p) => p.replaceAll('\\', '/')).filter((p) => /\.(sql|[jt]sx?|json)$/.test(p) && !/node_modules|dist/.test(p)).sort()
  const read = (path: string) => readFileSync(`${root}${name}/${path}`, 'utf8')
  return {
    sql: files.filter((p) => /migrations\/.*\.sql$/.test(p)).map((path) => ({ path, sql: read(path) })),
    code: files.filter((p) => !p.endsWith('.sql')).map((path) => ({ path, text: read(path) })),
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(`${out}samples`, { recursive: true })
  for (const name of ['crewboard', 'team-roles', 'chat']) writeFileSync(`${out}samples/${name}.json`, JSON.stringify(readSample(name)))

  const report = await run(readSample('crewboard'))
  if (!report.passed) throw new Error('Crewboard did not pass, so there is nothing to record.')
  writeFileSync(`${out}recorded.json`, JSON.stringify({ recorded_at: new Date().toISOString(), report }))

  // The deployed copy of Crewboard has the suggested rule for invoices.
  const { translation } = await run({ ...readSample('crewboard'), acceptOwnerPolicies: ['invoices'] })
  const world = await loadTarget(translation.files), userIds = Object.keys(translation.userIds)
  const plans = await readPlans(world), grid = await attack(world, new Set(userIds))
  await world.db.close()
  if (Object.values(compare(grid, grid)).includes('untested')) throw new Error('The live check needs an expected answer for every permission.')
  const expected = Object.fromEntries(Object.entries(grid).map(([k, c]) => [k, c.result]))
  writeFileSync(`${out}probe-plan.json`, JSON.stringify({ plans, userIds, expected }))
  console.log(`Wrote 3 samples, 1 recorded result with ${Object.keys(report.verdicts).length} permissions, and ${Object.keys(expected).length} live checks.`)
}
