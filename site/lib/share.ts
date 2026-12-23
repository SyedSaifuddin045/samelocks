import type { FullReport } from '@samelocks/engine'
import type { Receipt } from '@samelocks/server'
import type { Run } from './session.ts'

/** Only names, results and counts. Never SQL, code or the text of an error. */
export function toReceipt(run: Pick<Run, 'source' | 'repo'>, r: FullReport): Receipt {
  const { counts } = r.checklist
  return {
    source: run.source.kind === 'sample' ? { kind: 'sample', name: run.source.name, commit: null } : { kind: 'repo', name: run.repo?.repo ?? '', commit: run.repo?.commit ?? null },
    cells: Object.fromEntries(Object.entries(r.verdicts).map(([k, v]) => [k, [r.source[k]?.result ?? 'untested', r.target[k]?.result ?? 'untested', v]])),
    checklist: { carried: counts.carried, changed: counts.changed, 'needs-you': counts['needs-you'], 'could-not-read': counts['could-not-read'] },
    passed: r.passed,
  }
}
export type Saved = { id: string } | { problem: 'full' | 'failed'; says: string }
const COULD_NOT = 'That result could not be saved.'
/**
 * Saves once. It tries again only when the server plainly answered that nothing
 * was saved. After a lost connection the result may be there, so it does not guess.
 */
export async function saveReceipt(receipt: Receipt, get: typeof fetch = fetch, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<Saved> {
  for (let tries = 0; ; tries++) {
    let res: Response
    try { res = await get('/api/receipt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(receipt) }) } catch { return { problem: 'failed', says: `${COULD_NOT} The connection was lost.` } }
    const body = (await res.json().catch(() => null)) as { id?: unknown; code?: unknown; message?: unknown } | null
    if (res.status === 201 && typeof body?.id === 'string' && /^[\w-]{12}$/.test(body.id)) return { id: body.id }
    const says = typeof body?.message === 'string' ? body.message : COULD_NOT
    if (body?.code === 'full') return { problem: 'full', says }
    if (tries || !(res.status === 429 || res.status === 502 || res.status === 503) || body?.code === 'unavailable') return { problem: 'failed', says }
    await wait(1500)
  }
}
