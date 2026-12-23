import type { Half } from '@/lib/words'

const X = 88, X2 = 332, LINE = 74
/** A lock cut open. A cut lets its pin drop to the line; an uncut key holds the pin across it. */
export function LockCutaway({ halves, labels, pick = -1 }: { halves: Half[]; labels: string[]; pick?: number }) {
  const w = (X2 - X) / halves.length, px = halves.map((_, i) => X + w * (i + 0.5)), c = Math.min(20, w / 2 - 4), one = pick >= 0
  let d = 'M58 92'
  halves.forEach((r, i) => { if (r === 'allow') d += `H${px[i]! - c}L${px[i]! - 7} 110H${px[i]! + 7}L${px[i]! + c} 92` })
  d += `H${X2 - 9}L${X2 - 3} 110L${X2 - 9} 124H58Z`
  return <svg className={`lock-cut ${one ? 'one' : ''}`} viewBox={`0 0 344 ${one ? 172 : 178}`} aria-hidden="true">
    <rect className="lk-body" x={X} y="6" width={X2 - X} height="136" rx="10" /><rect className="lk-plug" x={X} y={LINE} width={X2 - X} height="58" />
    <path className="key-metal" d={d} /><path className="key-line" d={`M92 118H${X2 - 26}`} />
    <path className="key-metal" fillRule="evenodd" d="M2 108a33 33 0 1 0 66 0a33 33 0 1 0 -66 0ZM10 108a8 8 0 1 0 16 0a8 8 0 1 0 -16 0Z" /><rect className="key-metal" x="66" y="86" width="8" height="44" rx="2" />
    {halves.map((r, i) => {
      const x = px[i]!, b = r === 'allow' ? 110 : 92, t = b - 36, dt = t - 16, z = Array.from({ length: 7 }, (_, k) => `${x + (k % 2 ? 6 : -6)} ${(18 + ((dt - 18) * k) / 6).toFixed(1)}`)
      return <g key={i} className={`pin ${one && pick !== i ? 'dim' : ''}`}><rect className="lk-bore" x={x - 10} y="14" width="20" height={b - 14} /><path className="lk-spring" d={`M${z.join('L')}`} /><rect className="lk-driver" x={x - 8} y={dt} width="16" height="15" rx="1" /><path className={`lk-pin ${r === 'untested' ? 'u' : ''}`} d={`M${x - 8} ${t}H${x + 8}V${b - 7}L${x + 3} ${b}H${x - 3}L${x - 8} ${b - 7}Z`} /></g>
    })}
    <path className="lk-line" d={`M${X} ${LINE}H${X2}`} />
    {labels.map((a, i) => (one && pick !== i ? null : <text key={i} className="lk-name" x={px[i]} y={one ? 166 : 164} textAnchor="middle">{a}</text>))}
  </svg>
}
