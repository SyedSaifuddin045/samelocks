import { readLive, type LiveDatabase } from '@samelocks/engine/live'
import { Failed, TROUBLE, type RepoTrouble, type Trouble } from './trouble.ts'

/** Catches the usual mix-ups here, so that nothing is sent for them. Null when the link can be tried. */
export function linkTrouble(typed: string): Trouble | null {
  const s = typed.trim().replace(/^(psql\s+)?["']?/, '')
  if (!s) return { ...TROUBLE.bad_link, what: 'Paste the link to your database.' }
  if (/^(mysql|mariadb|sqlserver|mssql|mongodb(\+srv)?|jdbc:\w+):/i.test(s) || /(^|;)\s*(server|data source)\s*=/i.test(s)) return TROUBLE.other_database
  if (/^(https?:\/\/)?([\w-]+\.supabase\.(co|com)|(www\.)?supabase\.com|(www\.)?github\.com)(\/|$)/i.test(s)) return /github\.com/i.test(s) ? { ...TROUBLE.bad_link, what: 'That is a GitHub link.', fix: 'Choose “GitHub link” above to use it.' } : TROUBLE.project_address
  if (!/^postgres(ql)?:\/\//i.test(s)) return TROUBLE.bad_link
  if (/:(\[[^\]]*\]|<[^>]*>|\*+)?@[^@]*$/.test(s)) return TROUBLE.no_password
  return null
}

/** Sends the link to our server once, which reads the structure and hangs up. Nothing here keeps it. */
export async function connect(link: string, { signal, get = fetch }: { signal?: AbortSignal; get?: typeof fetch } = {}): Promise<LiveDatabase> {
  const wrong = linkTrouble(link)
  if (wrong) throw new Failed(wrong)
  let res: Response
  // In the body and never in an address, because addresses end up in logs.
  try { res = await get('/api/database', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ link: link.trim() }), ...(signal && { signal }) }) } catch (e) { if (signal?.aborted) throw e; throw new Failed(TROUBLE.offline) }
  const body = (await res.json().catch(() => null)) as (LiveDatabase & { code?: string }) | null
  if (res.ok && body && Array.isArray(body.files)) return { kind: body.kind, files: body.files, tables: body.tables }
  const code = body?.code
  throw new Failed(code && Object.hasOwn(TROUBLE, code) ? TROUBLE[code as RepoTrouble] : TROUBLE.failed)
}

/** Reads what someone pasted: the answer to our question, or the SQL that makes their tables. */
export function readPasted(text: string): LiveDatabase {
  const live = readLive(text)
  if (live) { if (!live.tables) throw new Failed(TROUBLE.no_tables); return live }
  if (/create\s+table/i.test(text) && !/"samelocks"/.test(text)) {
    const kind = /\bauth\s*\.\s*"?(uid|users|jwt|role)\b/i.test(text) ? 'supabase' : 'postgres', name = '20260101000000_your_database.sql'
    return { kind, tables: (text.match(/create\s+table/gi) ?? []).length, files: [{ path: kind === 'supabase' ? `supabase/migrations/${name}` : `migrations/${name}`, sql: text }] }
  }
  throw new Failed(TROUBLE.not_an_answer)
}
