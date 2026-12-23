import { findFn, type Catalog, type Fn } from './catalog.ts'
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
const namesOf = (list: Node[]) => names(list)
interface Source { alias: string; table: string; /** Columns of a subquery or `unnest`, by name. */ derived?: Map<string, string | undefined> }
interface Scope { tables: Source[]; fn?: Fn; newRow?: string }
export interface Cast { value: string; typeAt: number; file: string }
export interface UidCall { at: number; file: string; wrapped: boolean; inPolicy: boolean }

/** A fixed text or true/false, also when written with a type. */
export const constant = (n: Node): string | null => (n?.TypeCast ? constant(n.TypeCast.arg) : n?.A_Const?.sval ? (n.A_Const.sval.sval ?? '') : n?.A_Const?.boolval ? String(!!n.A_Const.boolval.boolval) : null)
export const CLAIMS = 'request.jwt.claims'
/** Where a call gets its answer from, when that is a setting: `s:` and its name. Or the argument it passes on. */
export function settingCall(name: string, raw: Node[] = [], args: (string | undefined)[] = [], own = false): string | undefined {
  if (name === 'current_setting' || name === 'pg_catalog.current_setting') {
    const key = constant(raw[0])?.toLowerCase()
    return key && `s:${key.startsWith('request.jwt.claim.') ? `${CLAIMS}>${key.slice(18)}` : key}`
  }
  // Written by the host, such as Neon, unless the app has its own.
  if (!own) { const claim = { 'auth.uid': '>sub', 'auth.user_id': '>sub', 'auth.role': '>role', 'auth.email': '>email', 'auth.jwt': '', 'auth.session': '' }[name]; if (claim !== undefined) return `s:${CLAIMS}${claim}` }
  if (/^(pg_catalog\.)?(lower|upper|btrim|ltrim|rtrim|trim|string_to_array|unnest)$/.test(name)) return args[0]
}

/** The end of a statement: the next semicolon outside a string or brackets. */
function nextSemicolon(code: string, from: number): number {
  for (let i = from; i < code.length; i++) {
    if (code[i] === "'") { i = code.indexOf("'", i + 1); if (i < 0) return code.length }
    else if (code[i] === ';') return i
  }
  return code.length
}

export class Tracer {
  private parent = new Map<string, string>()
  casts: Cast[] = []
  uidCalls: UidCall[] = []
  /** Function bodies we could not follow, by function name. */
  opaque = new Set<string>()
  private file = ''
  private lastTargets: (string | undefined)[] = []
  private inPolicy = false

  private cat: Catalog
  /** With `settings`, follows `current_setting()` and login claims too, which is how plain Postgres apps say who is asking. */
  private settings: boolean
  /** Every setting seen, as `name` or `name>claim>claim`. Its value is `s:` and this. */
  found = new Set<string>()
  /** Fixed values each value is compared with. */
  private compared: [string, string][] = []
  constructor(cat: Catalog, settings = false) { this.cat = cat; this.settings = settings }
  comparedWith = (value: string) => [...new Set(this.compared.filter(([v]) => this.find(v) === this.find(value)).map(([, c]) => c))]
  same = (a: string, b: string) => this.find(a) === this.find(b)
  private setting(key: string) { this.found.add(key); return `s:${key}` }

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
  mark(value: string) { this.join(value, UID) }
  markColumn(table: string, column: string) { this.join(`c:${table}.${column}`, UID) }

  async run(): Promise<this> {
    const { cat } = this
    for (const fk of cat.fks) {
      if (fk.toTable === 'auth.users' || fk.toTable === 'auth.user') this.markColumn(fk.table, fk.column)
      else {
        const to = fk.toColumn ?? cat.tables.get(fk.toTable)?.pk[0]
        if (to) this.join(`c:${fk.table}.${fk.column}`, `c:${fk.toTable}.${to}`)
      }
    }
    for (const t of cat.tables.values()) {
      this.file = t.stmt.file
      for (const e of t.stmt.node.tableElts ?? []) for (const { Constraint: c } of e.ColumnDef?.constraints ?? [])
        if (c?.contype === 'CONSTR_CHECK') this.visit(c.raw_expr, [{ tables: [{ alias: t.name, table: t.name }] }])
        else if (c?.contype === 'CONSTR_DEFAULT') this.join(this.visit(c.raw_expr, []), `c:${t.name}.${e.ColumnDef.colname}`)
    }
    for (const p of cat.policies) {
      this.file = p.stmt.file; this.inPolicy = true
      const scope: Scope[] = [{ tables: [{ alias: p.table, table: p.table }] }]
      this.visit(p.stmt.node.qual, scope); this.visit(p.stmt.node.with_check, scope)
    }
    this.inPolicy = false
    for (const s of cat.others) {
      this.file = s.file
      const table = s.node.relation && relName(s.node.relation), scope: Scope[] = [{ tables: table ? [{ alias: table, table }] : [] }]
      if (s.kind === 'IndexStmt') { for (const p of s.node.indexParams ?? []) this.visit(p.IndexElem.expr, scope); this.visit(s.node.whereClause, scope) }
      else this.visit({ [s.kind]: s.node }, [])
    }
    for (const v of cat.views) { this.file = v.file; this.visit(v.node.query, []) }
    for (const f of [...cat.versions, ...cat.blocks]) await this.visitFunction(f)
    return this
  }

  /** `returns table (user_id uuid)`: the last select fills these in order. */
  private joinOut(f: Fn) { f.vars.filter((v) => v.out).forEach((v, i) => this.join(this.lastTargets[i], `v:${f.key}.${v.name.toLowerCase()}`)) }

  private async visitFunction(f: Fn) {
    this.file = f.stmt.file
    const scope: Scope[] = [{ tables: [], fn: f, newRow: this.cat.triggers.find((t) => t.fn === f.name && t.table !== 'auth.users') ?.table ?? this.cat.triggers.find((t) => t.fn === f.name)?.table }]
    if (f.parsed) {
      let last: string | undefined
      for (const n of f.parsed) last = this.visit(n, scope)
      this.joinOut(f)
      return this.join(last, `r:${f.key}`)
    }
    // PL/pgSQL has no parser here, but the SQL inside it does. Follow every piece, and say so when one cannot be read.
    if (f.bodyAt < 0) { this.opaque.add(f.key); return }
    const code = f.body.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    const begin = /\bbegin\b/i.exec(code)?.index ?? 0
    const cares = (t: string) => /\bauth\s*\.\s*uid\b/i.test(t) || f.args.some((a) => a.type === 'uuid' && new RegExp(`\\b${a.name || '\\$\\d'}\\b`, 'i').test(t)) || f.vars.some((v) => v.type === 'uuid' && new RegExp(`\\b${v.name}\\b`, 'i').test(t))
    const read = async (text: string, at: number, prefix = ''): Promise<Node[] | null> => {
      const parsed = await parseSnippet(prefix + text, f.bodyAt + at - prefix.length).catch(() => null)
      if (!parsed && cares(text)) this.opaque.add(f.key)
      return parsed
    }
    const value = async (text: string, at: number) => { const n = await read(text, at, 'select '); return n ? this.visit(n[0], scope) : undefined }

    for (const v of f.vars) {
      const m = new RegExp(`\\b${v.name}\\b"?\\s+(?:constant\\s+)?\\w+[^;]*?(?::=|=|\\bdefault\\b)\\s*([^;]+);`, 'i').exec(code.slice(0, begin))
      if (m) this.join(await value(m[1]!, m.index + m[0].length - 1 - m[1]!.length), `v:${f.key}.${v.name.toLowerCase()}`)
    }
    for (let at = begin + 5; at < code.length;) {
      const semi = nextSemicolon(code, at)
      let start = at + (/^\s*/.exec(code.slice(at, semi))![0].length)
      for (;;) {
        const rest = code.slice(start, semi)
        const each = /^foreach\s+(\w+)\s+in\s+array\s+([\s\S]*?)\bloop\b\s*/i.exec(rest)
        if (each) { this.join(await value(each[2]!, start + each[0].indexOf(each[2]!)), this.column([each[1]!], scope)); start += each[0].length; continue }
        const lead = /^(?:begin|else|loop|exception|declare|then)\b\s*|^(?:if|elsif|elseif|while|when)\b([\s\S]*?)\b(?:then|loop)\b\s*|^for\b[\s\S]*?\bin\b([\s\S]*?)\bloop\b\s*/i.exec(rest)
        if (!lead) break
        const inner = lead[1] ?? lead[2]
        if (inner && !/^\s*(others|\w+_\w+)\s*$/i.test(inner)) { const from = start + lead[0].indexOf(inner); lead[2] && /^\s*select\b/i.test(inner) ? (await read(inner, from))?.forEach((n) => this.visit(n, scope)) : await value(inner, from) }
        start += lead[0].length
      }
      const text = code.slice(start, semi)
      let m: RegExpExecArray | null
      if (!text.trim() || /^(end|raise|null|return\s*$|exit|continue|get|execute|open|close|fetch)\b/i.test(text)) { if (/^execute\b/i.test(text) && cares(text)) this.opaque.add(f.key) }
      else if ((m = /^return\s+(query\s+)?/i.exec(text))) {
        if (m[1]) (await read(text.slice(m[0].length), start + m[0].length))?.forEach((n) => { this.lastTargets = []; this.visit(n, scope); this.joinOut(f) })
        else if (!/^(new|old|next)\s*$/i.test(text.slice(m[0].length))) this.join(await value(text.slice(m[0].length), start + m[0].length), `r:${f.key}`)
      }
      else if ((m = /^"?([\w.]+)"?\s*(:=|=)\s*/.exec(text))) this.join(this.column(m[1]!.split('.'), scope), await value(text.slice(m[0].length), start + m[0].length))
      else (await read(text.replace(/^perform\b/i, ' select').replace(/\binto\s+strict\b/i, (x) => 'into'.padEnd(x.length)), start))?.forEach((n) => this.visit(n, scope))
      at = semi + 1
    }
  }

  private column(fields: string[], scopes: Scope[]): string | undefined {
    const col = fields.at(-1)!
    const qualifier = fields.length > 1 ? fields.at(-2) : undefined
    for (const s of [...scopes].reverse()) {
      if (qualifier) {
        if (qualifier === 'new' || qualifier === 'old') { if (s.newRow) return s.newRow === 'auth.users' ? (col === 'id' ? UID : undefined) : `c:${s.newRow}.${col}` }
        const hit = s.tables.find((t) => t.alias === qualifier || t.table === qualifier)
        if (hit) return hit.derived ? hit.derived.get(col) : `c:${hit.table}.${col}`
        if (s.fn?.name === qualifier) return this.arg(s.fn, col)
      } else {
        const hit = s.tables.find((t) => t.derived?.has(col) || (!t.derived && this.cat.tables.get(t.table)?.columns.has(col)))
        if (hit) return hit.derived ? hit.derived.get(col) : `c:${hit.table}.${col}`
        if (s.fn) return this.arg(s.fn, col)
      }
    }
  }
  private arg(f: Fn, name: string) {
    const i = f.args.findIndex((a) => a.name.toLowerCase() === name.toLowerCase())
    return i >= 0 ? `a:${f.key}.${i}` : f.vars.some((v) => v.name.toLowerCase() === name.toLowerCase()) ? `v:${f.key}.${name.toLowerCase()}` : undefined
  }

  private derive(select: Node, scopes: Scope[], names?: string[]): Map<string, string | undefined> {
    this.lastTargets = []; this.visit(select, scopes)
    const list = select?.SelectStmt?.targetList ?? [], found = this.lastTargets
    return new Map(list.map((t: Node, i: number) => [names?.[i] ?? t.ResTarget.name ?? t.ResTarget.val?.ColumnRef?.fields.at(-1)?.String?.sval ?? `?${i}`, found[i]]))
  }
  private from(node: Node, out: Scope['tables'], scopes: Scope[] = []) {
    if (!node) return
    if (Array.isArray(node)) return node.forEach((n) => this.from(n, out, scopes))
    if (node.RangeSubselect) out.push({ alias: node.RangeSubselect.alias?.aliasname ?? '', table: '', derived: this.derive(node.RangeSubselect.subquery, scopes, node.RangeSubselect.alias?.colnames && namesOf(node.RangeSubselect.alias.colnames)) })
    if (node.RangeFunction) {
      const call = node.RangeFunction.functions?.[0]?.List?.items?.[0]?.FuncCall, alias = node.RangeFunction.alias?.aliasname ?? ''
      if (call && fnName(call.funcname).endsWith('unnest')) out.push({ alias, table: '', derived: new Map([[node.RangeFunction.alias?.colnames ? namesOf(node.RangeFunction.alias.colnames)[0]! : alias, this.visit(call.args?.[0], scopes)]]) })
    }
    const cte = node.RangeVar && !node.RangeVar.schemaname && scopes.flatMap((s) => s.tables).findLast((t) => t.table === `with:${node.RangeVar.relname}`)
    if (cte) out.push({ ...cte, alias: node.RangeVar.alias?.aliasname ?? node.RangeVar.relname, table: '' })
    else if (node.RangeVar) out.push({ alias: node.RangeVar.alias?.aliasname ?? node.RangeVar.relname, table: relName(node.RangeVar) })
    if (node.JoinExpr) { this.from(node.JoinExpr.larg, out, scopes); this.from(node.JoinExpr.rarg, out, scopes) }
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
      case 'ParamRef': { const f = scopes.findLast((s) => s.fn)?.fn; return f ? `a:${f.key}.${n.number - 1}` : undefined }
      case 'FuncCall': {
        const name = fnName(n.funcname)
        const args = (n.args ?? []).map((a: Node) => this.visit(a, scopes))
        if (this.settings) { const s = settingCall(name, n.args, args, !!findFn(this.cat, name)); if (s) return s.startsWith('s:') ? this.setting(s.slice(2)) : s }
        else if (name === 'auth.uid') { this.uidCalls.push({ at: n.location, file: this.file, wrapped, inPolicy: this.inPolicy }); return UID }
        const f = findFn(this.cat, name, args.length)
        if (!f) return
        const named = (n.args ?? []).map((x: Node) => x.NamedArgExpr?.name as string | undefined)
        args.forEach((a: string | undefined, i: number) => this.join(a, `a:${f.key}.${named[i] ? f.args.findIndex((x) => x.name === named[i]) : i}`))
        return `r:${f.key}`
      }
      case 'TypeCast': {
        const value = this.visit(n.arg, scopes)
        if (this.settings) return value
        if (typeName(n.typeName) !== 'uuid') return typeName(n.typeName) === 'text' ? undefined : value
        // A literal, or an array of them, takes its identity from whatever it is compared with.
        const id = value ?? `l:${this.file}:${n.location}`
        this.casts.push({ value: id, typeAt: n.typeName.location, file: this.file })
        return id
      }
      case 'A_Expr': {
        const l = this.visit(n.lexpr, scopes), op = names(n.name).at(-1)
        const right = n.rexpr?.List?.items ?? [n.rexpr]
        for (const r of right) { const v = this.visit(r, scopes); if (['=', '<>', '!='].includes(op!)) this.join(l, v); if (this.settings) for (const [x, c] of [[l, constant(r)], [v, constant(n.lexpr)]] as const) if (x && c !== null) this.compared.push([x, c]) }
        if (this.settings && n.kind === 'AEXPR_NULLIF') return l
        if (this.settings && /^->>?$/.test(op!) && l?.startsWith('s:') && constant(n.rexpr)) return this.setting(`${l.slice(2)}>${constant(n.rexpr)}`)
        return
      }
      case 'A_ArrayExpr': { const v = (n.elements ?? []).map((e: Node) => this.visit(e, scopes)); v.forEach((x: string) => this.join(v[0], x)); return v[0] }
      case 'NamedArgExpr': return this.visit(n.arg, scopes)
      case 'CoalesceExpr': { const v = n.args.map((a: Node) => this.visit(a, scopes)); v.forEach((x: string) => this.join(v[0], x)); return v[0] }
      case 'SubLink': {
        const v = this.visit(n.subselect, scopes)
        if (n.testexpr) this.join(this.visit(n.testexpr, scopes), v)
        return n.subLinkType === 'EXPR_SUBLINK' || n.subLinkType === 'ARRAY_SUBLINK' ? v : undefined
      }
      case 'SelectStmt': {
        const inner = [...scopes, { tables: [] as Scope['tables'] }]
        for (const { CommonTableExpr: c } of n.withClause?.ctes ?? []) inner.at(-1)!.tables.push({ alias: '', table: `with:${c.ctename}`, derived: this.derive(c.ctequery, inner) })
        this.from(n.fromClause, inner.at(-1)!.tables, inner)
        const targets = (n.targetList ?? []).map((t: Node) => this.visit(t.ResTarget.val, inner, !n.fromClause))
        for (const k of ['fromClause', 'whereClause', 'groupClause', 'havingClause', 'sortClause', 'larg', 'rarg']) this.visit(n[k]?.op ? { SelectStmt: n[k] } : n[k], inner)
        this.lastTargets = targets
        // select a, b into x, y
        const fn = scopes.findLast((x) => x.fn)?.fn, into = n.intoClause?.rel?.relname
        if (fn && into && targets.length === 1) this.join(targets[0], this.arg(fn, into))
        return targets.length === 1 ? targets[0] : undefined
      }
      case 'InsertStmt': {
        const table = relName(n.relation), cols = (n.cols ?? []).map((c: Node) => c.ResTarget.name)
        const inner = [...scopes, { tables: [] as Scope['tables'] }]
        const select = n.selectStmt?.SelectStmt
        this.from(select?.fromClause, inner.at(-1)!.tables, inner)
        const rows: Node[][] = select?.valuesLists?.map((v: Node) => v.List.items) ?? [(select?.targetList ?? []).map((t: Node) => t.ResTarget.val)]
        for (const row of rows) row.forEach((v, i) => this.join(this.visit(v, inner), cols[i] && `c:${table}.${cols[i]}`))
        this.visit(select?.whereClause, inner)
        return
      }
      case 'UpdateStmt': case 'DeleteStmt': {
        const table = relName(n.relation)
        const inner = [...scopes, { tables: [{ alias: n.relation.alias?.aliasname ?? n.relation.relname, table }] }]
        this.from(n.fromClause ?? n.usingClause, inner.at(-1)!.tables, inner)
        for (const t of n.targetList ?? []) this.join(this.visit(t.ResTarget.val, inner), `c:${table}.${t.ResTarget.name}`)
        this.visit(n.whereClause, inner)
        return
      }
      default:
        for (const v of Object.values(n && typeof n === 'object' ? n : {})) if (v && typeof v === 'object') Array.isArray(v) ? v.forEach((x) => this.visit(x, scopes)) : this.visit(v, scopes)
    }
  }
}
