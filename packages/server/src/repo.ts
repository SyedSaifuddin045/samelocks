import { createGunzip } from 'node:zlib'
import { Readable } from 'node:stream'
import { Refusal, handler, json, limiter } from './http.ts'

export interface TextFile { path: string; text: string }
export interface RepoFiles { repo: string; commit: string | null; root: string; sql: { path: string; sql: string }[]; code: TextFile[]; skipped: number
  /** `samelocks.json` and the `migrations/*.sql` beside it, for `readMove()`. Null when the repo was never moved. */
  moved: TextFile[] | null
  /** The `migrations/*.sql` of an Amplify Gen 3 project, for `checkProject()`. Null when it is not one. */
  amplify: { path: string; sql: string }[] | null
  /** The SQL of any other Postgres app with row rules, for `checkPostgres()`. Only looked for when the repo is none of the above. */
  postgres: { path: string; sql: string }[] | null }

const LIMIT = { download: 40e6, unpacked: 300e6, file: 500e3, total: 4e6, files: 3000, ms: 20_000 }
const MIGRATION = /^(.*?)supabase\/migrations\/[^/]+\.sql$/
const SAVED = /(^|\/)samelocks\.json$/, CONFIG = /(^|\/)amplify\.jsonc$/, ANY_MIGRATION = /(^|\/)migrations\/[^/]+\.sql$/
const SQL = /\.sql$/i, NOT_SCHEMA = /(^|\/)(seeds?|fixtures?|tests?|__tests__|examples?|samples?|docs?|queries)\/|\.down\.sql$|(^|\/)(seed|down|rollback|undo)[\w.-]*\.sql$/i
const LOCKS = /row\s+level\s+security/i, NAME = '(?:"?(\\w+)"?\\.)?"?(\\w+)"?'
const CODE = /(\.[cm]?[jt]sx?|\.vue|\.svelte|(^|\/)package\.json)$/
const NEVER = /(^|\/)(node_modules|dist|build|\.next|\.git|coverage|vendor)\/|\.min\.js$|(^|\/)\.env/

export function parseUrl(input: string): { owner: string; name: string; ref: string } {
  let u: URL
  try { u = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`) } catch { throw new Refusal(400, 'bad_url', 'That is not a web address.') }
  const [owner, repo, kind, ...rest] = u.pathname.split('/').filter(Boolean), name = repo?.replace(/\.git$/, '')
  if (!/^(www\.)?github\.com$/i.test(u.hostname) || !owner || !name || !/^[\w-]{1,39}$/.test(owner) || !/^[\w.-]{1,100}$/.test(name) || /^\.+$/.test(name)) throw new Refusal(400, 'bad_url', 'Paste the address of a public GitHub repo, like github.com/someone/their-app.')
  const ref = kind === 'tree' && rest.length ? decodeURIComponent(rest.join('/')) : 'HEAD'
  if (!/^[\w./-]{1,200}$/.test(ref) || ref.includes('..')) throw new Refusal(400, 'bad_url', 'That branch name is not supported.')
  return { owner, name, ref }
}

/** Reads a tar stream, keeping only files `want` accepts. Nothing is written to disk or run. */
export async function* untar(stream: AsyncIterable<Uint8Array>, want: (path: string, size: number) => boolean, onCommit?: (sha: string) => void): AsyncGenerator<TextFile> {
  let buf = Buffer.alloc(0), read = 0, longPath: string | null = null
  let entry: { path: string; size: number; left: number; pad: number; type: string; keep: Buffer[] | null } | null = null
  const str = (h: Buffer, a: number, b: number) => { const s = h.subarray(a, b), z = s.indexOf(0); return s.subarray(0, z < 0 ? undefined : z).toString('utf8') }
  for await (const chunk of stream) {
    read += chunk.length
    if (read > LIMIT.unpacked) throw new Refusal(413, 'too_large', 'This repo is too large to read here.')
    buf = buf.length ? Buffer.concat([buf, chunk]) : Buffer.from(chunk)
    for (;;) {
      if (!entry) {
        if (buf.length < 512) break
        const h = buf.subarray(0, 512); buf = buf.subarray(512)
        if (h[0] === 0) continue
        const size = parseInt(str(h, 124, 136).trim(), 8) || 0, type = String.fromCharCode(h[156] || 48), prefix = str(h, 345, 500)
        const full: string = longPath ?? (prefix ? `${prefix}/${str(h, 0, 100)}` : str(h, 0, 100)), path = full.split('/').slice(1).join('/')
        const meta = type === 'x' || type === 'g' || type === 'L'
        if (!meta) longPath = null
        entry = { path, size, left: size, pad: (512 - (size % 512)) % 512, type, keep: (meta && size < 65536) || (type === '0' && want(path, size)) ? [] : null }
      }
      const take = Math.min(entry.left, buf.length)
      if (take) { entry.keep?.push(Buffer.from(buf.subarray(0, take))); buf = buf.subarray(take); entry.left -= take }
      if (entry.left || buf.length < entry.pad) break
      buf = buf.subarray(entry.pad)
      if (entry.keep) {
        const text = Buffer.concat(entry.keep).toString('utf8')
        if (entry.type === 'L') longPath = text.replace(/\0+$/, '')
        else if (entry.type === 'x') longPath = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(text)?.[1] ?? null
        else if (entry.type === 'g') { const sha = /comment=([0-9a-f]{40})/.exec(text)?.[1]; if (sha) onCommit?.(sha) }
        else yield { path: entry.path, text }
      }
      entry = null
    }
  }
}

/**
 * Picks the folder that holds a Postgres app's schema: the one with the most row
 * rules, or the nearest one above it that also makes the tables those rules are for.
 */
export function findPostgres(all: TextFile[]): string | null {
  const dir = (p: string) => p.slice(0, p.lastIndexOf('/') + 1), count = new Map<string, number>()
  for (const f of all) if (LOCKS.test(f.text)) count.set(dir(f.path), (count.get(dir(f.path)) ?? 0) + 1)
  const start = [...count].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1))[0]?.[0]
  if (start === undefined) return null
  const found = (text: string, before: string) => [...text.matchAll(new RegExp(before + NAME, 'gi'))].map((m) => m[2]!.toLowerCase())
  for (let at = start; ; at = dir(at.slice(0, -1))) {
    const text = all.filter((f) => f.path.startsWith(at)).map((f) => f.text).join('\n'), made = new Set(found(text, 'create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?'))
    if (found(text, 'create\\s+policy\\s+(?:"[^"]+"|\\w+)\\s+on\\s+').every((t) => made.has(t))) return at
    if (!at) return start
  }
}

export async function fetchRepo(input: string, get: typeof fetch = fetch): Promise<RepoFiles> {
  const { owner, name, ref } = parseUrl(input), signal = AbortSignal.timeout(LIMIT.ms)
  let res: Response
  // Only this host is ever contacted, and a redirect to another one is refused.
  try { res = await get(`https://codeload.github.com/${owner}/${name}/tar.gz/${ref.split('/').map(encodeURIComponent).join('/')}`, { redirect: 'error', signal, headers: { 'user-agent': 'repo-reader' } }) }
  catch { throw new Refusal(502, 'github_down', 'GitHub did not answer. Try again, or use a sample.') }
  if (res.status === 404) throw new Refusal(404, 'not_found', 'That repo is private or does not exist. Only public repos work here.')
  if (!res.ok || !res.body) throw new Refusal(502, 'github_down', 'GitHub did not answer. Try again, or use a sample.')

  const tooLarge = () => new Refusal(413, 'too_large', 'This repo is too large to read here.')
  let down = 0, total = 0, skipped = 0, commit: string | null = null
  const files: TextFile[] = [], beside: TextFile[] = [], loose: TextFile[] = [], left: string[] = []
  let extra = 0, other = 0
  async function* capped(body: AsyncIterable<Uint8Array>) { for await (const c of body) { down += c.length; if (down > LIMIT.download) throw tooLarge(); yield c } }
  const want = (path: string, size: number) => {
    if (NEVER.test(path)) return false
    if (!MIGRATION.test(path) && !CODE.test(path)) {
      // Many repos have a migrations folder that is not ours. Until samelocks.json or amplify.jsonc is found, it must not count against the limits.
      if (!SAVED.test(path) && !CONFIG.test(path) && !ANY_MIGRATION.test(path)) {
        if (!SQL.test(path) || NOT_SCHEMA.test(path)) return false
        // Data dumps can be huge. They have a limit of their own, so they never crowd out the files above.
        if (size > LIMIT.file || other + size > LIMIT.total) { left.push(path); return false }
        other += size; return true
      }
      if (size > LIMIT.file || extra + size > LIMIT.total) { left.push(path); return false }
      extra += size; return true
    }
    if (size > LIMIT.file) { skipped++; return false }
    return true
  }
  try {
    const source = Readable.from(capped(res.body as unknown as AsyncIterable<Uint8Array>)), gunzip = createGunzip()
    source.on('error', (e) => gunzip.destroy(e))
    for await (const f of untar(source.pipe(gunzip), want, (sha) => (commit = sha))) {
      if (!MIGRATION.test(f.path) && !CODE.test(f.path)) { (SAVED.test(f.path) || CONFIG.test(f.path) || ANY_MIGRATION.test(f.path) ? beside : loose).push(f); continue }
      total += Buffer.byteLength(f.text)
      if (total > LIMIT.total || files.length >= LIMIT.files) throw tooLarge()
      files.push(f)
    }
  } catch (e) {
    if (e instanceof Refusal) throw e
    throw signal.aborted ? new Refusal(504, 'too_slow', 'This repo took too long to download.') : new Refusal(502, 'unreadable', 'GitHub sent something we could not read.')
  }
  const seen = [...beside.map((f) => f.path), ...left]
  const holding = (file: RegExp, name: string) => seen.filter((p) => file.test(p)).map((p) => p.slice(0, -name.length)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1))
  const inProject = (dir: string) => (p: string) => p.startsWith(dir) && /^migrations\/[^/]+\.sql$/.test(p.slice(dir.length))
  const homes = holding(SAVED, 'samelocks.json'), configs = holding(CONFIG, 'amplify.jsonc'), projects = configs.filter((d) => seen.some(inProject(d)))
  const roots = files.map((f) => MIGRATION.exec(f.path)?.[1]).filter((r): r is string => r !== undefined)
  if (!roots.length && !homes.length && configs.length && !projects.length) throw new Refusal(422, 'no_database', 'This Amplify project has no migrations, so it has no database rules to check.')
  if (!roots.length && !homes.length && !projects.length) {
    const all = [...beside, ...loose].filter((f) => SQL.test(f.path) && !NOT_SCHEMA.test(f.path)), at = findPostgres(all), text = all.map((f) => f.text).join('\n')
    // The original of a Supabase app belongs in its migrations folder, and the message below says how to get it there.
    const mine = at === null ? [] : all.filter((f) => f.path.startsWith(at))
    if (at !== null && !mine.some((f) => /\bauth\s*\.\s*"?users\b/i.test(f.text))) {
      if (left.some((p) => SQL.test(p) && p.startsWith(at) && !NOT_SCHEMA.test(p))) throw tooLarge()
      return { repo: `${owner}/${name}`, commit, root: at, sql: [], code: files, skipped, moved: null, amplify: null, postgres: mine.map((f) => ({ path: f.path.slice(at.length), sql: f.text })) }
    }
    if (at === null && /\bauto_increment\b|\bengine\s*=\s*\w+/i.test(text)) throw new Refusal(422, 'not_postgres', 'This app uses a database such as MySQL, which has no row rules. Its own code decides who gets in, and we cannot check that.')
    if (at === null && /\bcreate\s+table\b/i.test(text)) throw new Refusal(422, 'no_rules', "This database has no row rules, so the app's own code decides who gets in. We test rules inside the database and cannot check that code.")
  }
  if (!roots.length && !homes.length && !projects.length) throw new Refusal(422, 'no_migrations', 'This app\'s database rules are not in the repo. Run "supabase db pull" in the project, commit the supabase/migrations folder, and try again.')
  // In a repo with several apps, take the one with the most migrations.
  const root = [...new Set(roots)].sort((a, b) => roots.filter((r) => r === b).length - roots.filter((r) => r === a).length || a.length - b.length)[0] ?? homes[0] ?? projects[0]!
  const home = homes.includes(root) ? root : homes[0], project = projects.includes(root) ? root : projects[0]
  const inHome = (p: string) => home !== undefined && p.startsWith(home) && /^(samelocks\.json|migrations\/[^/]+\.sql)$/.test(p.slice(home.length))
  // A missing file would look like one the owner deleted, so say what really happened.
  if (left.some(inHome) || (project !== undefined && left.some(inProject(project)))) throw tooLarge()
  const amplify = project === undefined ? null : beside.filter((f) => inProject(project)(f.path)).map((f) => ({ path: f.path.slice(project.length), sql: f.text }))
  const moved = home === undefined ? null : beside.filter((f) => inHome(f.path)).map((f) => ({ path: f.path.slice(home.length), text: f.text }))
  const mine = files.filter((f) => f.path.startsWith(root)).map((f) => ({ path: f.path.slice(root.length), text: f.text }))
  const isSql = (f: TextFile) => /^supabase\/migrations\/[^/]+\.sql$/.test(f.path)
  return { repo: `${owner}/${name}`, commit, root, sql: mine.filter(isSql).map((f) => ({ path: f.path, sql: f.text })), code: mine.filter((f) => !isSql(f)), skipped, moved, amplify, postgres: null }
}

const slow = limiter(10, 60_000)
/** GET /api/repo?url=github.com/owner/name */
export const repoRoute = handler(async (req) => {
  slow(req)
  const url = new URL(req.url).searchParams.get('url')
  if (!url) throw new Refusal(400, 'bad_url', 'Paste the address of a public GitHub repo.')
  return json(await fetchRepo(url), 200, { 'cache-control': 'public, max-age=60, s-maxage=600' })
})
