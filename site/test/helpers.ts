import type { Grid, Verdict } from '@samelocks/engine/types'
import type { RepoFiles } from '@samelocks/server'

export const repo = (r: Partial<RepoFiles> = {}): RepoFiles => ({ repo: 'someone/app', commit: 'a'.repeat(40), root: '', sql: [], code: [], skipped: 0, moved: null, amplify: null, postgres: null, ...r }) as RepoFiles
/** `{ 'invoices.select.stranger': ['allow', 'deny', 'stricter'] }` as the engine reports it. */
export function grids(cells: Record<string, ['allow' | 'deny' | 'untested', 'allow' | 'deny' | 'untested', Verdict]>) {
  const side = (i: 0 | 1): Grid => Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, { result: v[i], detail: '' }])) as Grid
  return { source: side(0), target: side(1), verdicts: Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, v[2]])) as Record<string, Verdict> }
}
export const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
