import type { PGlite } from '@electric-sql/pglite'

export const ROLES = ['anon', 'authenticated'] as const
export type Role = (typeof ROLES)[number]
export type Privilege = 'select' | 'insert' | 'update' | 'delete'
/** What each role may do in the original, asked of the database itself. `columns` is set when only some are allowed. */
export interface Access {
  tables: Record<string, Partial<Record<Role, Partial<Record<Privilege, true | string[]>>>>>
  /** By `name(types)`, exactly as the function was declared. */
  functions: Record<string, Role[]>
  /** Tables with access rules on, and which actions some rule allows each role. */
  rules: Record<string, { on: boolean } & Record<Role, Privilege[]>>
}

/**
 * Migrations grant and revoke in many ways: directly, through default privileges,
 * inside loops. Reading the result is safer than following every statement.
 */
export async function readAccess(db: PGlite, functionKeys: string[]): Promise<Access> {
  const out: Access = { tables: {}, functions: {}, rules: {} }
  const tables = (await db.query<{ name: string; role: Role; priv: Privilege; whole: boolean; cols: string[] | null }>(`
    select c.relname as name, r.role, p.priv, has_table_privilege(r.role, c.oid, p.priv) as whole,
      case when p.priv <> 'delete' then (select array_agg(a.attname::text order by a.attnum) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and has_column_privilege(r.role, c.oid, a.attnum, p.priv)) end as cols
    from pg_class c, unnest(array['anon', 'authenticated']) r(role), unnest(array['select', 'insert', 'update', 'delete']) p(priv)
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')`)).rows
  for (const t of tables) if (t.whole || t.cols?.length) ((out.tables[t.name] ??= {})[t.role] ??= {})[t.priv] = t.whole || t.cols!
  const rules = (await db.query<{ name: string; on: boolean; role: Role; cmds: string | null }>(`
    select c.relname as name, c.relrowsecurity as on, r.role, (select string_agg(p.polcmd::text, '') from pg_policy p where p.polrelid = c.oid and p.polpermissive and (0 = any(p.polroles) or r.role::regrole = any(p.polroles))) as cmds
    from pg_class c, unnest(array['anon', 'authenticated']) r(role) where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')`)).rows
  const letters = { r: 'select', a: 'insert', w: 'update', d: 'delete' } as const
  for (const x of rules) (out.rules[x.name] ??= { on: x.on, anon: [], authenticated: [] })[x.role] = (x.cmds?.includes('*') ? 'rawd' : [...new Set(x.cmds ?? '')].join('')).split('').filter((c): c is keyof typeof letters => c in letters).map((c) => letters[c])
  for (const key of functionKeys) {
    const rows = await db.query<{ role: Role }>(`select r.role from unnest(array['anon', 'authenticated']) r(role) where has_function_privilege(r.role, to_regprocedure($1), 'execute')`, [key]).catch(() => ({ rows: [] }))
    if (rows.rows.length) out.functions[key] = rows.rows.map((r) => r.role)
  }
  return out
}
