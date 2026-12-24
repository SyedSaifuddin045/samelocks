import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import { LIVE_QUERY, readLive, type LiveKind } from '@samelocks/engine/live'
import type { SqlFile } from '@samelocks/engine/types'
import pg from 'pg'
import { Refusal, handler, json, limiter, readBody } from './http.ts'

/** What a database looks like from outside: its structure, and nothing anyone stored in it. */
export interface DatabaseFiles { kind: LiveKind; name: string; tables: number; files: SqlFile[] }
interface Link { user: string; password: string; host: string; port: number; database: string }
interface Tools {
  /** Finds the address of a host. Tests replace it. */
  find?: (host: string) => Promise<{ address: string }[]>
  /** Lets a test reach a database on its own computer. The site never sets it. */
  anywhere?: boolean
}

// Our server must never be a way into a network the visitor could not reach alone.
const inside = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) inside.addSubnet(net, bits)
/** Only ordinary public addresses. In IPv6 those all start with 2 or 3, and a few of them only wrap an IPv4 address. */
export function isPublic(ip: string): boolean {
  if (isIP(ip) === 4) return !inside.check(ip)
  return isIP(ip) === 6 && /^[23][0-9a-f]{3}:/i.test(ip) && !/^(2001:0{0,4}:|2001:db8:|2002:)/i.test(ip)
}

/** Reads a link by hand, because people paste passwords with characters that a web address may not hold. */
export function parseLink(input: string): Link {
  const bad = (code: string, message: string) => new Refusal(400, code, message)
  const s = input.trim().replace(/^(psql\s+)?["']?|["']$/g, ''), m = /^postgres(?:ql)?:\/\/(.*)$/is.exec(s)
  if (!m) throw /^(mysql|mariadb|sqlserver|mssql|mongodb(\+srv)?|jdbc:\w+):/i.test(s) ? bad('other_database', 'Only Postgres databases can be checked here.') : bad('bad_link', 'That is not a database link. It should start with postgresql://')
  const rest = m[1]!, at = rest.lastIndexOf('@'), who = rest.slice(0, at), colon = who.indexOf(':')
  const where = /^(\[[0-9a-f:]+\]|[\w.-]+)(?::(\d{1,5}))?(?:\/([^?#]*))?(?:[?#].*)?$/i.exec(rest.slice(at + 1))
  if (at < 1 || colon < 1 || !where) throw bad('bad_link', 'Part of that link is missing. It needs a user, a password and an address.')
  const plain = (t: string) => { try { return decodeURIComponent(t) } catch { return t } }
  const password = plain(who.slice(colon + 1)), port = Number(where[2] ?? 5432)
  if (!password || /^\[.*\]$|^<.*>$|^\*+$/.test(password)) throw bad('no_password', 'The link still has a blank where your password goes.')
  if (port < 1024 || port > 65535) throw bad('bad_link', 'That port is not one a database uses.')
  return { user: plain(who.slice(0, colon)), password, host: where[1]!.replace(/^\[|\]$/g, ''), port, database: plain(where[3] || 'postgres') }
}

/** Says what went wrong without repeating anything that was in the link. */
function explain(e: unknown): Refusal {
  const { code = '', message = '' } = (e ?? {}) as { code?: string; message?: string }
  if (code === '28P01' || code === '28000' || /password authentication|SASL|tenant or user not found/i.test(message)) return new Refusal(422, 'wrong_password', 'The database did not accept that user and password.')
  if (code === '3D000') return new Refusal(422, 'bad_link', 'There is no database with that name on that server.')
  if (/does not support SSL/i.test(message)) return new Refusal(422, 'not_encrypted', 'That database does not accept encrypted connections, so we did not send your password.')
  if (code === '57014' || /timeout/i.test(message) || code === 'ETIMEDOUT') return new Refusal(504, 'no_answer', 'The database did not answer in time.')
  return new Refusal(502, 'no_answer', 'We could not reach that database.')
}

/** Connects once, reads the structure, and hangs up. Nothing is written, there or here. */
export async function readDatabase(input: string, { find = (host) => lookup(host, { all: true }), anywhere = false }: Tools = {}): Promise<DatabaseFiles> {
  const link = parseLink(input)
  const found = isIP(link.host) ? [{ address: link.host }] : await find(link.host).catch(() => [])
  if (!found.length) throw new Refusal(422, 'no_host', 'There is no database at that address.')
  if (!anywhere && !found.every((f) => isPublic(f.address))) throw new Refusal(422, 'private_host', 'That address is on a private network or your own computer, so our server cannot reach it.')
  const four = found.find((f) => isIP(f.address) === 4)
  if (!four && !anywhere) throw new Refusal(422, 'ipv6_only', 'That link only works over IPv6, which our server cannot use.')
  // The address that was checked is the one we connect to, so a name cannot point somewhere else a moment later.
  // Hosts sign their own certificates, so this encrypts as `sslmode=require` does. It does not prove who answers.
  const db = new pg.Client({ host: (four ?? found[0]!).address, port: link.port, user: link.user, password: link.password, database: link.database, ssl: { rejectUnauthorized: false, ...(!isIP(link.host) && { servername: link.host }) }, connectionTimeoutMillis: 8000, query_timeout: 10_000, application_name: 'samelocks' })
  // A connection that breaks later must not bring the server down.
  db.on('error', () => {})
  let answer: string
  try {
    await db.connect()
    await db.query('begin transaction read only')
    await db.query('set local statement_timeout = 9000')
    answer = ((await db.query(LIVE_QUERY)).rows[0] as { copy_this: string }).copy_this
  } catch (e) { throw explain(e) } finally { void db.end().catch(() => {}) }
  const live = readLive(answer)
  if (!live) throw new Refusal(413, 'too_large', 'This database is too large to read here.')
  if (!live.tables) throw new Refusal(422, 'no_tables', 'We connected, but that database has no tables of its own.')
  return { ...live, name: 'Your database' }
}

const slow = limiter(6, 60_000)
/** POST /api/database {"link": "postgresql://…"}. The link is used once. It is never stored, logged or sent back. */
export const databaseRoute = (tools: Tools = {}, within: <T>(req: Request, job: () => Promise<T>) => Promise<T> = (_, job) => job()) => handler(async (req) => {
  slow(req)
  // A form on another site cannot send this type, so it cannot use a visitor to do it.
  if (!/^application\/json\b/i.test(req.headers.get('content-type') ?? '')) throw new Refusal(415, 'bad_link', 'Send the link as JSON.')
  const body = await readBody(req.body, 4096, () => new Refusal(413, 'bad_link', 'That link is too long.'))
  let link: unknown
  try { link = (JSON.parse(new TextDecoder().decode(body)) as { link?: unknown })?.link } catch { /* Handled below. */ }
  if (typeof link !== 'string' || !link.trim()) throw new Refusal(400, 'bad_link', 'Paste the link to your database.')
  const given = link
  return json(await within(req, () => readDatabase(given, tools)))
})
