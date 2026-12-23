/**
 * Runs the same attempts against a real Postgres server and compares every answer.
 *   node test/live-postgres.mts <container> <file.sql> [connectsAs]
 * The container needs only `psql`, and no network. Each file gets a database of its own.
 * Requests log in as the app's own role. Nothing is simulated except the made-up rows.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { insertSql, isAdminList, newcomer, powerColumns, readPlans, rowFor, rowHolders, value, ME } from '../src/attack.ts'
import { ACTIONS, checkPostgres, type Person } from '../src/index.ts'
import { openPostgres } from '../src/postgres.ts'
import { cleanSql, parseFile } from '../src/sql.ts'

const [box, file, connectsAs] = process.argv.slice(2) as [string, string, string?], sql = readFileSync(file, 'utf8'), files = [{ path: 'a.sql', sql }]
const report = await checkPostgres(files, { connectsAs })
if (report.problem) { console.log(JSON.stringify({ file: file.split('/').pop(), skipped: report.problem.kind })); process.exit(0) }
const { w } = await openPostgres(files, { connectsAs }), app = w.app!, ids = new Set(Object.keys(report.project.userIds)), plans = await readPlans(w)
const q = (s: string) => `"${s.replaceAll('"', '""')}"`, lit = (s: string | null) => (s === null ? 'null' : `'${s.replaceAll("'", "''")}'`)
const db = `t${process.pid}`, OWNER = `own_${process.pid}`
const psql = (user: string, base: string, input: string) => execFileSync('docker', ['exec', '-i', box, 'psql', '-X', '-q', '-At', '-U', user, '-d', base], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1e8 })

// Roles belong to the whole server, so files run one at a time. `mine` are the roles this file needs.
const roles = [...new Set([app.roles.stranger, app.roles.user, ...report.facts.otherRoles, ...(await w.db.query<{ n: string }>(`select rolname as n from pg_roles where rolname !~ '^pg_' and rolname <> 'postgres'`)).rows.map((r) => r.n)])].filter((r) => r !== 'samelocks_owner')
let loaded = true
const mine = report.facts.role === 'owner' ? OWNER : app.roles.user, stranger = report.facts.role === 'owner' ? OWNER : app.roles.stranger
try {
  psql('postgres', 'postgres', `create role ${OWNER} login createrole; create database ${db} owner ${OWNER};\n${roles.map((r) => `drop role if exists ${q(r)};`).join('\n')}`)
  // Extensions and roles are the host's job. Everything else is run by an ordinary role that owns it, like a real migration.
  const made = new Set((await parseFile(files[0]!)).filter((s) => s.kind === 'CreateRoleStmt').map((s) => s.node.role))
  const hosted = (f: string, type: string, body: string) => new RegExp(`auth\\.${f}\\s*\\(`).test(sql) && !new RegExp(`function\\s+auth\\.${f}\\b`, 'i').test(sql) ? `create schema if not exists auth authorization ${OWNER}; grant usage on schema auth to public; create function auth.${f}() returns ${type} language sql stable as $$ select ${body} $$;` : ''
  const claims = `nullif(current_setting('request.jwt.claims', true), '')::jsonb`
  psql('postgres', db, `alter schema public owner to ${OWNER}; ${roles.filter((r) => !made.has(r)).map((r) => `create role ${q(r)};`).join(' ')}
    ${[...sql.matchAll(/create\s+extension\s+(?:if\s+not\s+exists\s+)?"?([\w-]+)/gi)].map((m) => `create extension if not exists "${m[1]}";`).join('\n')}
    ${hosted('user_id', 'text', `${claims} ->> 'sub'`)}${hosted('uid', 'uuid', `(${claims} ->> 'sub')::uuid`)}${hosted('session', 'jsonb', claims)}${hosted('jwt', 'jsonb', claims)}
    ${roles.map((r) => `grant ${q(r)} to ${OWNER} with admin option;`).join(' ')}`)
  // Compare nothing unless it all loaded: the image may lack an extension.
  try { psql(OWNER, db, `\\set ON_ERROR_STOP on\n${cleanSql(sql)}`) } catch (e) { console.log(JSON.stringify({ file: file.split('/').pop(), skipped: `did not load on the server: ${String((e as { stderr?: string }).stderr).split('\n').find((l) => l.includes('ERROR'))}` })); process.exitCode = 2; loaded = false }
  if (loaded) {
  const open = report.facts.roleFrom === 'assumed' || report.facts.grantsAssumed ? [mine, stranger] : []
  // Made-up rows go in without checks and triggers, exactly as in the simulation.
  const seeds = plans.flatMap((p) => rowHolders(plans, ids, p).map((who) => insertSql(plans, ids, w, p, who)).filter(Boolean))
  psql('postgres', db, `${open.map((r) => `grant usage on schema public to ${q(r)}; grant select, insert, update, delete on all tables in schema public to ${q(r)}; grant usage on all sequences in schema public to ${q(r)};`).join(' ')}
    do $$ declare c record; begin for c in select conrelid::regclass t, conname from pg_constraint where contype = 'c' and connamespace = 'public'::regnamespace and conrelid <> 0 and coninhcount = 0 loop execute format('alter table %s drop constraint %I', c.t, c.conname); end loop; end $$;
    set session_replication_role = replica; ${seeds.join(';\n')};
    create schema helper; grant usage on schema helper to public;
    create function helper.quiet(s text) returns void language plpgsql security definer as $$ begin perform set_config('session_replication_role', 'replica', true); execute s; perform set_config('session_replication_role', 'origin', true); end $$;
    create function helper.count(s text) returns int language plpgsql security definer as $$ declare n int; begin execute 'select count(*) from (' || s || ') x' into n; return n; end $$;
    ${[...new Set([mine, stranger])].map((r) => `alter role ${q(r)} login;`).join(' ')}`)

  /** One attempt: what runs first with full rights, what the person runs, and how to read the answer. */
  interface Try { key: string; before?: string; run: string; after?: string }
  const tries = (person: Person): Try[] => {
    const out: Try[] = []
    for (const p of plans) {
      let keys = p.pk.length ? p.pk : p.cols.filter((c) => ids.has(`${p.table}.${c.name}`)).map((c) => c.name)
      if (!keys.length) keys = p.cols.filter((c) => app.groups.has(`${p.table}.${c.name}`)).map((c) => c.name)
      if (!keys.length) continue
      const table = `public.${q(p.table)}`, where = keys.map((k) => `${q(k)} = ${lit(value(plans, ids, w, p.table, k, 'owner') ?? null)}`).join(' and ')
      const set = p.cols.find((c) => !c.generated && c.identity !== 'a' && !keys.includes(c.name) && !ids.has(`${p.table}.${c.name}`)) ?? p.cols.find((c) => !c.generated && c.identity !== 'a')!
      for (const a of ACTIONS) {
        const fresh = insertSql(plans, ids, w, p, 'fresh')
        if (a === 'insert' && !fresh) continue
        out.push({ key: `${p.table}.${a}.${person}`, before: a === 'insert' ? `delete from ${table} where ${where}` : isAdminList(p, ids) ? insertSql(plans, ids, w, p, 'owner')! : undefined,
          run: { select: `select 1 from ${table} where ${where}`, insert: fresh!, update: `update ${table} set ${q(set.name)} = ${q(set.name)} where ${where}`, delete: `delete from ${table} where ${where}` }[a] })
      }
    }
    for (const k of Object.keys(report.grid)) if (k.endsWith(`.view.${person}`)) out.push({ key: k, run: `select 1 from public.${q(k.slice(0, -`.view.${person}`.length))}` })
    return out
  }
  const raise = (route: 'self-update' | 'self-insert'): Try[] => plans.flatMap((p) => powerColumns(p, ids).flatMap(({ column, values }) => values.map((v): Try => {
    const table = `public.${q(p.table)}`, me = route === 'self-update' ? w.ids.other : newcomer(w), power = v === ME ? me : v, own = p.cols.filter((c) => ids.has(`${p.table}.${c.name}`)).map((c) => c.name)
    const after = `select 1 from ${table} where (${own.map((c) => `${q(c)}::text = ${lit(me)}`).join(' or ')}) and ${q(column)}::text = ${lit(power)}`
    if (route === 'self-update') return { key: `${p.table}.self-update.other`, run: `update ${table} set ${q(column)} = ${lit(power)} where ${(p.pk.length ? p.pk : own).map((k) => `${q(k)} = ${lit(value(plans, ids, w, p.table, k, 'other') ?? null)}`).join(' and ')}`, after }
    const row = { ...rowFor(plans, ids, { ids: { ...w.ids, owner: me }, app: { groups: new Map([...app.groups].map(([k, g]) => [k, { ...g, owner: g.other }])) } }, p, 'fresh'), [column]: power }
    return { key: `${p.table}.self-insert.other`, run: `insert into ${table} (${Object.keys(row).map(q).join(', ')}) values (${Object.values(row).map(lit).join(', ')})`, after }
  })))
  const result = new Map<string, { cell: 'allow' | 'deny' | 'untested'; seen: number; raw: string }>()
  const ask = (login: string, session: Record<string, string>, list: Try[], none = false) => {
    const script = list.map((t) => `begin;${t.before ? `select helper.quiet(${lit(t.before)}) \\g /dev/null\n` : ''}
${t.run} \\g /dev/null
\\echo @@ :ROW_COUNT :SQLSTATE
${t.after ? `select helper.count(${lit(t.after)});\n` : ''}rollback;`).join('\n')
    const said = psql(login, db, `\\set VERBOSITY sqlstate\n${Object.entries(session).map(([k, v]) => `select set_config(${lit(k)}, ${lit(v)}, false) \\g /dev/null`).join('\n')}\n${script}\n`).split('@@ ').slice(1)
    list.forEach((t, i) => {
      const [line = '', count] = said[i]!.split('\n'), [rows, state] = line.split(' '), n = Number(t.after ? (state === '00000' ? count : 0) : rows)
      // 23xxx: the rules let the row through and a key then stopped it. For a stranger, a missing or empty setting ends the request.
      const cell = state === '00000' ? (n ? 'allow' : 'deny') : /^23(503|505|502|514)$/.test(state!) ? (t.after && state !== '23503' ? 'deny' : 'allow') : state === '42501' || (none && /^(42704|22P02|P0001)$/.test(state!)) ? 'deny' : 'untested'
      const old = result.get(t.key)
      if (!old || (cell === 'allow' && old.cell !== 'allow')) result.set(t.key, { cell, seen: n, raw: line })
    })
  }
  ask(stranger, {}, tries('stranger'), true); ask(stranger, app.session('stranger'), tries('stranger'), true)
  for (const who of ['owner', 'other', ...(Object.keys(report.grid).some((k) => k.endsWith('.admin')) ? ['admin' as const] : [])] as const) ask(mine, app.session(who), tries(who))
  ask(mine, app.session('other'), raise('self-update')); ask(mine, app.session('newcomer'), raise('self-insert'))

  const keys = Object.keys(report.grid).filter((k) => result.has(k)), told = keys.filter((k) => report.grid[k]!.result !== 'untested')
  const wrong = told.filter((k) => report.grid[k]!.result !== result.get(k)!.cell || (/\.view\./.test(k) && (report.grid[k]!.seen ?? 0) !== result.get(k)!.seen))
  console.log(JSON.stringify({ file: file.split('/').pop(), role: `${report.facts.role} (${report.facts.roleFrom})`, match: told.length - wrong.length, of: told.length, untested: keys.length - told.length, notCompared: Object.keys(report.grid).length - keys.length, wrong: wrong.slice(0, 12).map((k) => `${k}: simulated ${report.grid[k]!.result} (${report.grid[k]!.detail}), Postgres ${result.get(k)!.cell} (${result.get(k)!.raw})`) }))
  process.exitCode = wrong.length ? 1 : 0
  }
} finally {
  await w.db.close()
  psql('postgres', 'postgres', `drop database if exists ${db} with (force);\n${[...roles, OWNER].map((r) => `drop role if exists ${q(r)};`).join('\n')}`)
}
