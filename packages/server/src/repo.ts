import { createGunzip } from 'node:zlib'
import { Readable } from 'node:stream'
import { Refused, picker, type Picked, type TextFile } from '@samelocks/engine/pick'
import { budget } from './budget.ts'
import type { Rpc } from './store.ts'
import { Refusal, handler, json, limiter } from './http.ts'

export interface RepoFiles extends Picked { repo: string; commit: string | null }
/** Thrown by `onCommit` to stop a download whose result is already known. */
export class Known extends Error {}
/** The picker does not know about web answers, so its reasons get a status here. */
export const refusal = (e: unknown) => (e instanceof Refused ? new Refusal(e.code === 'too_large' ? 413 : 422, e.code, e.message.replace('This project is too large', 'This repo is too large')) : e)

const LIMIT = { download: 40e6, unpacked: 300e6, ms: 20_000 }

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
export async function* untar(stream: AsyncIterable<Uint8Array>, want: (path: string, size: number) => boolean, onCommit?: (sha: string) => void | Promise<void>): AsyncGenerator<TextFile> {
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
        else if (entry.type === 'g') { const sha = /comment=([0-9a-f]{40})/.exec(text)?.[1]; if (sha) await onCommit?.(sha) }
        else yield { path: entry.path, text }
      }
      entry = null
    }
  }
}

const tooSlow = () => new Refusal(504, 'too_slow', 'This repo took too long to download.')
export async function fetchRepo(input: string, get: typeof fetch = fetch, onCommit?: (sha: string) => void | Promise<void>): Promise<RepoFiles> {
  const { owner, name, ref } = parseUrl(input), signal = AbortSignal.timeout(LIMIT.ms)
  let res: Response
  // Only this host is ever contacted, and a redirect to another one is refused.
  try { res = await get(`https://codeload.github.com/${owner}/${name}/tar.gz/${ref.split('/').map(encodeURIComponent).join('/')}`, { redirect: 'error', signal, headers: { 'user-agent': 'repo-reader' } }) }
  // For a very large repo, GitHub says nothing until it has packed all of it. Then our own limit ends the wait, and GitHub is not down.
  catch { throw signal.aborted ? tooSlow() : new Refusal(502, 'github_down', 'GitHub did not answer. Try again, or use a sample.') }
  if (res.status === 404) throw new Refusal(404, 'not_found', 'That repo is private or does not exist. Only public repos work here.')
  if (!res.ok || !res.body) throw new Refusal(502, 'github_down', 'GitHub did not answer. Try again, or use a sample.')

  const tooLarge = () => new Refusal(413, 'too_large', 'This repo is too large to read here.')
  let down = 0, commit: string | null = null
  const picked = picker()
  async function* capped(body: AsyncIterable<Uint8Array>) { for await (const c of body) { down += c.length; if (down > LIMIT.download) throw tooLarge(); yield c } }
  const source = Readable.from(capped(res.body as unknown as AsyncIterable<Uint8Array>))
  try {
    const gunzip = createGunzip()
    source.on('error', (e) => gunzip.destroy(e))
    for await (const f of untar(source.pipe(gunzip), picked.want, async (sha) => { commit = sha; await onCommit?.(sha) })) picked.add(f)
  } catch (e) {
    if (e instanceof Refusal || e instanceof Known) throw e
    if (e instanceof Refused) throw refusal(e)
    throw signal.aborted ? tooSlow() : new Refusal(502, 'unreadable', 'GitHub sent something we could not read.')
  }
  finally { source.destroy() }
  try { return { repo: `${owner}/${name}`, commit, ...picked.done() } } catch (e) { throw refusal(e) }
}

const slow = limiter(10, 60_000)
const read = async (req: Request) => {
  const url = new URL(req.url).searchParams.get('url')
  if (!url) throw new Refusal(400, 'bad_url', 'Paste the address of a public GitHub repo.')
  return json(await fetchRepo(url), 200, { 'cache-control': 'public, max-age=60, s-maxage=600' })
}
/** GET /api/repo?url=github.com/owner/name */
export const repoRoute = handler(async (req) => { slow(req); return read(req) })

/**
 * The same, inside a daily budget of processor time, because unpacking large repos
 * costs time too. Use this one on the deployed site. If our database is down it
 * still works, with a limit for each server instead.
 */
export function repoRouteWithin(rpc: Rpc, dailyMs = 50_000) {
  const spend = reading(rpc, dailyMs)
  return handler(async (req) => { slow(req); return spend(() => read(req)) })
}
/** The daily budget for reading, shared by repos and databases. */
export function reading(rpc: Rpc, dailyMs = 50_000) {
  const everyone = limiter(20, 60_000)
  return budget(async (name, args) => { try { return await rpc(name, args) } catch (e) { console.error(e); everyone(new Request('http://all')); return 0 } }, 'repo', 5000, dailyMs)
}
