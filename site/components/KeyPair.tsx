import type { ReactNode } from 'react'
import type { Person } from '@samelocks/engine/types'
import { cutsFor, type Cut, type Model } from '@/lib/model'
import { WHO, type Half } from '@/lib/words'

interface Drawn { cuts: Cut[]; tag?: string; small?: boolean; names?: [string, string]; settled?: boolean; /** Metal falls out of each new cut. */ live?: boolean }

/** Every measure of a key. The phone drawing is its own shape, not a shrunken one. */
function measure(cuts: Cut[], small: boolean) {
  const S = small, step = S ? 10 : 35, H = S ? 38 : 46, LANE = S ? 42 : 60, D = S ? 18 : 25, R = S ? 34 : 45, i0 = S ? 0.4 : 1, i1 = S ? 3 : 12
  const bx = S ? 38 : 198, hx = S ? 20 : bx - 21, x0 = bx + R - 3, many = new Map<string, number>()
  for (const c of cuts) many.set(c.thing, (many.get(c.thing) ?? 0) + 1)
  const lone = (n: string) => many.get(n) === 1, at: number[] = []
  let x = x0 + (S ? 12 : 100), prev = cuts[0]?.thing
  for (const c of cuts) {
    if (c.thing !== prev) x += (S ? 8 : 12) + (!S && lone(prev!) ? (lone(c.thing) ? 44 : 30) : 0)
    prev = c.thing
    at.push(x)
    x += step
  }
  const end = Math.max(x + (S ? 4 : 10), S ? 340 : 1160)
  return { S, step, H, LANE, D, R, i0, i1, bx, hx, x0, at, end, W: end + (S ? 14 : 32), dist: H + LANE, top: H / 2 - R - 2, many }
}
type M = ReturnType<typeof measure>

function blade({ x0, H, D, R: _, at, step, i0, i1, end, W, S, dist }: M, halves: Half[], lower: boolean) {
  const dir = lower ? 1 : -1, y = lower ? dist : H, back = lower ? dist + H : 0
  let d = `M${x0} ${y}`
  halves.forEach((r, i) => { if (r === 'allow') d += `H${at[i]! + i0}L${at[i]! + i1} ${y + dir * D}H${at[i]! + step - i1}L${at[i]! + step - i0} ${y}` })
  return `${d}H${end}L${W} ${back - dir * H * 0.3}L${W - (S ? 5 : 10)} ${back}H${x0}Z`
}
function Head({ m, lower, label }: { m: M; lower: boolean; label: string }) {
  const { S, H, R, bx, hx, x0, end, dist } = m, cy = (lower ? dist : 0) + H / 2, h = S ? 7 : 12, back = lower ? dist + H : 0, gy = back + (lower ? -1 : 1) * (S ? 6 : 9), cw = S ? 5 : 9, ch = H + (S ? 8 : 14), r = R - (S ? 6 : 9)
  return <>
    <path className="key-metal" fillRule="evenodd" d={`M${bx - R} ${cy}a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0ZM${hx - h} ${cy}a${h} ${h} 0 1 0 ${2 * h} 0a${h} ${h} 0 1 0 ${-2 * h} 0Z`} />
    <path className="key-line" d={`M${bx + R * 0.1} ${cy - r}A${r} ${r} 0 0 1 ${bx + R * 0.1} ${cy + r}`} />
    <rect className="key-metal" x={x0} y={cy - ch / 2} width={cw} height={ch} rx="2" />
    <path className="key-line" d={`M${x0 + cw + 1.5} ${back + (lower ? -1 : 1) * 2}V${(lower ? dist : H) + (lower ? 1 : -1) * 2}`} />
    <path className="key-line" d={`M${x0 + (S ? 74 : 100)} ${gy}H${end - 4}`} />
    <text className={`key-name ${S ? 's' : ''}`} x={x0 + (S ? 12 : 20)} y={S ? (lower ? dist + H - 6 : 15) : cy + 6}>{label}</text>
  </>
}
function Marks({ m, cuts, lower, live }: { m: M; cuts: Cut[]; lower: boolean; live: boolean }) {
  const { S, H, D, at, i0, i1, step, dist } = m, fresh = live ? 'fresh' : ''
  return cuts.map((c, i) => {
    const a = at[i]!, r = lower ? c.after : c.before, whole = ![c.before, c.after].some((x) => x === 'untested' || x === 'pending'), looser = c.verdict === 'looser' || (c.before === 'deny' && c.after === 'allow')
    if (r === 'untested') return <rect key={i} className="key-untested" x={a + i0} y={lower ? dist : H - D} width={step - 2 * i0} height={D} />
    if (r === 'pending') return <circle key={i} className="key-pending" cx={a + step / 2} cy={lower ? dist - 6 : H + 6} r={S ? 1.6 : 2.2} />
    if (lower && whole && looser) return <path key={i} className={`key-looser ${fresh}`} d={`M${a + i0} ${dist}L${a + i1} ${dist + D}H${a + step - i1}L${a + step - i0} ${dist}Z`} />
    if (lower && whole && c.before !== c.after) return <path key={i} className={`key-stricter ${fresh}`} d={`M${a + i0 + 1} ${dist + 2}L${a + i1 + 1} ${dist + D}H${a + step - i1 - 1}L${a + step - i0 - 1} ${dist + 2}Z`} />
    const y = lower ? dist : H, dir = lower ? 1 : -1
    return live && r === 'allow' ? <path key={i} className={`key-chip ${lower ? 'up' : ''}`} d={`M${a + i0} ${y}L${a + i1} ${y + dir * D}H${a + step - i1}L${a + step - i0} ${y}Z`} /> : null
  })
}
/** Names between the keys. On a phone they sit on two rows, and each stops before the next. */
function Lane({ m, cuts }: { m: M; cuts: Cut[] }) {
  const { S, at, H, LANE, step, end, many } = m, starts = cuts.flatMap((c, i) => (i === 0 || cuts[i - 1]!.thing !== c.thing ? [{ name: c.thing, x: at[i]! }] : []))
  const short = (s: string, room: number, least = 1) => (s.length > room ? `${s.slice(0, Math.max(least, room - 1))}…` : s)
  if (!S) return starts.map(({ name, x }) => { const n = many.get(name)!; return <text key={name} className="key-label" x={n === 1 ? x + step / 2 : x + 3} y={H + LANE / 2 + 5} {...(n === 1 && { textAnchor: 'middle' as const })}>{n > 1 ? short(name, Math.floor((n * step - 12) / 8.2)) : short(name, Math.floor((step + 56) / 8.2))}</text> })
  const next = [end + 6, end + 6]
  return starts.map((s, g) => ({ ...s, g })).reverse().map(({ name, x: at0, g }) => {
    const row = g % 2, from = at0 + 1, most = Math.max(4, Math.floor((next[row]! - 6 - from) / 6.7))
    const x = name.length <= most ? from : g >= starts.length - 2 ? Math.max(from - 60, end - 6.7 * name.length) : from, room = Math.floor((next[row]! - 6 - x) / 6.7 + 0.01)
    next[row] = x
    return <text key={name} className="key-label s" x={x.toFixed(1)} y={H + (row ? 33 : 17)}>{short(name, room, 3)}</text>
  })
}
const Tag = ({ y, x, text }: { y: number; x: number; text: string }) => <>
  <path className="key-tag" fillRule="evenodd" d={`M4 ${y - 21}H${x}L${x + 14} ${y - 9}V${y + 9}L${x} ${y + 21}H4Q0 ${y + 21} 0 ${y + 17}V${y - 17}Q0 ${y - 21} 4 ${y - 21}ZM${x - 5} ${y}a5 5 0 1 0 10 0a5 5 0 1 0 -10 0Z`} />
  <text className="key-owner" x={(x - 6) / 2 + 1} y={y + 5} textAnchor="middle">{text}</text>
</>

/** Two keys on one ring: the original above, Amplify below, cut edges facing. */
export function KeyPair({ cuts, tag = '', small = false, names = ['Original', 'Amplify'], settled = false, live = false }: Drawn) {
  const m = measure(cuts, small), { S, hx, dist, H, R, W, top } = m, mid = dist / 2 + H / 2, rr = dist / 2, rx = S ? 14 : 52, jam = cuts.some((c) => c.verdict === 'looser')
  return <svg className={`key-pair ${settled ? 'settled' : ''} ${jam ? 'jam' : ''}`} viewBox={`0 ${top} ${W} ${dist + 2 * R + 4}`} aria-hidden="true">
    <g className="key-top"><path className="key-metal" d={blade(m, cuts.map((c) => c.before), false)} /><Head m={m} lower={false} label={names[0]} /><Marks m={m} cuts={cuts} lower={false} live={live} /></g>
    <g className="key-bottom"><path className="key-metal" d={blade(m, cuts.map((c) => c.after), true)} /><Head m={m} lower label={names[1]} /><Marks m={m} cuts={cuts} lower live={live} /></g>
    {!S && tag && <Tag y={mid} x={hx - rx - 1} text={tag} />}
    <path className={`key-ring ${S ? 's' : ''}`} d={`M${hx} ${mid - rr}C${hx - rx * 1.35} ${mid - rr} ${hx - rx * 1.35} ${mid + rr} ${hx} ${mid + rr}`} />
    <Lane m={m} cuts={cuts} />
  </svg>
}
/** One key, for an app as it is today. */
export function KeySingle({ cuts, tag = '', small = false, names = ['Today', ''], live = false }: Drawn) {
  const m = measure(cuts, small), { S, hx, H, W, top } = m, q = S ? 9 : 30
  return <svg className="key-pair" viewBox={`0 ${top} ${W} ${(S ? 80 : 92) - top}`} aria-hidden="true">
    <path className="key-metal" d={blade(m, cuts.map((c) => c.before), false)} /><Head m={m} lower={false} label={names[0]} /><Marks m={m} cuts={cuts} lower={false} live={live} />
    {!S && tag && <Tag y={H / 2} x={hx - 2 * q} text={tag} />}
    {!S && <circle className="key-ring" cx={hx - q} cy={H / 2} r={q} />}
    <Lane m={m} cuts={cuts} />
  </svg>
}
/** Draws one person's keys at both sizes. The stylesheet shows the one that fits. */
export function Keys({ model, person, single = false, keep = false, ...rest }: { model: Model; person: Person; single?: boolean; /** Leaves the order alone while results arrive. */ keep?: boolean } & Omit<Drawn, 'cuts' | 'tag' | 'small'>): ReactNode {
  const cuts = cutsFor(model, person, { opens: single, keep }), Key = single ? KeySingle : KeyPair
  return <><div className="k-l"><Key cuts={cuts} tag={WHO[person]} {...rest} /></div><div className="k-s"><Key cuts={cuts} small {...rest} /></div></>
}
