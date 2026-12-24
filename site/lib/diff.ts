import type { Finding, SqlFile, Translation } from '@samelocks/engine/types'
import { list, name } from './words.ts'

/** The pairs that match, in order. Null when the two are too far apart to compare in a moment. */
function matches<T>(a: T[], b: T[], most = 4_000_000): [number, number][] | null {
  let s = 0, ea = a.length, eb = b.length
  while (s < ea && s < eb && a[s] === b[s]) s++
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb-- }
  const n = ea - s, m = eb - s, out: [number, number][] = Array.from({ length: s }, (_, i) => [i, i])
  if (n * m > most) return null
  const w = m + 1, len = new Uint32Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) len[i * w + j] = a[s + i] === b[s + j] ? len[(i + 1) * w + j + 1]! + 1 : Math.max(len[(i + 1) * w + j]!, len[i * w + j + 1]!)
  for (let i = 0, j = 0; i < n && j < m;) { if (a[s + i] === b[s + j]) out.push([s + i++, s + j++]); else if (len[(i + 1) * w + j]! >= len[i * w + j + 1]!) i++; else j++ }
  for (let k = 0; ea + k < a.length; k++) out.push([ea + k, eb + k])
  return out
}
const words = (s: string) => s.match(/\w+|\s+|[^\w\s]/g) ?? []
type Marks = [from: number, to: number][]
export interface Side { text: string; marks: Marks }
/** Marks the words that differ between two versions of one line. */
function markWords(a: string, b: string): [Marks, Marks] {
  const x = words(a), y = words(b), same = matches(x, y, 250_000) ?? [], left = new Set(same.map(([i]) => i)), right = new Set(same.map(([, j]) => j))
  const marks = (parts: string[], kept: Set<number>) => {
    const out: Marks = []
    let at = 0
    parts.forEach((part, i) => { const last = out.at(-1); if (!kept.has(i)) { if (last && last[1] === at) last[1] += part.length; else out.push([at, at + part.length]) } at += part.length })
    return out.filter(([from, to]) => parts.join('').slice(from, to).trim())
  }
  return [marks(x, left), marks(y, right)]
}
export interface Hunk { why: string; before: Side; after: Side }
interface Block { a: [number, number]; b: [number, number]; why: string }

function side(lines: string[], blocks: [number, number][], marks: Map<number, Marks>): Side {
  const out: Side = { text: '', marks: [] }
  let end = -1
  for (const [from, to] of blocks) {
    if (end >= 0 && from > end) out.text += '…\n'
    for (let i = Math.max(from, end); i < to; i++) {
      for (const [x, y] of marks.get(i) ?? []) out.marks.push([out.text.length + x, out.text.length + y])
      out.text += `${lines[i]}\n`
    }
    end = Math.max(end, to)
  }
  out.text = out.text.replace(/\n$/, '')
  out.marks = out.marks.filter(([x, y]) => y <= out.text.length)
  return out
}

/** What the engine says of a statement it left alone. */
const KEPT = 'Works unchanged.'
/** Every edit to one file, grouped by its reason. */
export function compareSql(before: string, after: string, findings: Pick<Finding, 'line' | 'why' | 'status'>[]): Hunk[] {
  const a = before.replaceAll('\r\n', '\n').split('\n'), b = after.replaceAll('\r\n', '\n').split('\n'), same = matches(a, b)
  if (!same) return [{ why: 'Too much changed here to show line by line.', before: { text: before, marks: [] }, after: { text: after, marks: [] } }]
  const changed = findings.filter((f) => f.status === 'changed' && f.line > 0).sort((x, y) => x.line - y.line), all = [...findings].sort((x, y) => x.line - y.line)
  const gone = new Set<number>(), REMOVED = '[samelocks] removed'
  const why = (line: number, last: number, was: string, now: string) => {
    // A finding names the line its statement starts on, so the nearest one above explains the edit.
    const at = all.filter((f) => f.line <= line).at(-1), mine = changed.filter((f) => f.line === at?.line).map((f) => f.why)
    // What was taken out keeps its own reason, whoever has to act on it. One edit can take out several statements in a row.
    const inside = all.filter((f) => f.line >= (at?.line ?? line) && f.line <= last)
    if (now.includes(REMOVED)) for (const f of inside) gone.add(f.line)
    if (now.includes(REMOVED) || (at && gone.has(at.line)) || (was.trim() && !now.trim())) {
      const own = inside.filter((f) => f.status !== 'carried'), whys = [...new Set((own.length ? own : inside.filter((f) => f.why !== KEPT)).map((f) => f.why))]
      return whys.length ? whys.join(' ') : 'This was removed.'
    }
    if (mine.length) return [...new Set(mine)].join(' ')
    return /\(select auth\.\w+\(\)\)/i.test(now) ? 'The same rule. Postgres now looks up who is signed in once, instead of once for every row.' : 'The same meaning, written the way Amplify needs it.'
  }
  const blocks: Block[] = [], left = new Map<number, Marks>(), right = new Map<number, Marks>()
  let i = 0, j = 0
  for (const [x, y] of [...same, [a.length, b.length] as [number, number]]) {
    if (x > i || y > j) {
      if (x - i === y - j) for (let k = 0; k < x - i; k++) { const [l, r] = markWords(a[i + k]!, b[j + k]!); left.set(i + k, l); right.set(j + k, r) }
      else {
        const whole = (s: string): Marks => (s.trim() ? [[s.length - s.trimStart().length, s.trimEnd().length]] : [])
        for (let k = i; k < x; k++) left.set(k, whole(a[k]!))
        for (let k = j; k < y; k++) right.set(k, whole(b[k]!))
      }
      blocks.push({ a: [i, x], b: [j, y], why: why(Math.min(i + 1, a.length), x, a.slice(i, x).join('\n'), b.slice(j, y).join('\n')) })
    }
    i = x + 1; j = y + 1
  }
  const groups: Block[][] = []
  for (const block of blocks) { const last = groups.at(-1); if (last && last[0]!.why === block.why) last.push(block); else groups.push([block]) }
  // One line of the code around it, so an edit can be found again.
  const wider = ([from, to]: [number, number], lines: string[]): [number, number] => [from > 0 && lines[from - 1]!.trim() ? from - 1 : from, to < lines.length && lines[to]?.trim() ? to + 1 : to]
  return groups.map((g) => ({ why: g[0]!.why, before: side(a, g.map((x) => wider(x.a, a)), left), after: side(b, g.map((x) => wider(x.b, b)), right) }))
}

export interface FileChange { label: string; hunks: Hunk[]; isNew: boolean; text: string }
const short = (path: string) => path.split('/').pop()!.replace(/^\d+[_-]/, '')
/** What changed in each file, with the new access file last. */
export function compareFiles(sources: SqlFile[], translation: Pick<Translation, 'files' | 'findings' | 'openTables'>, accepted: string[] = []): FileChange[] {
  const from = [...sources].sort((a, b) => (a.path.split('/').pop()! < b.path.split('/').pop()! ? -1 : 1)), used = new Set<string>()
  const label = (path: string) => { const s = short(path), l = used.has(s) ? path.split('/').pop()! : s; used.add(l); return l }
  return translation.files.map((f, i) => {
    const old = from[i]
    if (!old || i >= from.length) {
      const none = translation.openTables.filter((t) => !accepted.includes(t))
      return { label: label(f.path), isNew: true, text: f.sql.trim(), hunks: [{ why: `This file is new. Amplify needs every permission in writing, so it lists the ones the original allowed.${none.length ? ` ${list(none.slice(0, 3).map(name))}${none.length > 3 ? ` and ${none.length - 3} more get` : none.length === 1 ? ' gets' : ' get'} none.` : ''}`, before: { text: 'No file', marks: [] }, after: { text: f.sql.trim(), marks: [] } }] }
    }
    return { label: label(f.path), isNew: false, text: f.sql, hunks: compareSql(old.sql, f.sql, translation.findings.filter((x) => x.file === old.path)) }
  })
}
