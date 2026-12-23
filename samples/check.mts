// Checks one sample and prints the result: node samples/check.mts crewboard
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { run } from '../packages/engine/src/index.ts'

const names = ['crewboard', 'team-roles', 'chat'], name = process.argv[2] ?? 'crewboard'
if (!names.includes(name)) { console.error(`Choose one of: ${names.join(', ')}`); process.exit(1) }

const root = fileURLToPath(new URL(`./${name}/`, import.meta.url))
const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).map((p) => p.replaceAll('\\', '/')).filter((p) => /\.(sql|[jt]sx?|json)$/.test(p) && !/node_modules|dist/.test(p))
const read = (path: string) => readFileSync(root + path, 'utf8')
const report = await run({
  sql: files.filter((p) => /migrations\/.*\.sql$/.test(p)).map((path) => ({ path, sql: read(path) })),
  code: files.filter((p) => !p.endsWith('.sql')).map((path) => ({ path, text: read(path) })),
})

const verdicts = Object.entries(report.verdicts), count = (v: string) => verdicts.filter(([, x]) => x === v).length
console.log(`${name}: ${verdicts.length} permissions checked`)
console.log(`  same ${count('same')}, stricter ${count('stricter')}, looser ${count('looser')}, not tested ${count('untested')}`)
for (const [key, v] of verdicts) if (v !== 'same') console.log(`  ${v}: ${key}`)
const c = report.checklist.counts
console.log(`Nothing lost: ${c.carried} carried over, ${c.changed} changed, ${c['needs-you']} need you, ${c['could-not-read']} could not be read`)
console.log(report.passed ? 'Passed: nobody gained access.' : 'Not passed.')
process.exit(report.passed ? 0 : 1)
