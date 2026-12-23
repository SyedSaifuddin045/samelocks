import { fnName, names, parseSnippet, relName, typeName, type Node, type Statement } from './sql.ts'

export interface Column { name: string; type: string; isArray: boolean; typeAt: number; file: string; serial: boolean }
export interface Table { name: string; columns: Map<string, Column>; rls: boolean; pk: string[]; stmt: Statement }
export interface Policy { table: string; actions: string[]; roles: string[]; stmt: Statement }
export interface Fn {
  /** Name plus argument types: Postgres allows several functions with one name. */
  key: string; name: string; args: { name: string; type: string; isArray: boolean; typeAt: number }[]; returns: string; returnsAt: number
  vars: { name: string; type: string; typeAt: number; out?: boolean }[]
  language: string; body: string; bodyAt: number; parsed: Node[] | null; stmt: Statement
}
export interface Trigger { name: string; table: string; fn: string; stmt: Statement }
export interface ForeignKey { table: string; column: string; toTable: string; toColumn: string | null; pktableAt: number; file: string }
export interface Catalog {
  /** Functions by `key`; use `findFn` to resolve a call. */
  tables: Map<string, Table>; policies: Policy[]; functions: Map<string, Fn>; triggers: Trigger[]; fks: ForeignKey[]; views: Statement[]
  /** Indexes and data, which can also hold user IDs. */
  others: Statement[]
  /** DO blocks, read like functions with no arguments. */
  blocks: Fn[]
  /** Every definition of every function. Earlier versions must load too. */
  versions: Fn[]
}

function declared(body: string, bodyAt: number): Fn['vars'] {
  const block = /\bdeclare\b([\s\S]*?)\bbegin\b/i.exec(body)
  if (!block || bodyAt < 0) return []
  return [...block[1]!.matchAll(/(?:^|;)(?:\s|--[^\n]*\n)*"?(\w+)"?\s+(?:constant\s+)?(\w+)\b/gi)].map((m) => ({ name: m[1]!, type: m[2]!.toLowerCase(), typeAt: bodyAt + block.index + 7 + m.index + m[0].length - m[2]!.length }))
}
export const fnKey = (name: string, types: string[]) => `${name}(${types.join(',')})`
/** The function a call or trigger means: by name, then by how many arguments it passes. */
export function findFn(cat: Catalog, name: string, argc?: number): Fn | undefined {
  const all = [...cat.functions.values()].filter((f) => f.name === name)
  return (argc === undefined ? undefined : (all.findLast((f) => f.args.length === argc) ?? all.findLast((f) => f.args.length > argc))) ?? all.at(-1)
}
export const argTypes = (list: Node[] = []): string[] => list.map((a) => typeName(a.TypeName ?? a) + ((a.TypeName ?? a)?.arrayBounds ? '[]' : ''))

export async function buildCatalog(stmts: Statement[]): Promise<Catalog> {
  const cat: Catalog = { tables: new Map(), policies: [], functions: new Map(), triggers: [], fks: [], views: [], others: [], blocks: [], versions: [] }

  const addFk = (s: Statement, table: string, cols: string[], c: Node) => {
    const to = names(c.pk_attrs)
    cols.forEach((column, i) => cat.fks.push({ table, column, toTable: relName(c.pktable), toColumn: to[i] ?? null, pktableAt: c.pktable.location, file: s.file }))
  }
  const addColumn = (s: Statement, t: Table, d: Node) => {
    const type = typeName(d.typeName)
    t.columns.set(d.colname, { name: d.colname, type, isArray: !!d.typeName?.arrayBounds, typeAt: d.typeName?.location, file: s.file, serial: /serial/.test(type) })
    for (const { Constraint: c } of d.constraints ?? []) {
      if (c?.contype === 'CONSTR_PRIMARY') t.pk = [d.colname]
      if (c?.contype === 'CONSTR_FOREIGN') addFk(s, t.name, [d.colname], c)
    }
  }
  const addConstraint = (s: Statement, t: Table, c: Node) => {
    if (c.contype === 'CONSTR_PRIMARY') t.pk = names(c.keys)
    if (c.contype === 'CONSTR_FOREIGN') addFk(s, t.name, names(c.fk_attrs), c)
  }

  for (const s of stmts) {
    const n = s.node
    if (s.kind === 'CreateStmt') {
      const name = relName(n.relation)
      if (n.if_not_exists && cat.tables.has(name)) continue
      const t: Table = { name, columns: new Map(), rls: false, pk: [], stmt: s }
      cat.tables.set(name, t)
      for (const e of n.tableElts ?? []) e.ColumnDef ? addColumn(s, t, e.ColumnDef) : e.Constraint && addConstraint(s, t, e.Constraint)
    } else if (s.kind === 'AlterTableStmt') {
      const t = cat.tables.get(relName(n.relation))
      if (!t) continue
      for (const { AlterTableCmd: c } of n.cmds ?? []) {
        if (c.subtype === 'AT_AddColumn') addColumn(s, t, c.def.ColumnDef)
        if (c.subtype === 'AT_DropColumn') t.columns.delete(c.name)
        if (c.subtype === 'AT_AddConstraint') addConstraint(s, t, c.def.Constraint)
        if (c.subtype === 'AT_EnableRowSecurity') t.rls = true
        if (c.subtype === 'AT_DisableRowSecurity') t.rls = false
      }
    } else if (s.kind === 'CreatePolicyStmt') {
      const cmd = n.cmd_name ?? 'all'
      const roles = (n.roles ?? []).map((r: Node) => (r.RoleSpec.roletype === 'ROLESPEC_PUBLIC' ? 'public' : r.RoleSpec.rolename))
      cat.policies.push({ table: relName(n.table), actions: cmd === 'all' ? ['select', 'insert', 'update', 'delete'] : [cmd], roles, stmt: s })
    } else if (s.kind === 'DropStmt') {
      for (const o of n.objects ?? []) {
        const parts = names(o.List?.items).filter((x) => x !== 'public')
        if (n.removeType === 'OBJECT_POLICY') {
          const policy = parts.pop()
          cat.policies = cat.policies.filter((p) => !(p.table === parts.join('.') && p.stmt.node.policy_name === policy))
        }
        if (n.removeType === 'OBJECT_TABLE') {
          const t = parts.join('.')
          cat.tables.delete(t); cat.policies = cat.policies.filter((p) => p.table !== t); cat.fks = cat.fks.filter((f) => f.table !== t)
        }
        if (n.removeType === 'OBJECT_FUNCTION') {
          const f = fnName(o.ObjectWithArgs?.objname ?? []), only = o.ObjectWithArgs?.args_unspecified
          for (const [k, v] of cat.functions) if (v.name === f && (only || k === fnKey(f, argTypes(o.ObjectWithArgs?.objargs)))) cat.functions.delete(k)
        }
        if (n.removeType === 'OBJECT_VIEW') cat.views = cat.views.filter((v) => relName(v.node.view) !== parts.join('.'))
        if (n.removeType === 'OBJECT_TRIGGER') {
          const trig = parts.pop()
          cat.triggers = cat.triggers.filter((t) => !(t.table === parts.join('.') && t.name === trig))
        }
      }
    } else if (s.kind === 'CreateTrigStmt') {
      cat.triggers.push({ name: n.trigname, table: relName(n.relation), fn: fnName(n.funcname), stmt: s })
    } else if (['IndexStmt', 'InsertStmt', 'UpdateStmt', 'DeleteStmt'].includes(s.kind)) {
      cat.others.push(s)
    } else if (s.kind === 'ViewStmt') {
      cat.views = [...cat.views.filter((v) => relName(v.node.view) !== relName(n.view)), s]
    } else if (s.kind === 'DoStmt') {
      const as = n.args?.find((o: Node) => o.DefElem.defname === 'as')?.DefElem, body: string = as?.arg.String?.sval ?? '', found = as ? s.text.indexOf(body) : -1
      const key = `do:${s.file}:${s.line}`, bodyAt = found < 0 ? -1 : s.start + found
      cat.blocks.push({ key, name: key, args: [], vars: declared(body, bodyAt), returns: 'void', returnsAt: -1, language: 'plpgsql', body, bodyAt, parsed: null, stmt: s })
    } else if (s.kind === 'CreateFunctionStmt') {
      const opt = (k: string) => n.options?.find((o: Node) => o.DefElem.defname === k)?.DefElem
      const language = opt('language')?.arg.String.sval.toLowerCase() ?? 'sql'
      const as = opt('as')
      const body: string = as?.arg.List.items[0].String.sval ?? ''
      // Dollar-quoted bodies appear verbatim. A body with '' escapes does not, and is left alone.
      const found = as ? s.text.indexOf(body, as.location - s.start) : -1
      const bodyAt = found < 0 ? -1 : s.start + found
      let parsed: Node[] | null = null
      if (n.sql_body) parsed = [n.sql_body]
      else if (language === 'sql' && bodyAt >= 0) parsed = await parseSnippet(body, bodyAt).catch(() => null)
      const vars: Fn['vars'] = []
      const all = (n.parameters ?? []).map((p: Node) => p.FunctionParameter)
      const params = all.filter((p: Node) => !/_(OUT|TABLE)$/.test(p.mode))
      for (const p of all) if (/_(OUT|TABLE)$/.test(p.mode)) vars.push({ name: p.name ?? '', type: typeName(p.argType), typeAt: p.argType.location, out: true })
      const name = fnName(n.funcname), key = fnKey(name, argTypes(params.map((p: Node) => p.argType)))
      if (language === 'plpgsql') vars.push(...declared(body, bodyAt))
      const fn: Fn = {
        key, vars, name, language, body, bodyAt, parsed, stmt: s,
        args: params.map((p: Node) => ({ name: p.name ?? '', type: typeName(p.argType), isArray: !!p.argType.arrayBounds, typeAt: p.argType.location })),
        returns: typeName(n.returnType), returnsAt: n.returnType?.location ?? -1,
      }
      cat.functions.set(key, fn); cat.versions.push(fn)
    }
  }
  return cat
}
