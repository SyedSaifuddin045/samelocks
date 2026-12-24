import { readAddress } from './address.ts'

export const SAMPLES = ['crewboard', 'team-roles', 'chat'] as const
export type SampleName = (typeof SAMPLES)[number]
export type Source = { kind: 'sample'; name: SampleName } | { kind: 'repo'; address: string }
  /** A database someone connected or pasted. Its structure is kept in this tab only, under this id. */
  | { kind: 'database'; id: string }
export interface Options {
  /** Tables whose suggested owner-only rule was accepted. */
  accept: string[]
  /** The role another Postgres app connects as. */
  as: string | null
  /** Check the original again, though the app has already been moved. */
  original: boolean
}
export type View = 'compare' | 'today' | 'result'
export interface Place { source: Source; options: Options; view: View; trying: boolean; /** Shown step by step, at a pace anyone can follow. */ slow: boolean }

export const TITLE: Record<SampleName, string> = { crewboard: 'Crewboard', 'team-roles': 'Team roles', chat: 'Chat' }
export const titleOf = (s: Source) => (s.kind === 'sample' ? TITLE[s.name] : s.kind === 'database' ? 'Your database' : s.address.replace(/^github\.com\//, '').replace(/\/tree\/.*/, ''))
export const NO_OPTIONS: Options = { accept: [], as: null, original: false }
const safe = (s: string) => /^[^\s<>`]{1,150}$/.test(s)

/** The address bar holds everything needed to run a check again, so a refresh or a shared link works. */
export function readPlace(params: { has(name: string): boolean; get(name: string): string | null; getAll(name: string): string[] }): Place | null {
  const sample = params.get('sample'), repo = params.get('repo'), db = params.get('db'), view = params.get('view')
  let source: Source
  if (sample !== null && (SAMPLES as readonly string[]).includes(sample)) source = { kind: 'sample', name: sample as SampleName }
  else if (db !== null && /^[a-z0-9]{8}$/.test(db)) source = { kind: 'database', id: db }
  else {
    const read = repo ? readAddress(repo) : null
    if (!read || !('repo' in read)) return null
    source = { kind: 'repo', address: read.address }
  }
  const as = params.get('as')
  return {
    source, view: view === 'today' || view === 'result' ? view : 'compare', trying: params.has('try'), slow: params.has('slow'),
    options: { accept: [...new Set(params.getAll('accept').filter(safe))].sort(), as: as && safe(as) ? as : null, original: params.has('original') },
  }
}
export function query({ source, options = NO_OPTIONS, view = 'compare', trying = false, slow = false }: { source: Source; options?: Options; view?: View; trying?: boolean; slow?: boolean }): string {
  const q = new URLSearchParams(source.kind === 'sample' ? { sample: source.name } : source.kind === 'database' ? { db: source.id } : { repo: source.address.replace(/^github\.com\//, '') })
  for (const t of options.accept) q.append('accept', t)
  if (options.as) q.set('as', options.as)
  if (options.original) q.set('original', '1')
  if (view !== 'compare') q.set('view', view)
  if (trying) q.set('try', '1')
  if (slow) q.set('slow', '1')
  return q.toString().replaceAll('%2F', '/')
}
export const checkUrl = (p: Parameters<typeof query>[0]) => `/check?${query(p)}`
export const changeUrl = (p: Parameters<typeof query>[0]) => `/change?${query(p)}`
/** Remembers where someone came from, so the way back leads there. `readPlace` checks it, and it can only name a check on this site. */
export const awsUrl = (p: Parameters<typeof query>[0]) => `/aws?${query(p)}`
export const keyOf = (source: Source, options: Options) => query({ source, options })
