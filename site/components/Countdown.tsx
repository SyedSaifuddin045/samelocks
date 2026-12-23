'use client'
import { useSecondsTo } from '@/lib/hooks'
import type { Auto } from '@/lib/repo'
import { Spinner } from './Spinner'

export const inTime = (s: number) => (s >= 90 ? `${Math.ceil(s / 60)} minutes` : s > 60 ? '2 minutes' : `${s} ${s === 1 ? 'second' : 'seconds'}`)
/** What the app is doing by itself, and when. Read out once, not every second. */
export function Countdown({ auto }: { auto: Auto }) {
  const left = useSecondsTo(auto.until), whole = auto.until ? (auto.until - auto.from) / 1000 : 1
  return <div className="auto">
    {left === null ? <Spinner /> : <svg className="count-ring" viewBox="0 0 26 26" aria-hidden="true"><circle className="track" cx="13" cy="13" r="10.5" /><circle cx="13" cy="13" r="10.5" pathLength="1" strokeDasharray={`${Math.min(1, left / whole)} 1`} /></svg>}
    <p><span role="status">{auto.says}</span>{left !== null && <span className="tick" aria-hidden="true"> {left > 0 ? `In ${inTime(left)}.` : 'Now.'}</span>}</p>
  </div>
}
