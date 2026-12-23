import type { PGlite } from '@electric-sql/pglite'

export const ROLES = ['anon', 'authenticated'] as const
export type Role = (typeof ROLES)[number]
export type Privilege = 'select' | 'insert' | 'update' | 'delete'
/** What each role may do in the original, asked of the database itself. `columns` is set when only some are allowed. */
export interface Access {
  tables: Record<string, Partial<Record<Role, Partial<Record<Privilege, true | string[]>>>>>
  /** By `name(types)`, exactly as the function was declared. */
  functions: Record<string, Role[]>
}

/**
 * Migrations grant and revoke in many ways: directly, through default privileges,
 * inside loops. Reading the result is safer than following every statement.
 */
export async function readAccess(db: PGlite, functionKeys: string[]): Promise<Access> {
  const out: Access = { tables: {}, functions: {} }
  const tables = (await db.query<{ name: string; role: Role; priv: Privilege; whole: boolean; cols: string[] | null }>(`
    select c.relname as name, r.role, p.priv, has_table_privilege(r.role, c.oid, p.priv) as whole,
      case when p.priv <> 'delete' then (select array_agg(a.attname::text order by a.attnum) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and has_column_privilege(r.role, c.oid, a.attnum, p.priv)) end as cols
    from pg_class c, unnest(array['anon', 'authenticated']) r(role), unnest(array['select', 'insert', 'update', 'delete']) p(priv)
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')`)).rows
  for (const t of tables) if (t.whole || t.cols?.length) ((out.tables[t.name] ??= {})[t.role] ??= {})[t.priv] = t.whole || t.cols!
  for (const key of functionKeys) {
    const rows = await db.query<{ role: Role }>(`select r.role from unnest(array['anon', 'authenticated']) r(role) where has_function_privilege(r.role, to_regprocedure($1), 'execute')`, [key]).catch(() => ({ rows: [] }))
    if (rows.rows.length) out.functions[key] = rows.rows.map((r) => r.role)
  }
  return out
}
