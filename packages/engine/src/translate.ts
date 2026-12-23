import { buildCatalog, type Catalog, type Fn } from './catalog.ts'
import { fnName, lineAt, names, parseFile, relName, typeName, type Node, type Statement } from './sql.ts'
import { Tracer } from './trace.ts'
import type { Finding, OwnerPolicyProposal, SqlFile, Status, Translation } from './types.ts'

interface Edit { file: string; start: number; end: number; text: string }

/** Extensions a deployed Amplify backend allows (docs: "Allowed extensions"). */
export const ALLOWED_EXTENSIONS = new Set(['vector', 'postgis', 'postgis_raster', 'earthdistance', 'pg_trgm', 'fuzzystrmatch', 'unaccent', 'dict_int', 'citext', 'cube', 'hstore', 'ltree', 'isn', 'seg', 'intarray', 'hll', 'lo', 'btree_gin', 'btree_gist', 'hypopg', 'uuid-ossp', 'pgcrypto', 'tablefunc', 'tcn', 'tsm_system_rows', 'tsm_system_time'])
const MISSING_SCHEMAS: Record<string, string> = {
  storage: 'Amplify has no storage schema. Move files to Amazon S3 and keep one row per file in a table with the same access rule.',
  realtime: 'Amplify has no realtime. Poll the table instead.',
  cron: 'Amplify has no pg_cron. Run the job from Amazon EventBridge Scheduler and AWS Lambda.',
  net: 'Amplify has no pg_net. Make the request from server code.',
  vault: 'Amplify has no vault. Use Amplify secrets, read from server code.',
}
const USER_ID_NAMES = /^(user_id|owner_id|owner|author_id|created_by|profile_id|member_id)$/
const ident = (s: string) => (/^[a-z_][a-z0-9_]*$/.test(s) ? s : `"${s.replaceAll('"', '""')}"`)
const qualified = (t: string) => (t.includes('.') ? t.split('.').map(ident).join('.') : `public.${ident(t)}`)

function schemasUsed(node: Node, out = new Set<string>()): Set<string> {
  if (Array.isArray(node)) node.forEach((n) => schemasUsed(n, out))
  else if (node && typeof node === 'object') {
    if (typeof node.schemaname === 'string') out.add(node.schemaname)
    if (node.funcname?.length > 1) out.add(names(node.funcname)[0]!)
    Object.values(node).forEach((v) => schemasUsed(v, out))
  }
  return out
}

/** Why a statement cannot run on Amplify at all, or null when it can. */
export function unsupported(s: Statement): string | null {
  if (s.kind === 'AlterPublicationStmt' || s.kind === 'CreatePublicationStmt') return MISSING_SCHEMAS.realtime!
  if (s.kind === 'CreateExtensionStmt') {
    const { extname } = s.node
    if (ALLOWED_EXTENSIONS.has(extname)) return null
    return extname === 'pg_cron' ? MISSING_SCHEMAS.cron! : extname === 'pg_net' ? MISSING_SCHEMAS.net! : `Amplify does not allow the ${extname} extension.`
  }
  if (s.kind === 'CreateFunctionStmt' || s.kind === 'DoStmt') return null
  const schemas = schemasUsed(s.node)
  if (s.kind === 'DropStmt') for (const o of s.node.objects ?? []) { const p = names(o.List?.items); if (p.length > 1) schemas.add(p[0]!) }
  for (const [schema, why] of Object.entries(MISSING_SCHEMAS)) if (schemas.has(schema)) return why
  return null
}

/** Applies `fn` to code only, leaving strings and comments as they are. */
const outsideStrings = (body: string, fn: (code: string) => string) =>
  body.split(/('(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\/)/).map((part, i) => (i % 2 ? part : fn(part))).join('')

/**
 * Amplify refuses triggers on its users table. Rather than hand the browser a new
 * insert permission, keep the original body as a function that each user can run
 * once, for themselves only.
 */
function signupFunction(f: Fn): string | null {
  if (f.language !== 'plpgsql') return null
  const body = outsideStrings(f.body, (c) => c
    .replace(/\bnew\s*\.\s*id\b/gi, 'auth.uid()')
    .replace(/\bnew\s*\.\s*email\b/gi, 'auth.email()')
    .replace(/\bnew\s*\.\s*raw_user_meta_data\b/gi, '_meta')
    .replace(/\breturn\s+new\b/gi, 'return'))
  if (/\b(new|old|tg_\w+)\b/i.test(body.replace(/'(?:[^']|'')*'/g, '')) || /::\s*uuid\b/i.test(body)) return null
  const inner = body.replace(/^\s*begin\b/i, `begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into private.signups (user_id) values (auth.uid()) on conflict do nothing;
  if not found then return; end if;`)
  if (inner === body) return null
  return `create schema if not exists private;
create table if not exists private.signups (user_id text primary key references auth."user"(id) on delete cascade);
create function public.complete_signup(_meta jsonb default '{}') returns void
language plpgsql security definer set search_path = public as $samelocks$${inner}$samelocks$;
grant execute on function public.complete_signup(jsonb) to authenticated;`
}

export async function translate(files: SqlFile[], opts: { acceptOwnerPolicies?: string[] } = {}): Promise<Translation> {
  files = [...files].sort((a, b) => (a.path < b.path ? -1 : 1))
  const stmts = (await Promise.all(files.map(parseFile))).flat()
  const kept = stmts.filter((s) => !unsupported(s))
  const cat = await buildCatalog(kept)
  const byPath = new Map(files.map((f) => [f.path, f.sql]))
  const edits: Edit[] = [], findings: Finding[] = [], appendix: string[] = []
  const userIds: Translation['userIds'] = {}
  const note = (s: { file: string; line: number }, status: Status, what: string, why: string) => findings.push({ status, what, why, file: s.file, line: s.line })
  const remove = (s: Statement, why: string) => edits.push({ file: s.file, start: s.start, end: s.end, text: `-- [samelocks] removed: ${why}\nselect 1` })

  // 1. Which values are user IDs?
  const tracer = await new Tracer(cat).run()
  const traced = new Set<string>()
  for (const t of cat.tables.values()) for (const c of t.columns.values()) if (tracer.isUserColumn(t.name, c.name)) traced.add(`${t.name}.${c.name}`)
  for (const t of cat.tables.values()) for (const c of t.columns.values()) {
    const key = `${t.name}.${c.name}`
    const linked = cat.fks.some((f) => f.table === t.name && f.column === c.name)
    if (!traced.has(key) && !linked && c.type === 'uuid' && USER_ID_NAMES.test(c.name)) { tracer.markColumn(t.name, c.name); userIds[key] = 'by name' }
  }
  for (const t of cat.tables.values()) for (const c of t.columns.values()) {
    const key = `${t.name}.${c.name}`
    if (!tracer.isUserColumn(t.name, c.name)) continue
    userIds[key] ??= 'traced'
    if (c.type === 'uuid') edits.push({ file: c.file, start: c.typeAt, end: c.typeAt + 4, text: 'text' })
  }

  // 2. What cannot come across, or changes shape?
  const authTriggers = cat.triggers.filter((t) => t.table === 'auth.users')
  const signupFns = new Set(authTriggers.map((t) => t.fn).filter((f) => !cat.triggers.some((t) => t.fn === f && t.table !== 'auth.users')))
  let signupDone = false
  for (const s of stmts) {
    const why = unsupported(s)
    if (why) { remove(s, why.split('.')[0]!); note(s, 'needs-you', describe(s), why); continue }
    const trigger = authTriggers.find((t) => t.stmt === s)
    if (trigger) {
      remove(s, "Amplify does not allow triggers on auth.\"user\"")
      const f = cat.functions.get(trigger.fn), replacement = f && !signupDone ? signupFunction(f) : null
      if (replacement) { appendix.push(replacement); signupDone = true; note(s, 'changed', `signup trigger ${trigger.name}`, 'Now runs as complete_signup(). Call it once after sign-up.') }
      else note(s, 'needs-you', `signup trigger ${trigger.name}`, 'Amplify does not allow triggers on its users table, and this one is too unusual to convert. Run its work after first sign-in.')
      continue
    }
    if (s.kind === 'DropStmt' && s.node.removeType === 'OBJECT_TRIGGER' && s.node.objects.some((o: Node) => names(o.List.items)[0] === 'auth')) { remove(s, 'there is no trigger on auth."user" to drop'); note(s, 'carried', describe(s), 'Nothing to drop on Amplify.'); continue }
    if (s.kind === 'CreateFunctionStmt' && signupFns.has(fnName(s.node.funcname))) { remove(s, 'replaced by complete_signup()'); note(s, 'changed', describe(s), 'Folded into complete_signup().'); continue }
    if (s.kind === 'DoStmt') { note(s, 'could-not-read', 'DO block', 'This code runs once and is not analysed. Check it by hand.'); continue }
    if (s.kind === 'CreateFunctionStmt') {
      const f = cat.functions.get(fnName(s.node.funcname))!
      const changedArgs = f.args.map((a, i) => ({ a, i })).filter(({ a, i }) => a.type === 'uuid' && tracer.isUserId(`a:${f.name}.${i}`))
      for (const { a } of changedArgs) edits.push({ file: s.file, start: a.typeAt, end: a.typeAt + 4, text: 'text' })
      const ret = f.returns === 'uuid' && tracer.isUserId(`r:${f.name}`)
      if (ret) { const at = byPath.get(s.file)!.slice(f.returnsAt).search(/\buuid\b/i); if (at >= 0) edits.push({ file: s.file, start: f.returnsAt + at, end: f.returnsAt + at + 4, text: 'text' }) }
      if (tracer.opaque.has(f.name)) note(s, 'could-not-read', `function ${f.name}`, 'Written in PL/pgSQL and mentions uuid. Check whether it handles user IDs.')
      else if (/\bauth\.users\b/i.test(f.body)) note(s, 'needs-you', `function ${f.name}`, 'Reads auth.users. On Amplify that is auth."user", with only id, name, email, emailVerified and createdAt readable.')
      else note(s, changedArgs.length || ret ? 'changed' : 'carried', `function ${f.name}`, changedArgs.length || ret ? 'User IDs are text on Amplify.' : 'Works unchanged.')
      continue
    }
    const before = edits.length
    if (s.kind === 'CreateStmt' || s.kind === 'AlterTableStmt') {
      for (const fk of cat.fks) if (fk.toTable === 'auth.users' && fk.file === s.file && fk.pktableAt >= s.start && fk.pktableAt < s.end) {
        const m = /^("?auth"?\s*\.\s*"?users"?)/i.exec(byPath.get(s.file)!.slice(fk.pktableAt))
        if (m) edits.push({ file: s.file, start: fk.pktableAt, end: fk.pktableAt + m[0].length, text: 'auth."user"' })
      }
    }
    const touched = edits.length > before || edits.some((e) => e.file === s.file && e.start >= s.start && e.end <= s.end)
    const readsUsers = s.kind !== 'CreateStmt' && s.kind !== 'AlterTableStmt' && schemasUsed(s.node).has('auth') && /\bauth\s*\.\s*"?users"?/i.test(s.text)
    if (readsUsers) note(s, 'needs-you', describe(s), 'Reads auth.users directly, which signed-in users cannot do on Amplify.')
    else note(s, touched ? 'changed' : 'carried', describe(s), touched ? 'User IDs are text on Amplify.' : 'Works unchanged.')
  }

  // 3. Casts and calls inside kept statements.
  const removed = (file: string, at: number) => edits.some((e) => e.file === file && e.text.startsWith('-- [samelocks]') && at >= e.start && at < e.end)
  for (const c of tracer.casts) if (tracer.isUserId(c.value) && !removed(c.file, c.typeAt)) edits.push({ file: c.file, start: c.typeAt, end: c.typeAt + 4, text: 'text' })
  for (const u of tracer.uidCalls) if (u.inPolicy && !u.wrapped && !removed(u.file, u.at)) {
    const m = /^"?auth"?\s*\.\s*"?uid"?\s*\(\s*\)/i.exec(byPath.get(u.file)!.slice(u.at))
    if (m) edits.push({ file: u.file, start: u.at, end: u.at + m[0].length, text: '(select auth.uid())' })
  }

  // 4. Permissions Supabase gives by default and Amplify does not.
  const publicTables = [...cat.tables.values()].filter((t) => !t.name.includes('.'))
  const openTables = publicTables.filter((t) => !t.rls).map((t) => t.name)
  const proposals: OwnerPolicyProposal[] = []
  const accept = new Set(opts.acceptOwnerPolicies ?? [])
  for (const t of publicTables) {
    const lines = [`alter table ${qualified(t.name)} enable row level security;`]
    if (t.rls) {
      for (const role of ['anon', 'authenticated']) {
        const acts = new Set(cat.policies.filter((p) => p.table === t.name && (p.roles.length === 0 || p.roles.includes('public') || p.roles.includes(role))).flatMap((p) => p.actions))
        if (acts.size) lines.push(`grant ${[...acts].join(', ')} on ${qualified(t.name)} to ${role};`)
      }
    } else {
      const owners = [...t.columns.values()].filter((c) => userIds[`${t.name}.${c.name}`])
      const column = owners.length === 1 ? owners[0]!.name : undefined
      if (column) {
        const mine = `(select auth.uid()) = ${ident(column)}`
        const sql = `create policy "samelocks_owner_only" on ${qualified(t.name)} for all to authenticated\n  using (${mine}) with check (${mine});\ngrant select, insert, update, delete on ${qualified(t.name)} to authenticated;`
        proposals.push({ table: t.name, column, sql, why: `Anyone could read and change ${t.name}. It now ships locked, which also locks out its owner. This rule gives each user back their own rows.` })
        if (accept.has(t.name)) lines.push(sql)
      }
      note({ file: t.stmt.file, line: t.stmt.line }, accept.has(t.name) && column ? 'changed' : 'needs-you', `access to ${t.name}`, column ? 'This table was open to everyone. Accept the suggested owner-only rule, or write your own.' : 'This table was open to everyone and has no single owner column. Decide who should see it.')
    }
    if ([...t.columns.values()].some((c) => c.serial) && lines.length > 1) lines.push('grant usage on all sequences in schema public to anon, authenticated;')
    appendix.push(lines.join('\n'))
  }
  for (const f of cat.functions.values()) if (f.returns !== 'trigger' && !f.name.includes('.')) {
    const sig = f.args.map((a, i) => (a.type === 'uuid' && tracer.isUserId(`a:${f.name}.${i}`) ? 'text' : a.type)).join(', ')
    appendix.push(`grant execute on function ${qualified(f.name)}(${sig}) to anon, authenticated;`)
  }
  for (const v of cat.views) {
    const name = relName(v.node.view)
    if (name.includes('.')) continue
    appendix.push(`grant select on ${qualified(name)} to anon, authenticated;`)
    const invoker = v.node.options?.some((o: Node) => o.DefElem.defname === 'security_invoker' && /^(true|on|1)$/i.test(o.DefElem.arg?.String?.sval ?? 'true'))
    if (!invoker) note(v, 'needs-you', `access through view ${name}`, 'On Supabase this view ignored row rules and showed every row. On Amplify it follows the rules of whoever is looking, so people may see fewer rows. If it was meant to be public, add a select policy to its table.')
  }
  // Repeat the author's own revokes last, so the grants above never undo them.
  for (const s of kept) if (s.kind === 'GrantStmt' && !s.node.is_grant) appendix.push(`${s.text};`)

  // 5. Write the files.
  const seen = new Set<string>()
  let last = '20000101000000'
  const out = files.map(({ path, sql }) => {
    const unique = new Map(edits.filter((e) => e.file === path).map((e) => [`${e.start}:${e.end}`, e]))
    const list = [...unique.values()].filter((e) => e.text.startsWith('-- [samelocks]') || !removed(path, e.start)).sort((a, b) => b.start - a.start)
    for (const e of list) sql = sql.slice(0, e.start) + e.text + sql.slice(e.end)
    const base = path.split('/').pop()!, m = /^(\d{14})_?(.*)\.sql$/.exec(base)
    let stamp = m?.[1] ?? last
    if (stamp <= last || seen.has(stamp)) stamp = String(BigInt(last) + 1n)
    seen.add(stamp); last = stamp
    return { path: `migrations/${stamp}_${(m?.[2] ?? base.replace(/\.sql$/, '')).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'migration'}.sql`, sql }
  })
  out.push({ path: `migrations/${BigInt(last) + 1n}_samelocks_access.sql`, sql: `-- Access that Supabase grants by default and Amplify requires in writing.\n\n${appendix.join('\n\n')}\n` })
  const callables = [...cat.functions.values()].filter((f) => f.returns !== 'trigger' && !f.name.includes('.')).map((f) => ({
    name: f.name, args: f.args.map((a, i) => ({ name: a.name, column: tracer.columnFor(`a:${f.name}.${i}`), userId: tracer.isUserId(`a:${f.name}.${i}`) })),
  }))
  return { files: out, findings, userIds, openTables, proposals, callables, signup: signupDone ? 'complete_signup' : null }
}

function describe(s: Statement): string {
  const n = s.node
  if (s.kind === 'CreatePolicyStmt') return `policy "${n.policy_name}" on ${relName(n.table)}`
  if (s.kind === 'CreateStmt') return `table ${relName(n.relation)}`
  if (s.kind === 'AlterTableStmt') return `change to ${relName(n.relation)}`
  if (s.kind === 'ViewStmt') return `view ${relName(n.view)}`
  if (s.kind === 'CreateTrigStmt') return `trigger ${n.trigname} on ${relName(n.relation)}`
  if (s.kind === 'CreateFunctionStmt') return `function ${fnName(n.funcname)}`
  if (s.kind === 'CreateExtensionStmt') return `extension ${n.extname}`
  if (s.kind === 'IndexStmt') return `index on ${relName(n.relation)}`
  if (s.kind === 'CreateEnumStmt') return `type ${typeName({ names: n.typeName })}`
  return s.text.replace(/\s+/g, ' ').slice(0, 60)
}
export { lineAt }
