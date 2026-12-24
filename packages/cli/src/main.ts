#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import type { Answer, Checked, CheckKind, CheckName, SqlFile } from '@samelocks/engine'
import { CheckStopped, TookTooLong, checkApart } from '@samelocks/engine/node'
import { Refused } from '@samelocks/engine/pick'
import { fromFiles, toAsk } from '../../server/src/check.ts'
import { Refusal } from '../../server/src/http.ts'
import { fetchRepo } from '../../server/src/repo.ts'
import { readFolder } from './files.ts'
import { CODES, plain, print } from './print.ts'

/** The live site, for --share. Filled in when it is deployed. */
const SITE = ''
const HELP = `SameLocks: who can get into your app's data?

It loads your project's SQL into a simulated database on this computer, attacks
it as a signed-out visitor, a signed-in user and the owner, and says who got in.
Your real database is never touched, and nothing is uploaded unless you add --share.

  samelocks check [folder or GitHub repo]     who can get in today
  samelocks change <file.sql ...>             does a new migration let anyone in? Use - to read it from a pipe
  samelocks move [folder] [--out new-folder]  is it safe to move from Supabase to Amplify? --out writes the files to copy over your project

  --json             print the answer as JSON
  --share            save names and results, never SQL, and print a link to see them
  --project <folder> the project a new migration belongs to (default: this folder)
  --kind <name>      supabase, amplify or postgres (default: worked out)
  --as <role>        plain Postgres only: the database role your app connects as
  --timeout <sec>    stop after this long (default: 120)
  --site <address>   the SameLocks site to share to

Exit codes: 0 clear, 1 problems, 2 a person should look, 3 not fully tested or the SQL did not run, 4 not checked.
Only 0 means nothing was found and everything was tested.`

class Usage extends Error {}
const out = (s: string) => process.stdout.write(`${s}\n`)
const isRepo = (s: string) => /^(https?:\/\/)?(www\.)?github\.com\//i.test(s)

async function main(): Promise<number> {
  let parsed
  try { parsed = parseArgs({ allowPositionals: true, options: { json: { type: 'boolean' }, share: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, project: { type: 'string' }, kind: { type: 'string' }, as: { type: 'string' }, timeout: { type: 'string' }, site: { type: 'string' }, out: { type: 'string' } } }) }
  catch (e) { throw new Usage((e as Error).message) }
  const { values: o, positionals: [command, ...rest] } = parsed
  if (o.help || !command || command === 'help') { out(HELP); return command || o.help ? 0 : 4 }
  if (!['check', 'change', 'move'].includes(command)) throw new Usage(`There is no command "${command}".`)
  if (o.kind && !['supabase', 'amplify', 'postgres'].includes(o.kind)) throw new Usage('--kind must be supabase, amplify or postgres.')
  const seconds = Number(o.timeout ?? 120)
  if (!(seconds > 0 && seconds <= 3600)) throw new Usage('--timeout must be between 1 and 3600 seconds.')
  if (o.out && command !== 'move') throw new Usage('--out only works with move.')
  const site = (o.site ?? process.env.SAMELOCKS_SITE ?? SITE).replace(/\/$/, '')
  if (o.share && !/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(site)) throw new Usage('--share needs the address of the SameLocks site, starting with https://. Add --site.')

  const check: CheckName = command === 'check' ? 'today' : (command as 'change' | 'move')
  if (command === 'change' && !rest.length) throw new Usage('Name the new migration, like: samelocks change supabase/migrations/20270101_add_notes.sql')
  if (command !== 'change' && rest.length > 1) throw new Usage('Name one folder or repo.')
  const where = command === 'change' ? (o.project ?? '.') : (rest[0] ?? o.project ?? '.')
  if (o.out && existsSync(o.out) && (!statSync(o.out).isDirectory() || readdirSync(o.out).length)) throw new Usage(`${o.out} already exists and is not empty. Choose a new folder.`)
  if (!isRepo(where) && !(existsSync(where) && statSync(where).isDirectory())) throw new Usage(`There is no folder at ${where}.`)
  const root = resolve(where)
  const change: SqlFile[] = command !== 'change' ? [] : rest.map((p) => {
    if (p !== '-' && !(existsSync(p) && statSync(p).isFile())) throw new Usage(`There is no file at ${p}.`)
    const path = relative(root, resolve(p)).split(sep).join('/')
    return { path: p === '-' ? 'new-migration.sql' : path.startsWith('../') ? basename(p) : path, sql: readFileSync(p === '-' ? 0 : p, 'utf8') }
  })

  const q = { check, change, ...(o.kind && { kind: o.kind as CheckKind }), ...(o.as && { connectsAs: o.as }) }
  let ask, source: { kind: 'repo' | 'local'; name: string; commit: string | null }
  if (isRepo(where)) { const r = await fetchRepo(where); ask = toAsk(r, q); source = { kind: 'repo', name: r.repo, commit: r.commit } }
  else {
    const f = readFolder(root)
    // Loose SQL files get the same help as files sent to the site.
    try { ask = toAsk(f.picked, q) } catch (e) { if (!(e instanceof Refused) || (e.code !== 'no_migrations' && e.code !== 'not_found_here') || !f.sql.length) throw e; ask = fromFiles(f.sql, q) }
    source = { kind: 'local', name: basename(root).replace(/[^\w .-]/g, '-').replace(/^\W+/, '').slice(0, 60) || 'project', commit: null }
  }

  const checked = await checkApart({ ...ask, ...(o.out && { bundle: source.name }) }, { timeoutMs: seconds * 1000, worker: new URL('./check-worker.mjs', import.meta.url) })
  const extra: { link?: string | null; link_note?: string; written?: string } = {}
  if (o.share) Object.assign(extra, await share(site, source, checked))
  if (o.out && checked.files) { write(o.out, checked.files); extra.written = o.out }
  out(o.json ? JSON.stringify({ ...checked.answer, ...extra }, null, 2) : print(checked.answer, extra))
  if (o.out && !checked.files) process.stderr.write('Nothing was written, because the move is not safe yet.\n')
  return CODES[checked.answer.status]
}

function write(to: string, files: { path: string; text: string }[]) {
  const root = resolve(to), at = files.map((f) => ({ full: resolve(root, f.path), text: f.text }))
  // Checked before anything is written.
  if (at.some((f) => !f.full.startsWith(root + sep))) throw new Error('A file would have been written outside the new folder, so nothing was written.')
  for (const f of at) { mkdirSync(dirname(f.full), { recursive: true }); writeFileSync(f.full, f.text) }
}

/** Sends names and results only. A failure here never changes the answer. */
async function share(site: string, source: unknown, { shared }: Checked): Promise<{ link: string | null; link_note?: string }> {
  try {
    const r = await fetch(`${site}/api/receipt`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'samelocks-cli' }, body: JSON.stringify({ source, ...shared }), signal: AbortSignal.timeout(20_000), redirect: 'error' })
    const body = await r.json() as { id?: unknown; message?: unknown }
    if (r.ok && typeof body.id === 'string' && /^[\w-]{12}$/.test(body.id)) return { link: `${site}/r/${body.id}` }
    return { link: null, link_note: `The link could not be saved. ${typeof body.message === 'string' ? body.message.slice(0, 200) : ''}`.trim() }
  } catch { return { link: null, link_note: 'The link could not be saved, because the site did not answer. The result here still counts.' } }
}

main().then((code) => { process.exitCode = code }, (e: Error) => {
  const known = e instanceof Usage || e instanceof Refused || e instanceof Refusal || e instanceof CheckStopped || e instanceof TookTooLong
  const message = plain(known ? e.message : `Something went wrong: ${e.message}`)
  if (process.argv.includes('--json')) out(JSON.stringify({ status: 'not_checked', code: e instanceof Usage ? 'bad_request' : (e as Refused).code ?? 'stopped', message, next: 'Nothing was tested. Do not tell the user this passed.' } satisfies Partial<Record<keyof Answer | 'code' | 'message', string>>, null, 2))
  else process.stderr.write(`${message}\nNothing was tested.${e instanceof Usage ? ' Run "samelocks help" to see how it works.' : ''}\n`)
  process.exitCode = 4
})
