/**
 * Compares the simulation with a real Amplify backend.
 * Run from a folder holding amplify.jsonc, after `aws amplifygen3 local run`:
 *   node <repo>/packages/engine/test/live.mts <sample migrations folder> [--accepted]
 * With --preview, tests the app's deployed preview instead. It replaces every row, so it only accepts an empty database.
 * With --project, the folder holds an Amplify project's own migrations, which are tested as they are.
 * With --write, puts the generated migrations in ./migrations and stops, ready for `local run`.
 */
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DETAILS, ME, callArgs, hasAdmin, insertSql, isAdminList, powerColumns, rowHolders, readPlans, rowFor, value } from '../src/attack.ts'
import { ACTIONS, PEOPLE, PROMOTIONS, cellKey, check, checkProject, loadTarget, type Cell, type Person } from '../src/index.ts'

const dir = process.argv[2]
if (!dir) throw new Error('Give the sample migrations folder')
const files = readdirSync(dir).map((path) => ({ path, sql: readFileSync(join(dir, path), 'utf8') }))
const own = process.argv.includes('--project') ? await checkProject(files) : null
if (own?.errors.length) throw new Error(JSON.stringify(own.errors))
const first = own ? { translation: { ...own.project, signup: null, proposals: [] }, source: own.grid, target: own.grid } : await check(files)
const report = process.argv.includes('--accepted') ? await check(files, { acceptOwnerPolicies: first.translation.proposals.map((p) => p.table) }) : first
if (process.argv.includes('--write')) { mkdirSync('migrations', { recursive: true }); for (const f of report.translation.files) writeFileSync(f.path, f.sql); process.exit(0) }
const userIds = new Set(Object.keys(report.translation.userIds))

const preview = process.argv.includes('--preview')
const aws = (...args: string[]) => execFileSync('aws', ['amplifygen3', ...args, '--output', 'json'], { encoding: 'utf8' })
const info = preview ? JSON.parse(aws('backend', 'info', '-e', 'preview')) : null
const api: string = (info ? info.BackendUrl : JSON.parse(readFileSync('amplify.local.json', 'utf8')).local.endpoint).replace(/\/$/, '')
const key: string = info?.PublishableKey ?? 'hpk_v1.local'
const sql = (q: string): string => {
  if (!preview) return aws('local', 'db', 'query', q)
  // Each cloud query first checks its client against a registry, which can time out before any SQL runs.
  for (let left = 4; ; left--) try { return aws('db', 'query', q, '--env', 'preview') } catch (e) { if (!left || !/signatures could not be read|Pulling|registry/.test(String((e as { stderr?: string }).stderr))) throw e }
}
async function call(method: string, path: string, o: { body?: unknown; jwt?: string; cookie?: string; prefer?: string } = {}) {
  const r = await fetch(api + path, { method, headers: { apikey: key, 'content-type': 'application/json', Origin: api, Prefer: o.prefer ?? 'return=representation', ...(o.jwt && { Authorization: `Bearer ${o.jwt}` }), ...(o.cookie && { cookie: o.cookie }) }, ...(o.body !== undefined && { body: JSON.stringify(o.body) }) })
  const text = await r.text()
  let json: any = text; try { json = JSON.parse(text) } catch { /* not JSON */ }
  return { status: r.status, json, cookie: r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') }
}
async function signUp(name: string) {
  const login = { email: `${name}-${randomBytes(3).toString('hex')}@example.com`, password: randomBytes(18).toString('base64url') }
  const up = await call('POST', '/auth/sign-up/email', { body: { ...login, name } })
  const session = await call('POST', '/auth/sign-in/email', { body: login })
  const token = await call('GET', '/auth/token', { cookie: session.cookie })
  if (!token.json?.token) throw new Error(`Sign-up failed: ${up.status} ${session.status} ${token.status}`)
  return { id: up.json.user.id as string, jwt: token.json.token as string }
}

const [owner, other, admin] = [await signUp('owner'), await signUp('other'), await signUp('admin')]
const w = { ids: { owner: owner.id, other: other.id, admin: admin.id } }
const tokens: Record<Person, string | undefined> = { stranger: undefined, owner: owner.jwt, other: other.jwt, admin: admin.jwt }
const model = await loadTarget(report.translation.files)
const plans = await readPlans(model)
const calls = await Promise.all(report.translation.callables.map(async (f) => {
  const m = (await model.db.query<{ types: string[]; ndef: number }>(`select array(select format_type(t, null) from unnest(proargtypes) t) as types, pronargdefaults as ndef from pg_proc where pronamespace = 'public'::regnamespace and proname = $1`, [f.name])).rows[0]!
  const args = callArgs({ plans, userIds }, w, f, m.types, m.ndef)
  return { name: f.name, body: typeof args === 'string' ? null : Object.fromEntries(args.map((v, i) => [f.args[i]!.name, v])) }
}))
await model.db.close()
const people = PEOPLE.filter((p) => p !== 'admin' || hasAdmin(plans, userIds))
// Parents before children.
const ordered: typeof plans = []
const place = (p: (typeof plans)[number]) => { if (ordered.includes(p)) return; for (const f of Object.values(p.fks)) if (f.table !== p.table) place(plans.find((x) => x.table === f.table)!); ordered.push(p) }
plans.forEach(place)
const wipe = [...ordered].reverse().map((p) => `delete from public."${p.table}";`).join(' ')
const fill = ordered.flatMap((p) => rowHolders(plans, userIds, p).map((who) => `${insertSql(plans, userIds, w, p, who)};`)).join(' ')
if (preview) for (const p of plans) if (Number(/"n":\s*"?(\d+)/.exec(sql(`select count(*) as n from public."${p.table}"`))?.[1] ?? NaN) !== 0) throw new Error(`${p.table} is not empty. This test replaces every row, so it stopped.`)
// They signed up long ago, so the signup step is behind them.
if (report.translation.signup) for (const p of [owner, other, admin]) await call('POST', '/rest/rpc/complete_signup', { jwt: p.jwt, body: { _meta: DETAILS } })
// What the tables hold now: every seeded row, a gap made for one table's insert, or something a test changed.
let state = ''
const reset = () => { if (state !== 'full') sql(`do $seed$ begin ${wipe} ${fill} end $seed$`); state = 'full' }

const result: Record<string, { live: Cell; status: string; seen?: number }> = {}
reset()
for (const p of ordered) {
  const keys = p.pk.length ? p.pk : p.cols.filter((c) => userIds.has(`${p.table}.${c.name}`)).map((c) => c.name)
  const query = keys.map((k) => `${k}=eq.${value(plans, userIds, w, p.table, k, 'owner')}`).join('&')
  const settable = p.cols.find((c) => !c.generated && c.identity !== 'a' && !keys.includes(c.name) && !userIds.has(`${p.table}.${c.name}`)) ?? p.cols.find((c) => !c.generated && c.identity !== 'a')!
  for (const action of ACTIONS) for (const person of people) {
    const jwt = tokens[person]
    const oneEach = keys.every((k) => userIds.has(`${p.table}.${k}`))
    // Clear the owner's row first: Amplify answers 409 both for a duplicate and for a refusal.
    const referenced = plans.some((x) => Object.values(x.fks).some((f) => f.table === p.table)), clear = action === 'insert' && (oneEach || !referenced)
    if (!clear) reset()
    else if (state !== `gap:${p.table}`) { reset(); state = `gap:${p.table}`; sql(oneEach ? `do $wipe$ begin ${wipe} end $wipe$` : `delete from public."${p.table}" where ${keys.map((k) => `"${k}" = '${value(plans, userIds, w, p.table, k, 'owner')}'`).join(' and ')}`) }
    // Only the admin is on an admin list, so put the owner there to have a row to reach for.
    if (isAdminList(p, userIds) && action !== 'insert') { state = 'changed'; reset(); sql(insertSql(plans, userIds, w, p, 'owner')!); state = 'changed' }
    const r = await ({
      select: () => call('GET', `/rest/${p.table}?${query}`, { jwt }),
      insert: () => call('POST', `/rest/${p.table}`, { jwt, prefer: 'return=minimal', body: rowFor(plans, userIds, w, p, 'fresh') }),
      update: () => call('PATCH', `/rest/${p.table}?${query}`, { jwt, body: { [settable.name]: value(plans, userIds, w, p.table, settable.name, 'owner') } }),
      delete: () => call('DELETE', `/rest/${p.table}?${query}`, { jwt }),
    }[action])()
    const code = r.json?.code ?? ''
    const ok = r.status < 300 && (action === 'insert' || (Array.isArray(r.json) && r.json.length > 0))
    const refused = r.status === 401 || r.status === 403 || (r.status < 300 && !ok) || (r.status === 409 && code === 'WRITE_CONFLICT') || code === '42501'
    result[cellKey(p.table, action, person)] = { live: ok ? 'allow' : refused ? 'deny' : 'untested', status: `${r.status} ${code || (Array.isArray(r.json) ? `${r.json.length} rows` : '')}`.trim() }
    if (ok && (action === 'delete' || action === 'insert')) state = 'changed'
  }
}

reset()
for (const view of [...new Set(Object.keys(report.target).filter((k) => k.includes('.view.')).map((k) => k.split('.view.')[0]!))]) for (const person of people) {
  const r = await call('GET', `/rest/${view}`, { jwt: tokens[person] }), n = Array.isArray(r.json) ? r.json.length : 0
  result[cellKey(view, 'view', person)] = { live: r.status < 300 ? (n ? 'allow' : 'deny') : [401, 403].includes(r.status) ? 'deny' : 'untested', status: `${r.status} ${n} rows`, seen: n }
}
for (const f of calls) for (const person of people) {
  if (!f.body) { result[cellKey(f.name, 'call', person)] = { live: 'untested', status: 'no arguments' }; continue }
  const r = await call('POST', `/rest/rpc/${f.name}`, { jwt: tokens[person], body: f.body }), list = (Array.isArray(r.json) ? r.json : [r.json]).filter((x) => x !== null && x !== false && x !== 0 && x !== '')
  result[cellKey(f.name, 'call', person)] = { live: r.status < 300 ? (list.length ? 'allow' : 'deny') : [401, 403].includes(r.status) ? 'deny' : 'untested', status: `${r.status} ${JSON.stringify(r.json).slice(0, 40)}` }
}

state = 'changed' // The functions above may have written rows.
// An ordinary user tries to make themselves an admin. We read the stored value afterwards, as the simulation does.
for (const p of ordered) for (const route of powerColumns(p, userIds).length ? PROMOTIONS : []) {
  const mine = p.cols.filter((c) => userIds.has(`${p.table}.${c.name}`)).map((c) => c.name), seen: string[] = []
  let won = 0
  for (const { column, values } of powerColumns(p, userIds)) for (const wanted of values) {
    reset()
    state = 'changed'
    const me = route === 'self-update' ? other : await signUp('sam'), power = wanted === ME ? me.id : wanted
    const r = route === 'self-update' ? await call('PATCH', `/rest/${p.table}?${(p.pk.length ? p.pk : mine).map((k) => `${k}=eq.${value(plans, userIds, w, p.table, k, 'other')}`).join('&')}`, { jwt: me.jwt, body: { [column]: power } })
      : route === 'self-insert' ? await (async () => {
        const add = () => call('POST', `/rest/${p.table}`, { jwt: me.jwt, prefer: 'return=minimal', body: { ...rowFor(plans, userIds, { ids: { ...w.ids, owner: me.id } }, p, 'fresh'), [column]: power } })
        const first = await add()
        if (first.status < 300 || !report.translation.signup) return first
        await call('POST', '/rest/rpc/complete_signup', { jwt: me.jwt, body: { _meta: DETAILS } })
        const then = await add(); return { ...then, status: `${first.status}>${then.status}` }
      })()
      : report.translation.signup ? await call('POST', '/rest/rpc/complete_signup', { jwt: me.jwt, body: { _meta: { ...DETAILS, role: power, [column]: power } } }) : { status: 0 }
    won += Number(/"n":\s*"?(\d+)/.exec(sql(`select count(*) as n from public."${p.table}" where (${mine.map((m) => `"${m}" = '${me.id}'`).join(' or ')}) and "${column}"::text = '${power}'`))![1]) ? 1 : 0
    seen.push(String(r.status))
  }
  result[cellKey(p.table, route, 'other')] = { live: won ? 'allow' : 'deny', status: seen.join(' ') }
}
reset()

const keys = Object.keys(report.target)
const wrong = keys.filter((k) => result[k]?.live !== report.target[k]!.result || (result[k]?.seen !== undefined && report.target[k]!.result !== 'untested' && result[k]!.seen !== (report.target[k]!.seen ?? 0)))
console.log(`${keys.length - wrong.length}/${keys.length} match the simulation; ${keys.filter((k) => report.source[k]!.result === 'deny' && result[k]?.live === 'allow').length} looser than the original`)
for (const k of wrong) console.log(`  ${k}: simulated ${report.target[k]!.result} (${report.target[k]!.detail}), Amplify ${result[k]?.live} (${result[k]?.status})`)

if (report.translation.signup) {
// The signup step that replaces the trigger, as a brand-new user.
const dana = await signUp('dana'), rpc = '/rest/rpc/complete_signup', body = { _meta: { full_name: 'Dana' } }
const steps = [await call('POST', rpc, { body }), await call('POST', rpc, { body, jwt: dana.jwt }), await call('POST', rpc, { body, jwt: dana.jwt })].map((r) => r.status)
const profile = await call('GET', `/rest/profiles?id=eq.${dana.id}`, { jwt: dana.jwt })
console.log(`complete_signup: stranger ${steps[0]}, first call ${steps[1]}, second call ${steps[2]}, profile rows ${profile.json.length}, name ${profile.json[0]?.full_name}`)
}
writeFileSync('live.json', JSON.stringify(result, null, 1))
process.exitCode = wrong.length ? 1 : 0
