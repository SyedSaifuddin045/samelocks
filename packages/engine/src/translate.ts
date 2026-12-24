import { argTypes, buildCatalog, findFn, fnKey, type Fn } from './catalog.ts'
import { cleanSql, fnName, lineAt, names, parseFile, relName, typeName, type Node, type Statement } from './sql.ts'
import { readAccess, ROLES } from './access.ts'
import { loadSource, type World } from './simulate.ts'
import { needless, schemasUsed, unsupported } from './rules.ts'
import { Tracer } from './trace.ts'
import type { Finding, OwnerPolicyProposal, SqlFile, Status, Translation } from './types.ts'

interface Edit { file: string; start: number; end: number; text: string }

export const USER_ID_NAMES = /^(?:p_|_|v_|target_|current_)?(user_id|userid|uid|user_uuid|owner_id|owner|author_id|created_by|profile_id|member_id)$/
const USER_COLUMNS_GONE = /\b(raw_user_meta_data|raw_app_meta_data|email_confirmed_at|confirmed_at|last_sign_in_at|encrypted_password|phone|is_anonymous|banned_until)\b|\bu(sers)?\.created_at\b/i
export const ident = (s: string) => (/^[a-z_][a-z0-9_]*$/.test(s) ? s : `"${s.replaceAll('"', '""')}"`)
export const qualified = (t: string) => (t.includes('.') ? t.split('.').map(ident).join('.') : `public.${ident(t)}`)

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

/** The tables a signup function fills, each with the column that names the new user. */
function filledAtSignup(f: Fn, userIds: Translation['userIds'], pkOf: (table: string) => string[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const [, table, list] of f.body.replace(/--[^\n]*/g, '').matchAll(/\binsert\s+into\s+(?:"?public"?\s*\.\s*)?"?(\w+)"?\s*(?:as\s+\w+\s*)?\(([^)]*)\)/gi)) {
    const people = list!.split(',').map((c) => c.trim().replaceAll('"', '')).filter((c) => userIds[`${table}.${c}`])
    const column = people.find((c) => pkOf(table!).includes(c)) ?? people[0]
    if (column) out.set(table!, column)
  }
  return out
}
/**
 * Supabase fills these tables before anyone can act. On Amplify a new user could
 * get there first and add their own row, with any role the rules allow. So nobody
 * gets a row until they have finished signing up, which restores the old order.
 */
const SIGNED_UP = `create function private.signed_up(_user_id text) returns boolean
language sql stable security definer set search_path = '' as $samelocks$ select exists (select 1 from private.signups where user_id = _user_id) $samelocks$;
grant usage on schema private to anon, authenticated;
grant execute on function private.signed_up(text) to anon, authenticated;`

export async function translate(files: SqlFile[], opts: { acceptOwnerPolicies?: string[]; source?: World } = {}): Promise<Translation> {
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
  for (const f of cat.functions.values()) f.args.forEach((a, i) => { if (a.type === 'uuid' && USER_ID_NAMES.test(a.name) && !tracer.columnFor(`a:${f.key}.${i}`)) tracer.mark(`a:${f.key}.${i}`) })
  for (const t of cat.tables.values()) for (const c of t.columns.values()) {
    const key = `${t.name}.${c.name}`
    if (!tracer.isUserColumn(t.name, c.name)) continue
    userIds[key] ??= 'traced'
    if (c.type === 'uuid') edits.push({ file: c.file, start: c.typeAt, end: c.typeAt + 4, text: 'text' })
  }

  // 2. What cannot come across, or changes shape?
  const authTriggers = cat.triggers.filter((t) => t.table === 'auth.users')
  const signupFns = new Set(authTriggers.map((t) => t.fn).filter((f) => !cat.triggers.some((t) => t.fn === f && t.table !== 'auth.users')))
  let signupDone = authTriggers.some((t) => { const f = findFn(cat, t.fn); return !!f && !!signupFunction(f) })
  let signupAdded = false, filled = new Map<string, string>()
  for (const s of stmts) {
    const why = unsupported(s)
    if (why) { remove(s, why.split('.')[0]!); note(s, s.kind === 'Unreadable' ? 'could-not-read' : 'needs-you', describe(s), why); continue }
    const idle = needless(s)
    if (idle) { remove(s, idle.split('.')[0]!); note(s, 'changed', describe(s), idle); continue }
    // Grants, comments and drops name a function by its argument types.
    const target = s.kind === 'GrantStmt' ? s.node.objects?.map((o: Node) => o.ObjectWithArgs) : ['CommentStmt', 'AlterFunctionStmt', 'DropStmt', 'AlterOwnerStmt'].includes(s.kind) ? [s.node.object?.ObjectWithArgs ?? s.node.func ?? s.node.objects?.[0]?.ObjectWithArgs] : null
    for (const o of target ?? []) if (o) (o.objargs ?? []).forEach((a: Node, i: number) => {
      const t = a.TypeName; if (typeName(t) === 'uuid' && tracer.isUserId(`a:${fnKey(fnName(o.objname), argTypes(o.objargs))}.${i}`)) edits.push({ file: s.file, start: t.location, end: t.location + 4, text: 'text' })
    })
    if (['CreatePolicyStmt', 'ViewStmt', 'CreateFunctionStmt'].includes(s.kind) && !signupFns.has(s.kind === 'CreateFunctionStmt' ? fnName(s.node.funcname) : '')) {
      const reads = [...s.text.matchAll(/\bauth\s*\.\s*"?users"?(?![\w"])/gi)]
      if (reads.length && USER_COLUMNS_GONE.test(s.text)) {
        const loads = s.kind === 'CreateFunctionStmt' && /language\s+'?plpgsql/i.test(s.text)
        if (!loads) remove(s, 'it reads user details Amplify does not keep')
        note(s, 'needs-you', describe(s), `Reads details from auth.users that Amplify does not keep. Amplify offers id, name, email, emailVerified and createdAt in auth."user".${loads ? ' It loads, but fails when used.' : ''}`); if (!loads) continue
      } else for (const m of reads) edits.push({ file: s.file, start: s.start + m.index, end: s.start + m.index + m[0].length, text: 'auth."user"' })
    }
    const trigger = authTriggers.find((t) => t.stmt === s)
    if (trigger) {
      remove(s, "Amplify does not allow triggers on auth.\"user\"")
      const f = findFn(cat, trigger.fn), replacement = f && !signupAdded ? signupFunction(f) : null
      if (replacement) { appendix.push(replacement); signupAdded = true; filled = filledAtSignup(f!, userIds, (t) => cat.tables.get(t)?.pk ?? []); note(s, 'changed', `signup trigger ${trigger.name}`, 'Now runs as complete_signup(). Call it once after sign-up.') }
      else note(s, 'needs-you', `signup trigger ${trigger.name}`, 'Amplify does not allow triggers on its users table, and this one is too unusual to convert. Run its work after first sign-in.')
      continue
    }
    if (s.kind === 'DropStmt' && s.node.removeType === 'OBJECT_TRIGGER' && s.node.objects.some((o: Node) => names(o.List.items)[0] === 'auth')) { remove(s, 'there is no trigger on auth."user" to drop'); note(s, 'carried', describe(s), 'Nothing to drop on Amplify.'); continue }
    if (s.kind === 'CreateFunctionStmt' && signupDone && signupFns.has(fnName(s.node.funcname))) { note(s, 'changed', describe(s), 'Kept, but complete_signup() now does its work.'); continue }
    if (s.kind === 'DoStmt') { for (const v of cat.blocks.find((b) => b.stmt === s)?.vars ?? []) if (v.type === 'uuid' && tracer.isUserId(`v:${cat.blocks.find((b) => b.stmt === s)!.key}.${v.name.toLowerCase()}`)) edits.push({ file: s.file, start: v.typeAt, end: v.typeAt + 4, text: 'text' }); note(s, 'could-not-read', 'DO block', 'This code runs once and is not analysed. Check it by hand.'); continue }
    if (s.kind === 'CreateFunctionStmt') {
      const f = cat.versions.find((v) => v.stmt === s)!
      const changedArgs = f.args.map((a, i) => ({ a, i })).filter(({ a, i }) => a.type === 'uuid' && tracer.isUserId(`a:${f.key}.${i}`))
      for (const { a } of changedArgs) edits.push({ file: s.file, start: a.typeAt, end: a.typeAt + 4, text: 'text' })
      for (const v of f.vars) if (v.type === 'uuid' && tracer.isUserId(`v:${f.key}.${v.name.toLowerCase()}`)) edits.push({ file: s.file, start: v.typeAt, end: v.typeAt + 4, text: 'text' })
      const ret = f.returns === 'uuid' && tracer.isUserId(`r:${f.key}`)
      if (ret) { const at = byPath.get(s.file)!.slice(f.returnsAt).search(/\buuid\b/i); if (at >= 0) edits.push({ file: s.file, start: f.returnsAt + at, end: f.returnsAt + at + 4, text: 'text' }) }
      if (tracer.opaque.has(f.key)) note(s, 'could-not-read', `function ${f.name}`, 'Part of this function could not be followed. Check whether it handles user IDs, which are text on Amplify.')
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
    note(s, touched ? 'changed' : 'carried', describe(s), touched ? 'User IDs are text on Amplify.' : 'Works unchanged.')
  }

  // 3. Casts and calls inside kept statements.
  const removed = (file: string, at: number) => edits.some((e) => e.file === file && e.text.startsWith('-- [samelocks]') && at >= e.start && at < e.end)
  for (const c of tracer.casts) if (tracer.isUserId(c.value) && !removed(c.file, c.typeAt)) edits.push({ file: c.file, start: c.typeAt, end: c.typeAt + 4, text: 'text' })
  for (const u of tracer.uidCalls) if (u.inPolicy && !u.wrapped && !removed(u.file, u.at)) {
    const m = /^"?auth"?\s*\.\s*"?uid"?\s*\(\s*\)/i.exec(byPath.get(u.file)!.slice(u.at))
    if (m) edits.push({ file: u.file, start: u.at, end: u.at + m[0].length, text: '(select auth.uid())' })
  }

  // 4. The original's effective permissions, written out. Supabase gives many by default; Amplify gives none.
  const fnRef = (f: Fn, text: boolean) => `${qualified(f.name)}(${f.args.map((a, i) => (text && a.type === 'uuid' && tracer.isUserId(`a:${f.key}.${i}`) ? 'text' : a.type.split('.').map(ident).join('.')) + (a.isArray ? '[]' : '')).join(', ')})`
  const source = opts.source ?? (await loadSource(files))
  const access = await readAccess(source.db, [...cat.functions.values()].map((f) => fnRef(f, false)))
  if (!opts.source) await source.db.close()
  const grant = (name: string, role: (typeof ROLES)[number], wanted: Iterable<string>) => {
    const has = access.tables[name]?.[role] ?? {}, whole: string[] = [], some: string[] = []
    for (const p of new Set(wanted)) { const h = has[p as keyof typeof has]; if (h === true) whole.push(p); else if (h) some.push(`${p} (${h.map(ident).join(', ')})`) }
    return whole.length || some.length ? [`grant ${[...whole, ...some].join(', ')} on ${qualified(name)} to ${role};`] : []
  }
  const publicTables = [...cat.tables.values()].filter((t) => !t.name.includes('.'))
  const isLocked = (t: { name: string; rls: boolean }) => access.rules[t.name]?.on ?? t.rls
  const openTables = publicTables.filter((t) => !isLocked(t)).map((t) => t.name)
  const proposals: OwnerPolicyProposal[] = []
  const accept = new Set(opts.acceptOwnerPolicies ?? [])
  for (const t of publicTables) {
    const lines = [`alter table ${qualified(t.name)} enable row level security;`, `revoke all on ${qualified(t.name)} from anon, authenticated;`]
    if (isLocked(t)) {
      for (const role of ROLES) lines.push(...grant(t.name, role, access.rules[t.name]?.[role] ?? []))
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
    if ([...t.columns.values()].some((c) => c.serial) && lines.length > 2) lines.push('grant usage on all sequences in schema public to anon, authenticated;')
    const column = filled.get(t.name)
    if (column && lines.some((l) => /^grant [^;]*\binsert\b/m.test(l))) {
      if (!appendix.includes(SIGNED_UP)) appendix.push(SIGNED_UP)
      const named = `private.signed_up(${ident(column)})`
      lines.push(`create policy "samelocks_after_signup" on ${qualified(t.name)} as restrictive for insert to anon, authenticated\n  with check (${t.pk.includes(column) ? named : `${ident(column)} is null or ${named}`});`)
      note({ file: t.stmt.file, line: t.stmt.line }, 'changed', `adding rows to ${t.name}`, 'Supabase filled this table at sign-up, before anyone could act. A new rule keeps that order: no row for a user until complete_signup() has run for them.')
    }
    appendix.push(lines.join('\n'))
  }
  // Postgres lets everyone run a new function; Amplify does not. That includes helpers in the project's own schemas.
  const ownSchemas = new Set(kept.filter((s) => s.kind === 'CreateSchemaStmt').map((s) => s.node.schemaname as string))
  for (const f of cat.functions.values()) if (f.returns !== 'trigger' && (!f.name.includes('.') || ownSchemas.has(f.name.split('.')[0]!))) {
    const to = access.functions[fnRef(f, false)]
    appendix.push(`revoke execute on routine ${fnRef(f, true)} from public, anon, authenticated;${to ? `\ngrant execute on routine ${fnRef(f, true)} to ${to.join(', ')};` : ''}`)
  }
  for (const v of cat.views) {
    const name = relName(v.node.view)
    if (name.includes('.')) continue
    appendix.push([`revoke all on ${qualified(name)} from anon, authenticated;`, ...ROLES.flatMap((r) => grant(name, r, ['select']))].join('\n'))
    // Amplify keeps the choice when the view states one, either way.
    if (!v.node.options?.some((o: Node) => o.DefElem.defname === 'security_invoker')) note(v, 'needs-you', `access through view ${name}`, 'On Supabase this view ignored access rules and showed every row. On Amplify it follows the rules of whoever is looking, so people may see fewer rows. If it was meant to be public, add a select policy to its table.')
  }

  // 5. Write the files.
  const seen = new Set<string>()
  let last = '20000101000000'
  const out = files.map(({ path, sql }) => {
    sql = cleanSql(sql)
    const unique = new Map(edits.filter((e) => e.file === path).map((e) => [e.start, e]))
    const list = [...unique.values()].filter((e) => e.text.startsWith('-- [samelocks]') || !removed(path, e.start)).sort((a, b) => b.start - a.start)
    for (const e of list) sql = sql.slice(0, e.start) + e.text + sql.slice(e.end)
    const base = path.split('/').pop()!, m = /^(\d{14})_?(.*)\.sql$/.exec(base)
    let stamp = m?.[1] ?? last
    if (stamp <= last || seen.has(stamp)) stamp = String(BigInt(last) + 1n)
    seen.add(stamp); last = stamp
    return { path: `migrations/${stamp}_${(m?.[2] ?? base.replace(/\.sql$/, '')).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'migration'}.sql`, sql }
  })
  out.push({ path: `migrations/${BigInt(last) + 1n}_samelocks_access.sql`, sql: `-- Who may do what, as in the original. Amplify requires it in writing.\n\n${appendix.join('\n\n')}\n` })
  const callables = [...cat.functions.values()].filter((f, i, all) => f.returns !== 'trigger' && !f.name.includes('.') && all.findIndex((x) => x.name === f.name) === i).map((f) => ({
    name: f.name, args: f.args.map((a, i) => ({ name: a.name, column: tracer.columnFor(`a:${f.key}.${i}`), userId: tracer.isUserId(`a:${f.key}.${i}`) })),
  }))
  return { files: out, findings, userIds, openTables, proposals, callables, signup: signupDone ? 'complete_signup' : null }
}

/** The start of a statement, never cut inside a word. */
const cut = (s: string, most = 60) => {
  if (s.length <= most) return s
  const start = s.slice(0, most), at = start.lastIndexOf(' ')
  return `${(at > 0 ? start.slice(0, at) : start).replace(/[\s,(]+$/, '')}…`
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
  if (s.kind === 'Unreadable') return `file ${s.file.split('/').pop()}`
  if (s.kind === 'CreateEnumStmt') return `type ${typeName({ names: n.typeName })}`
  if (s.kind === 'InsertStmt') return `rows added to ${relName(n.relation)}`
  if (s.kind === 'AlterPublicationStmt') return `change to publication ${n.pubname}`
  const call = s.kind === 'SelectStmt' && n.targetList?.length === 1 && !n.fromClause ? n.targetList[0].ResTarget?.val?.FuncCall : null
  if (call) return `call to ${fnName(call.funcname)}`
  return cut(s.text.replace(/\s+/g, ' '))
}
export { lineAt }
