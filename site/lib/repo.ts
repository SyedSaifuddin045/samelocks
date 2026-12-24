import type { RepoFiles } from '@samelocks/server'
import { Failed, TROUBLE, fromServer } from './trouble.ts'

export type Route = 'ask' | 'moved' | 'supabase' | 'amplify' | 'postgres'
/** One repo can hold more than one kind of project. This is the order that DESIGN.md sets. */
export function choose(r: Pick<RepoFiles, 'moved' | 'sql' | 'amplify' | 'postgres'>): Route | null {
  if (r.moved) return r.sql.length ? 'ask' : 'moved'
  return r.sql.length ? 'supabase' : r.amplify?.length ? 'amplify' : r.postgres?.length ? 'postgres' : null
}

/** What the page is doing by itself, with the time it will act, so a countdown can show it. */
export interface Auto { says: string; until: number | null; from: number }
export interface Tools {
  signal?: AbortSignal
  onAuto?: (auto: Auto | null) => void
  /** Skips the copy that a server in between may hold, after the person has changed the repo. */
  fresh?: boolean
  get?: typeof fetch
  now?: () => number
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  online?: () => boolean
  whenOnline?: (signal?: AbortSignal) => Promise<void>
}
const stopped = () => new DOMException('Stopped.', 'AbortError')
export const sleepFor = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(stopped())
  const timer = setTimeout(resolve, ms)
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(stopped()) }, { once: true })
})
export const isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false
export const backOnline = (signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (isOnline()) return resolve()
  if (signal?.aborted) return reject(stopped())
  const done = () => { window.removeEventListener('online', done); resolve() }
  window.addEventListener('online', done)
  signal?.addEventListener('abort', () => { window.removeEventListener('online', done); reject(stopped()) }, { once: true })
})

/** Waits before the second and third try. */
export const WAITS = [2000, 5000]
export const MINUTE = 60_000

/** Fetches a repo, and puts right by itself whatever can be put right by waiting. */
export async function readRepo(address: string, { signal, onAuto, fresh, get = fetch, now = Date.now, sleep = sleepFor, online = isOnline, whenOnline = backOnline }: Tools = {}): Promise<RepoFiles> {
  let tries = 0, waited = false
  const pause = async (says: string, ms: number) => {
    const from = now()
    onAuto?.({ says, from, until: from + ms })
    await sleep(ms, signal)
    onAuto?.(null)
  }
  for (;;) {
    if (!online()) {
      onAuto?.({ says: 'You are offline. We will read your app as soon as you are back.', from: now(), until: null })
      await whenOnline(signal)
      onAuto?.(null)
    }
    let trouble
    try {
      const res = await get(`/api/repo?url=${encodeURIComponent(address)}${fresh ? `&again=${now()}` : ''}`, { ...(signal && { signal }), headers: { accept: 'application/json' } })
      const body: unknown = await res.json().catch(() => null)
      if (res.ok && isRepo(body)) return body
      const b = (body ?? {}) as { code?: unknown; message?: unknown }
      trouble = res.ok ? TROUBLE.unreadable : fromServer(b.code ?? (res.status === 429 ? 'slow_down' : 'failed'), b.message)
    } catch (e) {
      if (signal?.aborted) throw stopped()
      if (!online()) continue
      if (!(e instanceof TypeError)) throw e
      trouble = TROUBLE.failed
    }
    // A repo that was too slow once will be again, so another try is for the person to choose.
    if (!trouble.again || trouble.code === 'too_slow') throw new Failed(trouble)
    if (trouble.code === 'slow_down') {
      if (waited) throw new Failed(trouble)
      waited = true
      await pause('Too many requests. We will try once more by ourselves.', MINUTE)
      continue
    }
    if (tries >= WAITS.length) throw new Failed(trouble)
    await pause(`${trouble.what} Trying again by ourselves, ${tries ? 'one last time' : 'twice at most'}.`, WAITS[tries++]!)
  }
}

const texts = (x: unknown, field: 'sql' | 'text') => Array.isArray(x) && x.every((f) => typeof f?.path === 'string' && typeof f[field] === 'string')
function isRepo(x: unknown): x is RepoFiles {
  const r = x as RepoFiles | null
  return !!r && typeof r.repo === 'string' && texts(r.sql, 'sql') && texts(r.code, 'text') && (r.moved === null || texts(r.moved, 'text')) && (r.amplify === null || texts(r.amplify, 'sql')) && (r.postgres === null || texts(r.postgres, 'sql'))
}
