import { parse } from '@babel/parser'
import { buildCatalog } from './catalog.ts'
import { parseFile } from './sql.ts'
import { unsupported } from './translate.ts'
import type { Finding, SqlFile, Status, Translation } from './types.ts'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Ast = any
export interface CodeFile { path: string; text: string }
export type Feature = 'data' | 'function' | 'login' | 'endpoint' | 'request' | 'storage' | 'live' | 'environment'
export interface CodeFinding extends Finding { feature: Feature }

export const SUPABASE_PACKAGE = /^@supabase\/(supabase-js|ssr|auth-helpers-react|auth-helpers-nextjs)$/
/** Login calls the replacement client carries out, and what changes. Everything else is reported. */
export const LOGIN: Record<string, { status: Status; why: string }> = {
  signInWithPassword: { status: 'changed', why: 'Handled by the replacement client.' },
  signUp: { status: 'changed', why: 'Handled by the replacement client. Existing users are not copied.' },
  signOut: { status: 'changed', why: 'Handled by the replacement client.' },
  getSession: { status: 'changed', why: 'Handled by the replacement client.' },
  getUser: { status: 'changed', why: 'Handled by the replacement client.' },
  onAuthStateChange: { status: 'changed', why: 'Handled by the replacement client.' },
  resetPasswordForEmail: { status: 'changed', why: 'Handled by the replacement client. The emailed link carries ?token= and must open the page that calls updateUser().' },
  updateUser: { status: 'changed', why: 'Name and password-reset changes are handled. Changing an email, or other profile data, returns an error.' },
  signInWithOAuth: { status: 'needs-you', why: 'The call is handled, but the provider (such as Google) needs its own client ID and secret in amplify.jsonc.' },
  signInWithOtp: { status: 'needs-you', why: 'The call is handled for email links, but turn on the magicLink plugin in amplify.jsonc first.' },
}
const TEXT: Record<string, string> = {
  storage: 'File storage has no equivalent in Amplify\'s backend. Move files to Amazon S3 and hand out signed URLs from server code.',
  channel: 'Amplify has no live updates. Reload the data on a timer, or when the page regains focus.',
  functions: 'Move this endpoint to AWS Lambda or a server route. AWS\'s launch-with-aws tool can convert these.',
}
const API = new Set(['from', 'rpc', 'schema', 'auth', 'storage', 'functions', 'channel', 'removeChannel', 'removeAllChannels', 'getChannels'])
const FILTERS = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'in', 'order', 'contains'])

export const parseCode = (text: string) => parse(text, { sourceType: 'module', plugins: ['typescript', 'jsx', 'decorators-legacy'], errorRecovery: true, attachComment: false }).program as Ast

export function walk(node: Ast, enter: (n: Ast, parents: Ast[]) => void, parents: Ast[] = []): void {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) return node.forEach((n) => walk(n, enter, parents))
  if (typeof node.type !== 'string') return
  enter(node, parents)
  const next = [...parents, node]
  for (const [k, v] of Object.entries(node)) if (k !== 'loc' && k !== 'extra' && v && typeof v === 'object') walk(v, enter, next)
}

const stripTs = (n: Ast): Ast => (n && /^(TS(As|NonNull|Satisfies|TypeAssertion)\w*|ParenthesizedExpression|AwaitExpression|ChainExpression)$/.test(n.type) ? stripTs(n.expression ?? n.argument) : n)
const prop = (n: Ast): string | null => (n?.computed ? (n.property.type === 'StringLiteral' ? n.property.value : null) : (n?.property?.name ?? null))
const isMember = (n: Ast) => n?.type === 'MemberExpression' || n?.type === 'OptionalMemberExpression'
const isCall = (n: Ast) => n?.type === 'CallExpression' || n?.type === 'OptionalCallExpression'

/** Names in this file that hold a Supabase client, plus the ones it exports. */
function clientNames(ast: Ast, isClientModule: (from: string) => boolean): Set<string> {
  const out = new Set<string>(), factories = new Set<string>()
  walk(ast, (n) => {
    if (n.type === 'ImportDeclaration') for (const s of n.specifiers) {
      const imported = s.imported?.name ?? s.local.name
      if (SUPABASE_PACKAGE.test(n.source.value) && /^(create\w*Client|useSupabaseClient)$/.test(imported)) factories.add(s.local.name)
      if (isClientModule(n.source.value) && /supabase|client|^db$/i.test(s.local.name)) (/^(create|get|use)[A-Z]/.test(s.local.name) ? factories : out).add(s.local.name)
    }
  })
  walk(ast, (n) => {
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier') {
      const init = stripTs(n.init)
      if (isCall(init) && factories.has(init.callee.name)) out.add(n.id.name)
    }
    // Passed in as an argument or taken from context under its usual name.
    if (n.type === 'Identifier' && /^supabase(Client|Admin)?$/i.test(n.name)) out.add(n.name)
  })
  return out
}

/** Follows `const TABLE = 'jobs'` in the same file. */
function constants(ast: Ast): Map<string, string> {
  const out = new Map<string, string>()
  walk(ast, (n) => { if (n.type === 'VariableDeclaration' && n.kind === 'const') for (const d of n.declarations) { const v = stripTs(d.init); if (d.id.type === 'Identifier' && v?.type === 'StringLiteral') out.set(d.id.name, v.value) } })
  return out
}
const text = (n: Ast, consts: Map<string, string>): string | null => {
  n = stripTs(n)
  if (n?.type === 'StringLiteral') return n.value
  if (n?.type === 'TemplateLiteral' && !n.expressions.length) return n.quasis[0].value.cooked
  return n?.type === 'Identifier' ? (consts.get(n.name) ?? null) : null
}

/** Calls chained onto a client call: `.select('id').eq('user_id', x)`. */
function chain(node: Ast, parents: Ast[]): { name: string; args: Ast[] }[] {
  const out: { name: string; args: Ast[] }[] = []
  let current = node
  for (let i = parents.length - 1; i > 0; i--) {
    const m = parents[i], c = parents[i - 1]
    if (/^TS/.test(m.type)) { current = m; continue }
    if (!isMember(m) || m.object !== current || !isCall(c) || c.callee !== m) break
    out.push({ name: prop(m) ?? '', args: c.arguments }); current = c; i--
  }
  return out
}
function columnsUsed(calls: { name: string; args: Ast[] }[], consts: Map<string, string>): string[] {
  const out: string[] = []
  for (const { name, args } of calls) {
    const first = text(args[0], consts)
    if (name === 'select' && first && !/[(!]/.test(first)) out.push(...first.split(',').map((c) => c.trim().split('::')[0]!.split(':').pop()!.trim()))
    if (FILTERS.has(name) && first) out.push(first)
    if (['insert', 'update', 'upsert'].includes(name)) for (const row of args[0]?.type === 'ArrayExpression' ? args[0].elements : [args[0]])
      if (row?.type === 'ObjectExpression') for (const p of row.properties) if (p.type === 'ObjectProperty' && !p.computed) out.push(p.key.name ?? p.key.value)
  }
  return [...new Set(out)].filter((c) => /^\w+$/.test(c))
}

export async function scanCode(code: CodeFile[], sql: SqlFile[], translation?: Translation): Promise<CodeFinding[]> {
  const stmts = (await Promise.all(sql.map(parseFile))).flat().filter((s) => !unsupported(s))
  const cat = await buildCatalog(stmts)
  const views = new Set(cat.views.map((v) => v.node.view.relname as string))
  const columns = (table: string) => cat.tables.get(table)?.columns
  const changed = new Set(translation?.findings.filter((f) => f.status === 'changed').map((f) => f.what))
  const out: CodeFinding[] = []

  const endpoints = new Set(code.map((f) => /(?:^|\/)supabase\/functions\/([^/_][^/]*)\/index\.[jt]sx?$/.exec(f.path)?.[1]).filter((x): x is string => !!x))
  for (const f of code) { const m = /(?:^|\/)supabase\/functions\/([^/_][^/]*)\/index\.[jt]sx?$/.exec(f.path); if (m) out.push({ feature: 'endpoint', status: 'needs-you', what: `backend endpoint ${m[1]}`, why: TEXT.functions!, file: f.path, line: 1 }) }

  const app = code.filter((f) => /\.([cm]?[jt]sx?|vue|svelte|astro)$/.test(f.path) && !/(^|\/)supabase\/functions\//.test(f.path) && !/\.d\.ts$/.test(f.path) && !/\.(test|spec)\./.test(f.path))
  const clientModules = app.filter((f) => SUPABASE_IMPORT.test(f.text) && /create\w*Client\s*(<[^>]*>)?\s*\(/.test(f.text)).map((f) => f.path.replace(/(\/index)?\.[jt]sx?$/, ''))
  const isClientModule = (from: string) => clientModules.some((m) => m.endsWith(from.replace(/^[@~]\//, '/').replace(/^(\.\.?\/)+/, '/').replace(/\.[jt]sx?$/, ''))) || /supabase\/client$/.test(from)

  for (const f of app) {
    const add = (n: Ast | number, feature: Feature, status: Status, what: string, why: string) => out.push({ feature, status, what, why, file: f.path, line: typeof n === 'number' ? n : (n.loc?.start.line ?? 1) })
    let ast: Ast
    try { ast = parseCode(f.text) } catch (e) { if (/supabase/i.test(f.text)) add(1, 'data', 'could-not-read', `file ${f.path}`, `The code could not be parsed: ${(e as Error).message.slice(0, 120)}`); continue }
    const clients = clientNames(ast, isClientModule), consts = constants(ast), seen = new Set<number>()

    walk(ast, (n, parents) => {
      // import.meta.env.NAME and process.env.NAME: names only.
      if (isMember(n) && isMember(n.object) && ((n.object.object?.type === 'MetaProperty' && prop(n.object) === 'env') || (n.object.object?.name === 'process' && prop(n.object) === 'env'))) {
        const name = prop(n)
        if (name && ['DEV', 'PROD', 'MODE', 'BASE_URL', 'SSR'].includes(name)) return
        if (!name) add(n, 'environment', 'could-not-read', 'environment variable', 'Its name is worked out while the app runs.')
        else if (/SUPABASE/.test(name)) add(n, 'environment', 'changed', `environment variable ${name}`, 'Replaced by AMPLIFY_BACKEND_URL and AMPLIFY_BACKEND_PUBLISHABLE_KEY, which Amplify sets for you.')
        else add(n, 'environment', 'needs-you', `environment variable ${name}`, 'Set it on Amplify: aws amplifygen3 var set.')
        return
      }
      if (isCall(n) && ((n.callee.name === 'fetch') || (isMember(n.callee) && n.callee.object.name === 'axios'))) {
        const arg = stripTs(n.arguments[0]), url = text(arg, consts) ?? (arg?.type === 'TemplateLiteral' ? arg.quasis.map((q: Ast) => q.value.cooked).join('…') : null)
        const source = arg ? f.text.slice(arg.start, arg.end) : ''
        if (/supabase|\/functions\/v1/i.test(source)) add(n, 'request', 'needs-you', 'request to Supabase', 'This address stops working after the move.')
        else if (url === null) add(n, 'request', 'could-not-read', 'web request', 'Its address is worked out while the app runs.')
        else if (/localhost|127\.0\.0\.1/.test(url)) add(n, 'request', 'needs-you', 'request to localhost', 'This only works on the developer\'s machine.')
        else add(n, 'request', 'carried', `web request to ${/^https?:\/\/([^/?#…]+)/.exec(url)?.[1] ?? url.split('?')[0]!.slice(0, 60)}`, 'Does not depend on Supabase.')
        return
      }
      if (!isMember(n)) return
      const object = stripTs(n.object), name = prop(n)
      if (object?.type !== 'Identifier' || !clients.has(object.name)) return
      if (name === null) { seen.add(n.loc.start.line); return add(n, 'data', 'could-not-read', 'Supabase call', 'Which call it is gets worked out while the app runs.') }
      if (!API.has(name)) return
      seen.add(n.loc.start.line); seen.add(n.property.loc.start.line)
      const parent = parents.at(-1), call = isCall(parent) && parent.callee === n ? parent : null
      const arg = call ? text(call.arguments[0], consts) : null

      if (name === 'from' || name === 'rpc') {
        if (arg === null) return add(n, name === 'rpc' ? 'function' : 'data', 'could-not-read', name === 'rpc' ? 'database function call' : 'table read or write', 'The name is worked out while the app runs.')
        if (name === 'rpc') {
          if (!cat.functions.has(arg)) return add(n, 'function', 'needs-you', `call to function ${arg}`, 'This function is not in the migrations, so it would be missing on Amplify.')
          return add(n, 'function', changed.has(`function ${arg}`) ? 'changed' : 'carried', `call to function ${arg}`, changed.has(`function ${arg}`) ? 'The function now takes user IDs as text. The call stays the same.' : 'Works unchanged.')
        }
        if (views.has(arg)) return add(n, 'data', 'carried', `reads of view ${arg}`, 'Works through the replacement client.')
        const cols = columns(arg)
        if (!cols) return add(n, 'data', 'needs-you', `use of table ${arg}`, 'This table is not in the migrations, so it would be missing on Amplify. Export it from Supabase first.')
        const missing = columnsUsed(chain(call, parents.slice(0, -1)), consts).filter((c) => !cols.has(c))
        if (missing.length) return add(n, 'data', 'needs-you', `use of table ${arg}`, `Uses ${missing.join(', ')}, which the migrations do not create.`)
        return add(n, 'data', 'carried', `use of table ${arg}`, 'Works through the replacement client.')
      }
      if (name === 'auth') {
        const method = isMember(parent) && stripTs(parent.object) === n ? prop(parent) : null
        if (!method) return add(n, 'login', 'could-not-read', 'login call', 'Which login call it is gets worked out while the app runs.')
        const known = LOGIN[method]
        return add(n, 'login', known?.status ?? 'needs-you', `login call ${method}`, known?.why ?? 'The replacement client does not cover this call. It returns an error until you rewrite it.')
      }
      if (name === 'storage') {
        const grand = parents.at(-2)
        const bucket = isMember(parent) && prop(parent) === 'from' && isCall(grand) ? text(grand.arguments[0], consts) : null
        return add(n, 'storage', 'needs-you', bucket ? `file storage in ${bucket}` : 'file storage', TEXT.storage!)
      }
      if (name === 'functions') {
        const grand = parents.at(-2), target = isCall(grand) ? text(grand.arguments[0], consts) : null
        if (target === null) return add(n, 'endpoint', 'could-not-read', 'call to a backend endpoint', 'Its name is worked out while the app runs.')
        return add(n, 'endpoint', 'needs-you', `call to endpoint ${target}`, endpoints.has(target) ? TEXT.functions! : `${TEXT.functions} Its code is not in this repo.`)
      }
      if (name === 'schema') return add(n, 'data', 'needs-you', 'use of another schema', 'Amplify serves the public schema. Move these tables there.')
      if (name === 'channel') return add(n, 'live', 'needs-you', 'live updates', TEXT.channel!)
      // removeChannel and friends only tidy up; the channel itself is already on the list.
    })

    // A second, simpler reading of the same file. Anything only this one sees is listed, never dropped.
    const bare = f.text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:])\/\/[^\n]*/g, '$1')
    for (const m of bare.matchAll(/\bsupabase(?:Client|Admin)?!?\s*\??\.\s*(from|rpc|auth|storage|functions|channel)\b/gi)) {
      const line = bare.slice(0, m.index).split('\n').length, end = line + m[0].split('\n').length - 1
      if (!seen.has(line) && !seen.has(end)) add(line, 'data', 'could-not-read', `Supabase ${m[1]} call`, 'Found in the text but not understood. Check it by hand.')
    }
  }
  return out.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
}
export const SUPABASE_IMPORT = /from\s+['"]@supabase\/(supabase-js|ssr|auth-helpers-react|auth-helpers-nextjs)['"]/

export interface Checklist { rows: (Finding & { feature: Feature | 'database' })[]; counts: Record<Status, number>; found: number }
export async function checklist(code: CodeFile[], sql: SqlFile[], translation: Translation): Promise<Checklist> {
  const rows: Checklist['rows'] = [...translation.findings.map((f) => ({ ...f, feature: 'database' as const })), ...(await scanCode(code, sql, translation))]
  const counts: Record<Status, number> = { carried: 0, changed: 0, 'needs-you': 0, 'could-not-read': 0 }
  for (const r of rows) counts[r.status]++
  return { rows, counts, found: rows.length }
}
