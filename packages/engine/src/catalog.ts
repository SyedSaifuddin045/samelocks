import { fnName, names, parseSnippet, relName, typeName, type Node, type Statement } from './sql.ts'

export interface Column { name: string; type: string; isArray: boolean; typeAt: number; file: string; serial: boolean }
export interface Table { name: string; columns: Map<string, Column>; rls: boolean; pk: string[]; stmt: Statement }
export interface Policy { table: string; actions: string[]; roles: string[]; stmt: Statement }
export interface Fn {
  name: string; args: { name: string; type: string; typeAt: number }[]; returns: string; returnsAt: number
  language: string; body: string; bodyAt: number; parsed: Node[] | null; stmt: Statement
}
export interface Trigger { name: string; table: string; fn: string; stmt: Statement }
export interface ForeignKey { table: string; column: string; toTable: string; toColumn: string | null; pktableAt: number; file: string }
export interface Catalog {
  tables: Map<string, Table>; policies: Policy[]; functions: Map<string, Fn>; triggers: Trigger[]; fks: ForeignKey[]; views: Statement[]
}

export async function buildCatalog(stmts: Statement[]): Promise<Catalog> {
  const cat: Catalog = { tables: new Map(), policies: [], functions: new Map(), triggers: [], fks: [], views: [] }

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
        if (n.removeType === 'OBJECT_TRIGGER') {
          const trig = parts.pop()
          cat.triggers = cat.triggers.filter((t) => !(t.table === parts.join('.') && t.name === trig))
        }
      }
    } else if (s.kind === 'CreateTrigStmt') {
      cat.triggers.push({ name: n.trigname, table: relName(n.relation), fn: fnName(n.funcname), stmt: s })
    } else if (s.kind === 'ViewStmt') {
      cat.views.push(s)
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
      const params = (n.parameters ?? []).map((p: Node) => p.FunctionParameter)
      cat.functions.set(fnName(n.funcname), {
        name: fnName(n.funcname), language, body, bodyAt, parsed, stmt: s,
        args: params.map((p: Node) => ({ name: p.name ?? '', type: typeName(p.argType), typeAt: p.argType.location })),
        returns: typeName(n.returnType), returnsAt: n.returnType?.location ?? -1,
      })
    }
  }
  return cat
}
