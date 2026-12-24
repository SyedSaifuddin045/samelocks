import { Refusal } from './http.ts'
import type { Rpc } from './store.ts'

/**
 * A budget of processor time for the whole site, each day. The free plan includes
 * 5 hours a month, and pauses the site when they are used up.
 *
 * The most a job may use is taken out first and the rest given back afterwards, so
 * many jobs at once, or one that crashes, cannot go past the limit.
 */
export function budget(rpc: Rpc, kind: 'check' | 'repo', reserveMs: number, dailyMs: number) {
  let spentUntil = 0
  return async <T>(job: () => Promise<T>): Promise<T> => {
    const full = () => new Refusal(429, 'daily_limit', "Today's free checks on our server are used up.")
    // Remembered for a while, so a flood of requests does not keep the database busy either.
    if (Date.now() < spentUntil) throw full()
    const id = await rpc('claim_check', { _kind: kind, _reserve: reserveMs, _daily: dailyMs })
    if (id === null) { spentUntil = Date.now() + 300_000; throw full() }
    const began = process.cpuUsage()
    try { return await job() } finally {
      const used = process.cpuUsage(began)
      await rpc('finish_check', { _id: id, _cost: Math.ceil((used.user + used.system) / 1000) }).catch(console.error)
    }
  }
}
