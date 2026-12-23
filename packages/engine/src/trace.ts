import type { Catalog, Fn } from './catalog.ts'
import { fnName, names, parseSnippet, relName, typeName, type Node } from './sql.ts'

/**
 * Finds every place that holds a user ID.
 *
 * Supabase user IDs are `uuid`; Amplify's are `text`. Changing only the obvious
 * columns breaks every rule that compares them, so we group values that must
 * share a type (foreign keys, comparisons, arguments, inserts) and convert each
 * group that touches the signed-in user.
 */
const UID = 'uid'
interface Scope { tables: { alias: string; table: string }[]; fn?: Fn; newRow?: string }
export interface Cast { value: string; typeAt: number; file: string }
export interface UidCall { at: number; file: string; wrapped: boolean; inPolicy: boolean }

export class Tracer {
  private parent = new Map<string, string>()
  casts: Cast[] = []
  uidCalls: UidCall[] = []
  /** Function bodies we could not follow, by function name. */
  opaque = new Set<string>()
  private file = ''
  private inPolicy = false

  private cat: Catalog
  constructor(cat: Catalog) { this.cat = cat }

  private find(a: string): string {
    let p = this.parent.get(a) ?? a
    while (p !== (this.parent.get(p) ?? p)) p = this.parent.get(p)!
    this.parent.set(a, p)
    return p
  }
  private join(a?: string, b?: string) { if (a && b) this.parent.set(this.find(a), this.find(b)) }
  isUserId = (value: string) => this.find(value) === this.find(UID)
  /** The table column an argument is compared with or stored in, when there is one. */
  columnFor(arg: string): string | null {
    const root = this.find(arg)
    for (const t of this.cat.tables.values()) for (const c of t.columns.values()) if (this.find(`c:${t.name}.${c.name}`) === root) return `${t.name}.${c.name}`
    return null
  }
  isUserColumn = (table: string, column: string) => this.isUserId(`c:${table}.${column}`)
  markColumn(table: string, column: string) { this.join(`c:${table}.${column}`, UID) }

  async run(): Promise<this> {
    const { cat } = this
    for (const fk of cat.fks) {
      if (fk.toTable === 'auth.users') this.markColumn(fk.table, fk.column)
      else {
        const to = fk.toColumn ?? cat.tables.get(fk.toTable)?.pk[0]
        if (to) this.join(`c:${fk.table}.${fk.column}`, `c:${fk.toTable}.${to}`)
      }
    }
    for (const t of cat.tables.values()) {
      this.file = t.stmt.file
      for (const e of t.stmt.node.tableElts ?? []) for (const { Constraint: c } of e.ColumnDef?.constraints ?? [])
        if (c?.contype === 'CONSTR_DEFAULT') this.join(this.visit(c.raw_expr, []), `c:${t.name}.${e.ColumnDef.colname}`)
    }
    for (const p of cat.policies) {
      this.file = p.stmt.file; this.inPolicy = true
      const scope: Scope[] = [{ tables: [{ alias: p.table, table: p.table }] }]
      this.visit(p.stmt.node.qual, scope); this.visit(p.stmt.node.with_check, scope)
    }
    this.inPolicy = false
    for (const v of cat.views) { this.file = v.file; this.visit(v.node.query, []) }
    for (const f of cat.functions.values()) await this.visitFunction(f)
    return this
  }

  private async visitFunction(f: Fn) {
    this.file = f.stmt.file
    const scope: Scope[] = [{ tables: [], fn: f, newRow: this.cat.triggers.find((t) => t.fn === f.name)?.table }]
    if (f.parsed) {
      let last: string | undefined
      for (const n of f.parsed) last = this.visit(n, scope)
      return this.join(last, `r:${f.name}`)
    }
    // PL/pgSQL has no parser here. Its inserts are ordinary SQL, so follow those and say so about the rest.
    for (const m of f.body.matchAll(/\binsert\s+into\b[^;]*/gi)) {
      const parsed = f.bodyAt >= 0 ? await parseSnippet(m[0], f.bodyAt + m.index).catch(() => null) : null
      if (parsed) parsed.forEach((n) => this.visit(n, scope)); else this.opaque.add(f.name)
    }
    if (/\buuid\b/i.test(f.body) || (/auth\.uid/i.test(f.body) && f.args.some((a) => a.type === 'uuid'))) this.opaque.add(f.name)
  }

  private column(fields: string[], scopes: Scope[]): string | undefined {
    const col = fields.at(-1)!
    const qualifier = fields.length > 1 ? fields.at(-2) : undefined
    for (const s of [...scopes].reverse()) {
      if (qualifier) {
        if (qualifier === 'new' || qualifier === 'old') { if (s.newRow) return s.newRow === 'auth.users' ? (col === 'id' ? UID : undefined) : `c:${s.newRow}.${col}` }
        const hit = s.tables.find((t) => t.alias === qualifier || t.table === qualifier)
        if (hit) return `c:${hit.table}.${col}`
        if (s.fn?.name === qualifier) return this.arg(s.fn, col)
      } else {
        const hit = s.tables.find((t) => this.cat.tables.get(t.table)?.columns.has(col))
        if (hit) return `c:${hit.table}.${col}`
        if (s.fn) return this.arg(s.fn, col)
      }
    }
  }
  private arg(f: Fn, name: string) { const i = f.args.findIndex((a) => a.name === name); return i < 0 ? undefined : `a:${f.name}.${i}` }

  private from(node: Node, out: Scope['tables']) {
    if (!node) return
    if (Array.isArray(node)) return node.forEach((n) => this.from(n, out))
    if (node.RangeVar) out.push({ alias: node.RangeVar.alias?.aliasname ?? node.RangeVar.relname, table: relName(node.RangeVar) })
    if (node.JoinExpr) { this.from(node.JoinExpr.larg, out); this.from(node.JoinExpr.rarg, out) }
  }

  /** Walks an expression or statement. Returns the value it stands for, when that is a single one. */
  private visit(node: Node, scopes: Scope[], wrapped = false): string | undefined {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach((n) => this.visit(n, scopes)); return }
    const entry = Object.entries(node)[0]
    if (!entry) return
    const [kind, n] = entry as [string, Node]
    switch (kind) {
      case 'ColumnRef': return this.column(names(n.fields), scopes)
      case 'ParamRef': { const f = scopes.findLast((s) => s.fn)?.fn; return f ? `a:${f.name}.${n.number - 1}` : undefined }
      case 'FuncCall': {
        const name = fnName(n.funcname)
        const args = (n.args ?? []).map((a: Node) => this.visit(a, scopes))
        if (name === 'auth.uid') { this.uidCalls.push({ at: n.location, file: this.file, wrapped, inPolicy: this.inPolicy }); return UID }
        if (!this.cat.functions.has(name)) return
        args.forEach((a: string | undefined, i: number) => this.join(a, `a:${name}.${i}`))
        return `r:${name}`
      }
      case 'TypeCast': {
        const value = this.visit(n.arg, scopes)
        if (typeName(n.typeName) !== 'uuid') return typeName(n.typeName) === 'text' ? undefined : value
        // A bare literal takes its identity from whatever it is compared with.
        const id = value ?? (n.arg?.A_Const ? `l:${this.file}:${n.location}` : undefined)
        if (id) this.casts.push({ value: id, typeAt: n.typeName.location, file: this.file })
        return id
      }
      case 'A_Expr': {
        const l = this.visit(n.lexpr, scopes), op = names(n.name).at(-1)
        const right = n.rexpr?.List?.items ?? [n.rexpr]
        for (const r of right) { const v = this.visit(r, scopes); if (['=', '<>', '!='].includes(op!)) this.join(l, v) }
        return
      }
      case 'A_ArrayExpr': { const v = (n.elements ?? []).map((e: Node) => this.visit(e, scopes)); v.forEach((x: string) => this.join(v[0], x)); return v[0] }
      case 'CoalesceExpr': { const v = n.args.map((a: Node) => this.visit(a, scopes)); v.forEach((x: string) => this.join(v[0], x)); return v[0] }
      case 'SubLink': {
        const v = this.visit(n.subselect, scopes)
        if (n.testexpr) this.join(this.visit(n.testexpr, scopes), v)
        return n.subLinkType === 'EXPR_SUBLINK' || n.subLinkType === 'ARRAY_SUBLINK' ? v : undefined
      }
      case 'SelectStmt': {
        const inner = [...scopes, { tables: [] as Scope['tables'] }]
        this.from(n.fromClause, inner.at(-1)!.tables)
        const targets = (n.targetList ?? []).map((t: Node) => this.visit(t.ResTarget.val, inner, !n.fromClause))
        for (const k of ['fromClause', 'whereClause', 'groupClause', 'havingClause', 'sortClause', 'larg', 'rarg', 'withClause']) this.visit(n[k]?.op ? { SelectStmt: n[k] } : n[k], inner)
        return targets.length === 1 ? targets[0] : undefined
      }
      case 'InsertStmt': {
        const table = relName(n.relation), cols = (n.cols ?? []).map((c: Node) => c.ResTarget.name)
        const inner = [...scopes, { tables: [] as Scope['tables'] }]
        const select = n.selectStmt?.SelectStmt
        this.from(select?.fromClause, inner.at(-1)!.tables)
        const rows: Node[][] = select?.valuesLists?.map((v: Node) => v.List.items) ?? [(select?.targetList ?? []).map((t: Node) => t.ResTarget.val)]
        for (const row of rows) row.forEach((v, i) => this.join(this.visit(v, inner), cols[i] && `c:${table}.${cols[i]}`))
        this.visit(select?.whereClause, inner)
        return
      }
      case 'UpdateStmt': case 'DeleteStmt': {
        const table = relName(n.relation)
        const inner = [...scopes, { tables: [{ alias: n.relation.alias?.aliasname ?? n.relation.relname, table }] }]
        this.from(n.fromClause ?? n.usingClause, inner.at(-1)!.tables)
        for (const t of n.targetList ?? []) this.join(this.visit(t.ResTarget.val, inner), `c:${table}.${t.ResTarget.name}`)
        this.visit(n.whereClause, inner)
        return
      }
      default:
        for (const v of Object.values(n && typeof n === 'object' ? n : {})) if (v && typeof v === 'object') Array.isArray(v) ? v.forEach((x) => this.visit(x, scopes)) : this.visit(v, scopes)
    }
  }
}
