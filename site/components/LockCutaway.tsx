'use client'
import { useEffect, useRef, useState } from 'react'
import { useArrival, useStill } from '@/lib/hooks'
import type { Half } from '@/lib/words'

const X = 88, X2 = 332, LINE = 74, HELD = 92, CUT = 110, EMPTY = 124
const SPRING = `M${Array.from({ length: 7 }, (_, k) => `${k % 2 ? 6 : -6} ${((22 * k) / 6).toFixed(1)}`).join('L')}`
interface Props { halves: Half[]; labels: string[]; pick?: number; /** `seen`: the key goes in when the lock is scrolled to. `now`: as soon as it appears. */ play?: 'seen' | 'now'; /** Each new number tries the key again. */ turn?: number }
/** A lock cut open. The key slides in and lifts each pin. A cut lets its pin drop to the line; an uncut key holds the pin across it. */
export function LockCutaway({ halves, labels, pick = -1, play, turn = 0 }: Props) {
  const box = useRef<SVGSVGElement>(null), still = useStill(), arrival = useArrival(box, 0.6), first = useRef(turn), [out, setOut] = useState(play === 'now'), [went, setWent] = useState(false)
  useEffect(() => {
    if (still) return setOut(false)
    if (play !== 'now' && turn === first.current) return
    setOut(true)
    // Long enough for the key to be drawn outside the lock first.
    const timer = setTimeout(() => { setWent(true); setOut(false) }, turn === first.current ? 180 : 420)
    return () => clearTimeout(timer)
  }, [turn, still])
  const away = !still && (out || (play === 'seen' && arrival === 'away')), moved = !still && (went || arrival === 'came')
  const w = (X2 - X) / halves.length, px = halves.map((_, i) => X + w * (i + 0.5)), c = Math.min(20, w / 2 - 4), one = pick >= 0, opens = one ? halves[pick] === 'allow' : halves.every((h) => h === 'allow'), known = one ? halves[pick] !== 'untested' : !halves.includes('untested')
  let d = 'M58 92'
  halves.forEach((r, i) => { if (r === 'allow') d += `H${px[i]! - c}L${px[i]! - 7} 110H${px[i]! + 7}L${px[i]! + c} 92` })
  d += `H${X2 - 9}L${X2 - 3} 110L${X2 - 9} 124H58Z`
  return <svg ref={box} className={`lock-cut ${one ? 'one' : ''} ${away ? 'away' : ''} ${moved && !away && known ? (opens ? 'turns' : 'jams') : ''}`} viewBox={`0 0 344 ${one ? 172 : 178}`} aria-hidden="true">
    <rect className="lk-body" x={X} y="6" width={X2 - X} height="136" rx="10" /><rect className="lk-plug" x={X} y={LINE} width={X2 - X} height="58" />
    <g className="lk-key"><g className="lk-try"><path className="key-metal" d={d} /><path className="key-line" d={`M92 118H${X2 - 26}`} />
      <path className="key-metal" fillRule="evenodd" d="M2 108a33 33 0 1 0 66 0a33 33 0 1 0 -66 0ZM10 108a8 8 0 1 0 16 0a8 8 0 1 0 -16 0Z" /><rect className="key-metal" x="66" y="86" width="8" height="44" rx="2" /></g></g>
    {halves.map((r, i) => {
      const x = px[i]!, b = away ? EMPTY : r === 'allow' ? CUT : HELD, by = b - HELD, delay = { transitionDelay: away ? '0ms' : `${120 + Math.round(((x - X) / (X2 - X)) * 420)}ms` }
      return <g key={i} className={`pin ${one && pick !== i ? 'dim' : ''}`}><rect className="lk-bore" x={x - 10} y="14" width="20" height={b - 14} />
        <g transform={`translate(${x} 18)`}><path className="lk-spring" d={SPRING} style={{ ...delay, transform: `scaleY(${((22 + by) / 22).toFixed(3)})` }} /></g>
        <g className="lk-stack" style={{ ...delay, transform: `translateY(${by}px)` }}><rect className="lk-driver" x={x - 8} y="40" width="16" height="15" rx="1" /><path className={`lk-pin ${r === 'untested' ? 'u' : ''}`} d={`M${x - 8} 56H${x + 8}V85L${x + 3} 92H${x - 3}L${x - 8} 85Z`} /></g></g>
    })}
    <path className="lk-line" d={`M${X} ${LINE}H${X2}`} />
    {labels.map((a, i) => (one && pick !== i ? null : <text key={i} className="lk-name" x={px[i]} y={one ? 166 : 164} textAnchor="middle">{a}</text>))}
  </svg>
}
