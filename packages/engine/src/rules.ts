import { names, type Node, type Statement } from './sql.ts'

/** Extensions a deployed Amplify backend allows (docs: "Allowed extensions"). */
export const ALLOWED_EXTENSIONS = new Set(['vector', 'postgis', 'postgis_raster', 'earthdistance', 'pg_trgm', 'fuzzystrmatch', 'unaccent', 'dict_int', 'citext', 'cube', 'hstore', 'ltree', 'isn', 'seg', 'intarray', 'hll', 'lo', 'btree_gin', 'btree_gist', 'hypopg', 'uuid-ossp', 'pgcrypto', 'tablefunc', 'tcn', 'tsm_system_rows', 'tsm_system_time'])
const MISSING_SCHEMAS: Record<string, string> = {
  storage: 'Amplify has no storage schema. Move files to Amazon S3 and keep one row per file in a table with the same access rule.',
  realtime: 'Amplify has no realtime. Poll the table instead.',
  cron: 'Amplify has no pg_cron. Run the job from Amazon EventBridge Scheduler and AWS Lambda.',
  net: 'Amplify has no pg_net. Make the request from server code.',
  supabase_functions: 'Amplify cannot call web addresses from the database. Make the request from server code.',
  pgmq: 'Amplify has no pgmq. Use Amazon SQS.',
  graphql_public: 'Amplify has no GraphQL endpoint. Use the Data API.',
  vault: 'Amplify has no vault. Use Amplify secrets, read from server code.',
}

export function schemasUsed(node: Node, out = new Set<string>()): Set<string> {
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
  if (s.kind === 'Unreadable') return `Postgres cannot read this file: ${s.node.message}`
  if (s.kind === 'CreateFunctionStmt') return names(s.node.funcname).length > 1 && ['auth', 'extensions', 'storage'].includes(names(s.node.funcname)[0]!) ? `Amplify does not let you add functions to the ${names(s.node.funcname)[0]} schema. Move it to a schema of your own.` : null
  if (s.kind === 'CreateTrigStmt' && names(s.node.funcname).at(-1) === 'moddatetime') return 'Amplify has no moddatetime extension. Write a small trigger function that sets updated_at to now().'
  if (s.kind === 'DoStmt') {
    if (/\bsupabase_realtime\b/i.test(s.text)) return MISSING_SCHEMAS.realtime!
    const used = Object.keys(MISSING_SCHEMAS).find((x) => new RegExp(`\\b${x}\\.\\w`, 'i').test(s.text))
    return used ? MISSING_SCHEMAS[used]! : null
  }
  const schemas = schemasUsed(s.node)
  if (s.kind === 'DropStmt') for (const o of s.node.objects ?? []) { const p = names(o.List?.items); if (p.length > 1) schemas.add(p[0]!) }
  for (const [schema, why] of Object.entries(MISSING_SCHEMAS)) if (schemas.has(schema)) return why
  return null
}

/** Statements that mean nothing on Amplify and lose nothing by going. */
export function needless(s: Statement): string | null {
  if (s.kind === 'TransactionStmt') return 'Amplify already runs each file as one transaction.'
  if (s.kind === 'AlterDefaultPrivilegesStmt' && s.node.options?.some((o: Node) => o.DefElem.defname === 'roles')) return 'The access file at the end writes the result of this out in full.'
  if (s.kind === 'AlterOwnerStmt' || (s.kind === 'AlterTableStmt' && s.node.cmds?.every((c: Node) => c.AlterTableCmd.subtype === 'AT_ChangeOwner'))) return 'Amplify owns every table and function itself.'
  if (['InsertStmt', 'UpdateStmt', 'DeleteStmt', 'SelectStmt'].includes(s.kind) && /\bauth\s*\.\s*"?users"?/i.test(s.text)) return 'This filled in rows for users who already existed. A new Amplify backend has none.'
  return null
}

