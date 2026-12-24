'use client'
import { useState, type ReactNode } from 'react'
import type { Person } from '@samelocks/engine/types'
import { useGlide } from '@/lib/hooks'
import { cutsFor, type Cut, type Model } from '@/lib/model'
import { WHO, type Half } from '@/lib/words'

interface Drawn { cuts: Cut[]; tag?: string; /** Whose keys these are. The teeth light up again for each person. */ who?: string; small?: boolean; names?: [string, string]; settled?: boolean; /** Metal falls out of each new cut. */ live?: boolean; /** The keys are cut and brought together as the page opens. */ intro?: boolean; /** The thing someone points at. */ hot?: string | null; onHot?: (thing: string | null) => void; onPick?: (thing: string) => void }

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

function blade({ x0, H, D, R: _, at, step, i0, i1, end, W, S, dist }: M, depth: number[], lower: boolean) {
  const dir = lower ? 1 : -1, y = lower ? dist : H, back = lower ? dist + H : 0
  let d = `M${x0} ${y}`
  depth.forEach((by, i) => { if (by > 0) { const x = at[i]!, low = (y + dir * D * by).toFixed(1); d += `H${x + i0}L${x + i1} ${low}H${x + step - i1}L${x + step - i0} ${y}` } })
  return `${d}H${end}L${W} ${back - dir * H * 0.3}L${W - (S ? 5 : 10)} ${back}H${x0}Z`
}
const NameOn = ({ m: { S, H, x0, dist }, lower, label }: { m: M; lower: boolean; label: string }) => <text className={`key-name ${S ? 's' : ''}`} x={x0 + (S ? 12 : 20)} y={S ? (lower ? dist + H - 6 : 15) : (lower ? dist : 0) + H / 2 + 6}>{label}</text>
function Head({ m, lower, label }: { m: M; lower: boolean; label: string }) {
  const { S, H, R, bx, hx, x0, end, dist } = m, cy = (lower ? dist : 0) + H / 2, h = S ? 7 : 12, back = lower ? dist + H : 0, gy = back + (lower ? -1 : 1) * (S ? 6 : 9), cw = S ? 5 : 9, ch = H + (S ? 8 : 14), r = R - (S ? 6 : 9)
  return <>
    <path className="key-metal" fillRule="evenodd" d={`M${bx - R} ${cy}a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0ZM${hx - h} ${cy}a${h} ${h} 0 1 0 ${2 * h} 0a${h} ${h} 0 1 0 ${-2 * h} 0Z`} />
    <path className="key-line" d={`M${bx + R * 0.1} ${cy - r}A${r} ${r} 0 0 1 ${bx + R * 0.1} ${cy + r}`} />
    <rect className="key-metal" x={x0} y={cy - ch / 2} width={cw} height={ch} rx="2" />
    <path className="key-line" d={`M${x0 + cw + 1.5} ${back + (lower ? -1 : 1) * 2}V${(lower ? dist : H) + (lower ? 1 : -1) * 2}`} />
    <path className="key-line" d={`M${x0 + (S ? 74 : 100)} ${gy}H${end - 4}`} />
    <NameOn m={m} lower={lower} label={label} />
  </>
}
function Marks({ m, cuts, lower, live, intro }: { m: M; cuts: Cut[]; lower: boolean; live: boolean; intro: boolean }) {
  const { S, H, D, at, i0, i1, step, dist } = m, fresh = live ? 'fresh' : ''
  return cuts.map((c, i) => {
    const a = at[i]!, r = lower ? c.after : c.before, whole = ![c.before, c.after].some((x) => x === 'untested' || x === 'pending'), looser = c.verdict === 'looser' || (!c.verdict && c.before === 'deny' && c.after === 'allow')
    if (r === 'untested') return <rect key={i} className="key-untested" x={a + i0} y={lower ? dist : H - D} width={step - 2 * i0} height={D} />
    if (r === 'pending') return <circle key={i} className="key-pending" cx={a + step / 2} cy={lower ? dist - 6 : H + 6} r={S ? 1.6 : 2.2} />
    if (lower && whole && looser) return <path key={i} className={`key-looser ${fresh}`} d={`M${a + i0} ${dist}L${a + i1} ${dist + D}H${a + step - i1}L${a + step - i0} ${dist}Z`} />
    if (lower && whole && c.before === 'allow' && c.after === 'deny') return <path key={i} className={`key-stricter ${fresh}`} d={`M${a + i0 + 1} ${dist + 2}L${a + i1 + 1} ${dist + D}H${a + step - i1 - 1}L${a + step - i0 - 1} ${dist + 2}Z`} />
    const y = lower ? dist : H, dir = lower ? 1 : -1
    return (live || intro) && r === 'allow' ? <path key={i} className={`key-chip ${lower ? 'up' : ''}`} {...(intro && { style: { animationDelay: `${350 + i * 60 + (lower ? 120 : 0)}ms` } })} d={`M${a + i0} ${y}L${a + i1} ${y + dir * D}H${a + step - i1}L${a + step - i0} ${y}Z`} /> : null
  })
}
const reach = (c: Cut, lower: boolean) => (lower ? c.after : c.before), open = (r: Cut['before']) => r === 'allow', unsure = (r: Cut['before']) => r === 'untested' || r === 'pending'
/** The bright edge of each cut that opens. It catches the light once, one tooth after the other. */
function Teeth({ m, cuts, depth, lower, late = 100, apart = 24 }: { m: M; cuts: Cut[]; depth: number[]; lower: boolean; late?: number; apart?: number }) {
  const { H, D, at, step, i0, i1, dist } = m, dir = lower ? 1 : -1, y = lower ? dist : H
  return cuts.map((c, i) => {
    const by = depth[i] ?? 0, x = at[i]!
    if (!open(reach(c, lower)) || (lower && (c.verdict === 'looser' || c.before === 'deny'))) return null
    const low = (y + dir * D * by).toFixed(1)
    return <path key={i} className="key-tooth" style={{ animationDelay: `${late + i * apart}ms` }} d={`M${x + i0} ${y}L${x + i1} ${low}H${x + step - i1}L${x + step - i0} ${y}`} />
  })
}
/** True when a person gets nothing from this thing, on every key drawn. */
const shut = (cuts: Cut[], single: boolean) => cuts.every((c) => [c.before, ...(single ? [] : [c.after])].every((r) => !open(r) && !unsure(r)))
/** Names between the keys. On a phone they sit on two rows, and each stops before the next. */
function Lane({ m, cuts, hot, single = false }: { m: M; cuts: Cut[]; hot: string | null; single?: boolean }) {
  const { S, at, H, LANE, step, end, many } = m, starts = cuts.flatMap((c, i) => (i === 0 || cuts[i - 1]!.thing !== c.thing ? [{ name: c.thing, x: at[i]! }] : []))
  const short = (s: string, room: number, least = 1) => (s.length > room ? `${s.slice(0, Math.max(least, room - 1))}…` : s)
  const look = (name: string) => (hot === null ? (shut(cuts.filter((c) => c.thing === name), single) ? 'shut' : '') : hot === name ? 'hot' : 'dim')
  if (!S) return starts.map(({ name, x }) => { const n = many.get(name)!; return <g key={name} transform={`translate(${n === 1 ? x + step / 2 : x + 3} ${H + LANE / 2})`}><text className={`key-label ${look(name)}`} y={5} {...(n === 1 && { textAnchor: 'middle' as const })}>{n > 1 ? short(name, Math.floor((n * step - 12) / 8.2)) : short(name, Math.floor((step + 56) / 8.2))}</text></g> })
  const next = [end + 6, end + 6]
  return starts.map((s, g) => ({ ...s, g })).reverse().map(({ name, x: at0, g }) => {
    const row = g % 2, from = at0 + 1, most = Math.max(4, Math.floor((next[row]! - 6 - from) / 6.7))
    const x = name.length <= most ? from : g >= starts.length - 2 ? Math.max(from - 60, end - 6.7 * name.length) : from, room = Math.floor((next[row]! - 6 - x) / 6.7 + 0.01)
    next[row] = x
    const said = short(name, room, 3), half = said.length * 3.35
    return <g key={name} transform={`translate(${(x + half).toFixed(1)} ${H + (row ? 29 : 13)})`}><text className={`key-label s ${look(name)}`} x={-half} y={4}>{said}</text></g>
  })
}
interface Group { name: string; i: number; n: number; from: number; to: number }
/** The cuts that belong to one thing, side by side on the blade. */
function groupsOf(m: M, cuts: Cut[]): Group[] {
  const starts = cuts.flatMap((c, i) => (i === 0 || cuts[i - 1]!.thing !== c.thing ? [i] : []))
  return starts.map((i, g) => { const n = (starts[g + 1] ?? cuts.length) - i, pad = m.S ? 3 : 7; return { name: cuts[i]!.thing, i, n, from: m.at[i]! - pad, to: m.at[i]! + n * m.step + pad } })
}
/** A thin line over each name joins the cuts that are its own. */
const Brackets = ({ m, groups }: { m: M; groups: Group[] }) => m.S ? null : groups.map(({ name, from, to }) => <path key={name} className="key-bracket" d={[m.H + 12, m.dist - 12].map((y, k) => { const up = k ? 5 : -5; return `M${from + 7} ${y + up}V${y}H${to - 7}V${y + up}` }).join('')} />)
/** The piece of the blade someone points at, lifted out of the rest. */
function Piece({ m, cuts, depth, lower, g, label }: { m: M; cuts: Cut[]; depth: number[]; lower: boolean; g: Group; label: string }) {
  const { H, D, at, step, i0, i1, dist } = m, dir = lower ? 1 : -1, y = lower ? dist : H, back = lower ? dist + H : 0, cx = (g.from + g.to) / 2, cy = (y + back) / 2, mine = Array.from({ length: g.n }, (_, k) => g.i + k)
  let d = `M${g.from} ${y}`
  for (const i of mine) { const by = depth[i] ?? 0, x = at[i]!; if (by > 0) d += `H${x + i0}L${x + i1} ${(y + dir * D * by).toFixed(1)}H${x + step - i1}L${x + step - i0} ${y}` }
  const none = !m.S && mine.every((i) => { const c = cuts[i]!, r = reach(c, lower); return !open(r) && !unsure(r) && !(lower && open(c.before)) }), its = { ...m, at: mine.map((i) => at[i]!) }, own = mine.map((i) => cuts[i]!)
  return <g className={lower ? 'key-bottom' : 'key-top'}><rect className="key-gap" x={g.from} y={Math.min(y, back)} width={g.to - g.from} height={H} /><g transform={`translate(${cx} ${cy})`}><g className="key-lift"><g transform={`translate(${-cx} ${-cy})`}><path className="key-piece" d={`${d}H${g.to}V${back}H${g.from}Z`} /><Marks m={its} cuts={own} lower={lower} live={false} intro={false} /><Teeth m={its} cuts={own} depth={mine.map((i) => depth[i] ?? 0)} lower={lower} late={0} apart={45} />{none && <text className="key-none" x={cx} y={cy + 5} textAnchor="middle">{g.n > 1 ? 'no cuts' : 'none'}</text>}</g></g></g>{m.S && <NameOn m={m} lower={lower} label={label} />}</g>
}
/** Pointing at a name, or at its cuts, picks that thing out. The chart says the same to a keyboard or a screen reader. */
function Places({ m, groups, single, onHot, onPick }: { m: M; groups: Group[]; single?: boolean; onHot: (thing: string | null) => void; onPick?: ((thing: string) => void) | undefined }) {
  const { S, H, D, LANE, dist, end } = m, top = H - D - 4, low = single ? H + (S ? 38 : LANE - 14) : dist + D + 4
  return groups.map(({ name, from }, g) => <rect key={name} className={`key-place ${onPick ? 'pick' : ''}`} x={from} y={top} width={(groups[g + 1]?.from ?? end) - from} height={low - top} onPointerEnter={() => onHot(name)} onPointerLeave={(e) => { if (e.pointerType === 'mouse') onHot(null) }} onClick={() => { onHot(name); onPick?.(name) }} />)
}
const Tag = ({ y, x, text }: { y: number; x: number; text: string }) => <g transform={`translate(${x + 6} ${y})`}><g className="key-sway"><g transform={`translate(${-x - 6} ${-y})`}>
  <path className="key-tag" fillRule="evenodd" d={`M4 ${y - 21}H${x}L${x + 14} ${y - 9}V${y + 9}L${x} ${y + 21}H4Q0 ${y + 21} 0 ${y + 17}V${y - 17}Q0 ${y - 21} 4 ${y - 21}ZM${x - 5} ${y}a5 5 0 1 0 10 0a5 5 0 1 0 -10 0Z`} />
  <text className="key-owner" x={(x - 6) / 2 + 1} y={y + 5} textAnchor="middle">{text}</text>
</g></g></g>

const waiting = (cuts: Cut[]) => cuts.length > 0 && cuts.every((c) => c.before === 'pending')
/** Two keys on one ring: the original above, Amplify below, cut edges facing. */
export function KeyPair({ cuts, tag = '', who = '', small = false, names = ['Original', 'Amplify'], settled = false, live = false, intro = false, hot = null, onHot, onPick }: Drawn) {
  const upper = useGlide(cuts.map((c) => (c.before === 'allow' ? 1 : 0)), !live), lower = useGlide(cuts.map((c) => (c.after === 'allow' ? 1 : 0)), !live)
  const m = measure(cuts, small), { S, hx, dist, H, R, W, top } = m, mid = dist / 2 + H / 2, rr = dist / 2, rx = S ? 14 : 52, jam = cuts.some((c) => c.verdict === 'looser'), groups = waiting(cuts) ? [] : groupsOf(m, cuts), on = groups.find((g) => g.name === hot)
  return <svg className={`key-pair ${settled ? 'settled' : ''} ${jam ? 'jam' : ''} ${intro ? 'intro' : ''} ${hot === null ? '' : 'apart'} ${waiting(cuts) ? 'waits' : ''}`} viewBox={`0 ${top} ${W} ${dist + 2 * R + 4}`} aria-hidden="true">
    <g className="key-top key-body"><path className="key-metal" d={blade(m, upper, false)} /><Head m={m} lower={false} label={names[0]} /><Marks m={m} cuts={cuts} lower={false} live={live} intro={intro} /><Teeth key={who} m={m} cuts={cuts} depth={upper} lower={false} {...(live ? { late: 0, apart: 0 } : intro && { late: 600, apart: 60 })} /></g>
    <g className="key-bottom key-body"><path className="key-metal" d={blade(m, lower, true)} /><Head m={m} lower label={names[1]} /><Marks m={m} cuts={cuts} lower live={live} intro={intro} /><Teeth key={who} m={m} cuts={cuts} depth={lower} lower {...(live ? { late: 0, apart: 0 } : intro && { late: 720, apart: 60 })} /></g>
    {!S && tag && <Tag y={mid} x={hx - rx - 1} text={tag} />}
    <g transform={`translate(0 ${mid})`}><path className={`key-ring ${S ? 's' : ''}`} d={`M${hx} ${-rr}C${hx - rx * 1.35} ${-rr} ${hx - rx * 1.35} ${rr} ${hx} ${rr}`} /></g>
    <Brackets m={m} groups={groups} />
    {on && <><rect className="key-spot" x={on.from} y={H} width={on.to - on.from} height={dist - H} /><Piece m={m} cuts={cuts} depth={upper} lower={false} g={on} label={names[0]} /><Piece m={m} cuts={cuts} depth={lower} lower g={on} label={names[1]} /></>}
    <Lane m={m} cuts={cuts} hot={hot} />
    {onHot && <Places m={m} groups={groups} onHot={onHot} onPick={onPick} />}
  </svg>
}
/** One key, for an app as it is today. */
export function KeySingle({ cuts, tag = '', who = '', small = false, names = ['Today', ''], live = false, hot = null, onHot, onPick }: Drawn) {
  const depth = useGlide(cuts.map((c) => (c.before === 'allow' ? 1 : 0)), !live), m = measure(cuts, small), { S, hx, H, W, top } = m, q = S ? 9 : 30, groups = waiting(cuts) ? [] : groupsOf(m, cuts), on = groups.find((g) => g.name === hot)
  return <svg className={`key-pair ${hot === null ? '' : 'apart'} ${waiting(cuts) ? 'waits' : ''}`} viewBox={`0 ${top} ${W} ${(S ? 80 : 92) - top}`} aria-hidden="true">
    <g className="key-body"><path className="key-metal" d={blade(m, depth, false)} /><Head m={m} lower={false} label={names[0]} /><Marks m={m} cuts={cuts} lower={false} live={live} intro={false} /><Teeth key={who} m={m} cuts={cuts} depth={depth} lower={false} {...(live && { late: 0, apart: 0 })} /></g>
    {!S && tag && <Tag y={H / 2} x={hx - 2 * q} text={tag} />}
    {!S && <circle className="key-ring" cx={hx - q} cy={H / 2} r={q} />}
    {on && <Piece m={m} cuts={cuts} depth={depth} lower={false} g={on} label={names[0]} />}
    <Lane m={m} cuts={cuts} hot={hot} single />
    {onHot && <Places m={m} groups={groups} single onHot={onHot} onPick={onPick} />}
  </svg>
}
/** Draws one person's keys at both sizes. The stylesheet shows the one that fits. */
export function Keys({ model, person, single = false, keep = false, onHot, ...rest }: { model: Model; person: Person; single?: boolean; /** Leaves the order alone while results arrive. */ keep?: boolean } & Omit<Drawn, 'cuts' | 'tag' | 'who' | 'small' | 'hot'>): ReactNode {
  const [at, setAt] = useState<string | null>(null)
  const cuts = cutsFor(model, person, { opens: single, keep }), Key = single ? KeySingle : KeyPair
  const hot = !rest.live && cuts.some((c) => c.thing === at) ? at : null, on = { ...rest, who: person, hot, ...(!rest.live && !waiting(cuts) && { onHot: (t: string | null) => { setAt(t); onHot?.(t) } }) }
  return <><div className="k-l"><Key cuts={cuts} tag={WHO[person]} {...on} /></div><div className="k-s"><Key cuts={cuts} small {...on} /></div></>
}
