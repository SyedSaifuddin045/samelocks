import type { ProbeState } from '@samelocks/server'
import type { Verdict } from '@samelocks/engine/types'
import { useCallback, useEffect, useRef, useState } from 'react'
import { buildModel, readKey, tally, type Model, type Permission } from './model.ts'
import { sleepFor } from './repo.ts'
import { DOES, ONE, cap, count, some } from './words.ts'

export interface Live { state: ProbeState | null; problem: 'unavailable' | 'failed' | null; /** This page asked for the run that is going on. */ asked: boolean; /** Someone else's run is why ours did not start. */ late: boolean }
const isState = (x: unknown): x is ProbeState => { const s = x as ProbeState | null; return !!s && ['never', 'running', 'done', 'failed'].includes(s.state) && (s.last === null || (typeof s.last?.finished_at === 'string' && !!s.last.result && typeof s.last.result.cells === 'object' && Number.isInteger(s.last.result.total) && Number.isInteger(s.last.result.matched))) }
async function ask(method: 'GET' | 'POST', signal: AbortSignal): Promise<ProbeState | 'unavailable' | null> {
  try {
    const res = await fetch('/api/probe', { method, signal, cache: 'no-store' }), body: unknown = await res.json().catch(() => null)
    return res.ok && isState(body) ? body : (body as { code?: string } | null)?.code === 'unavailable' ? 'unavailable' : null
  } catch (e) { if (signal.aborted) throw e; return null }
}
const POLL = 3000, GIVE_UP = 150_000
/** Follows the live check. It starts one only when a person asks, and tries again by itself only to read. */
export function useLive() {
  const [live, setLive] = useState<Live>({ state: null, problem: null, asked: false, late: false }), control = useRef<AbortController>(null)
  const follow = useCallback(async (asked: boolean) => {
    control.current?.abort()
    const { signal } = (control.current = new AbortController()), until = Date.now() + GIVE_UP
    if (asked) setLive((l) => ({ ...l, problem: null, asked: true, late: false }))
    try {
      const before = asked ? await ask('GET', signal) : null, was = before && before !== 'unavailable' ? before.last?.finished_at : undefined
      const free = !asked || !before || before === 'unavailable' || !before.next_at || Date.parse(before.next_at) <= Date.now()
      let got = asked && free ? await ask('POST', signal) : asked ? before : await ask('GET', signal), misses = 0
      for (;;) {
        if (got === 'unavailable') return setLive((l) => ({ ...l, problem: 'unavailable', asked: false }))
        // The answer can be lost while the check itself goes on, so look before calling it a failure.
        if (!got) { if (++misses > 3) return setLive((l) => ({ ...l, problem: 'failed', asked: false })) }
        else { const g = got, running = g.state === 'running' && Date.now() < until; misses = 0; setLive({ state: g, problem: null, asked: asked && running, late: asked && !running && g.last?.finished_at === was && g.state !== 'failed' }); if (!running) return }
        await sleepFor(got ? POLL : 1500 * misses, signal)
        got = await ask('GET', signal)
      }
    } catch { /* Left the page. */ }
  }, [])
  useEffect(() => { void follow(false); return () => control.current?.abort() }, [])
  return { live, attack: () => void follow(true), reload: () => { setLive((l) => ({ ...l, problem: null })); void follow(false) } }
}
/** What the browser check expected, beside what AWS did. */
export function liveModel(state: ProbeState | null): Model | null {
  const cells = state?.last?.result.cells
  if (!cells) return null
  return buildModel(Object.entries(cells).map(([key, c]): Permission => { const verdict: Verdict = c.result === 'untested' || c.expected === 'untested' ? 'untested' : c.result === c.expected ? 'same' : c.result === 'allow' ? 'looser' : 'stricter'; return { key, ...readKey(key), before: c.expected, after: c.result, verdict, notes: ['', c.status ? `HTTP ${c.status}` : ''] } }))
}
/** `short` fits inside another sentence. `open` means AWS let in someone who should have been kept out. */
export function liveSays(m: Model): { title: string; line: string; short: string; open: boolean } {
  const n = tally(m), all = n.total, matched = `${n.same} of ${all} matched`, wrong = m.all.filter((p) => p.verdict === 'looser'), rest = n.untested ? ` ${n.untested} could not be tested.` : ''
  if (wrong.length) {
    const first = wrong[0]!, one = `${cap(ONE[first.person])} could ${DOES[first.act]} \`${first.thing}\` on the deployed app.`
    return { open: true, title: 'AWS let someone in who should have been kept out.', short: `${matched}, and AWS let someone in who should have been kept out`, line: `${wrong.length === 1 ? one : `This happened in ${count(wrong.length)} places. ${one}`} The browser check expected a refusal. Trust AWS over our simulation. ${matched}.${rest}` }
  }
  const off = n.stricter
  return { open: false, title: `${matched} on AWS.`, short: matched, line: off ? `${off === 1 ? 'One permission' : some(off, 'permission')} did not do what the browser check expected: AWS refused ${off === 1 ? 'it' : 'them'}. Trust AWS over our simulation.${rest}` : n.untested ? `${n.untested === 1 ? 'One permission' : some(n.untested, 'permission')} could not be tested, so this is not a full match. The rest did what the browser check said.` : 'We attacked a copy of Crewboard deployed on Amplify, using two ordinary accounts. Every table permission did what the browser check said it would.' }
}
