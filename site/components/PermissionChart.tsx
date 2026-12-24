'use client'
import { Fragment, memo, useDeferredValue, useMemo, useState, type ReactNode } from 'react'
import type { Person, Verdict } from '@samelocks/engine/types'
import { useWidth } from '@/lib/hooks'
import { actsOf, changesFor, isWay, ordered, worst, type Model, type Permission, type Thing } from '@/lib/model'
import { SAYS, TABLE_ACTS, VERB, VERDICT, WHO, type Act } from '@/lib/words'
import { TextButton } from './Button'
import { Arrive } from './Arrive'
import { Search, Switch } from './Field'
import { Lock } from './Lock'
import { PeopleTabs } from './Tabs'

/** What the halves are called. The last two replace the words stricter and looser, where those do not fit. */
export type Sides = [left: string, right: string, stricter?: string, looser?: string]
export const wordFor = (sides: Sides, v: Verdict) => (v === 'stricter' && sides[2]) || (v === 'looser' && sides[3]) || VERDICT[v]
const SIDES: Sides = ['Original', 'Amplify']
type Open = ((key: string) => void) | undefined

function Cell({ p, sides, onOpen, live, word }: { p: Permission | undefined; sides: Sides; onOpen: Open; live: boolean; word?: boolean }) {
  if (!p) return null
  const settled = p.before !== 'pending' && p.after !== 'pending'
  const lock = <Lock before={p.before} after={p.after} verdict={p.verdict} fresh={live && settled} />, label = `${WHO[p.person]}, ${VERB[p.act].toLowerCase()} ${p.thing}. ${sides[0]}: ${SAYS[p.before]}. ${sides[1]}: ${SAYS[p.after]}. ${p.verdict ? wordFor(sides, p.verdict) : 'Waiting'}.`
  const inner = <>{lock}{word && VERB[p.act]}</>
  return onOpen ? <button type="button" className="cell" data-key={p.key} aria-label={label} onClick={() => onOpen(p.key)}>{inner}</button> : live ? <span className="cell">{inner}</span> : <span className="cell" role="img" aria-label={label}>{inner}</span>
}
function RowName({ t, sides }: { t: Thing; sides: Sides }) {
  const w = worst(t)
  return <>{t.name.split('_').map((s, i, all) => <Fragment key={i}>{s}{i < all.length - 1 && <>_<wbr /></>}</Fragment>)}{w === 0 ? <small className="word">{wordFor(sides, 'looser')}</small> : w === 1 ? <small>Not tested</small> : t.kind !== 'table' ? <small>{t.kind}</small> : null}</>
}
interface RowProps { t: Thing; people: Person[]; sides: Sides; onOpen: Open; live: boolean }
const WideRow = memo(function WideRow({ t, people, sides, onOpen, live }: RowProps) {
  return <tr><th scope="row"><RowName t={t} sides={sides} /></th>{people.map((who) => t.kind === 'table'
    ? TABLE_ACTS.map((a, i) => <td key={who + a} className={i ? undefined : 'gap'}><Cell p={t.cells[who]?.[a]} {...{ sides, onOpen, live }} /></td>)
    : <td key={who} colSpan={4} className="gap">{actsOf(t.kind).map((a) => <Cell key={a} word p={t.cells[who]?.[a]} {...{ sides, onOpen, live }} />)}</td>)}</tr>
})
const PhoneRow = memo(function PhoneRow({ t, people: [who], sides, onOpen, live }: RowProps) {
  return <><tr className="name"><th scope="rowgroup" colSpan={4}><RowName t={t} sides={sides} /></th></tr><tr className="plates">{t.kind === 'table'
    ? TABLE_ACTS.map((a) => <td key={a}><Cell p={t.cells[who!]?.[a]} {...{ sides, onOpen, live }} /></td>)
    : <td colSpan={4}>{actsOf(t.kind).map((a) => <Cell key={a} word p={t.cells[who!]?.[a]} {...{ sides, onOpen, live }} />)}</td>}</tr></>
})

export const Legend = ({ sides = SIDES }: { sides?: Sides }) => <ul className="legend" aria-label="Legend">
  <li><Lock before="allow" after="allow" /> Same, opens</li><li><Lock before="deny" after="deny" /> Same, stays shut</li><li><Lock before="allow" after="deny" verdict="stricter" /> {wordFor(sides, 'stricter')}</li>
  <li><Lock before="deny" after="allow" verdict="looser" /> {wordFor(sides, 'looser')}</li><li><Lock before="untested" after="untested" /> Not tested</li><li className="soft">Left half: {sides[0]}. Right half: {sides[1]}.</li></ul>

const FIRST = 80
interface ChartProps { model: Model; person: Person; onPerson: (p: Person) => void; onOpen?: (key: string) => void; live?: boolean; sides?: Sides; onlyChanges?: boolean; find?: string }
/** Every permission as a table of locks: everyone side by side, or one person at a time on a phone. */
export function PermissionChart({ model, person, onPerson, onOpen, live = false, sides = SIDES, onlyChanges = false, find = '' }: ChartProps) {
  const many = model.people.length > 3, width = useWidth(many), [all, setAll] = useState(false), q = find.trim().toLowerCase()
  const things = useMemo(() => (live ? model.things : ordered(model.things)).filter((t) => actsOf(t.kind).some((a: Act) => model.people.some((p) => t.cells[p]?.[a]))), [model, live])
  const rows = things.filter((t) => (!onlyChanges || worst(t) < 3) && (!q || t.name.toLowerCase().includes(q))), shown = all ? rows : rows.slice(0, FIRST), stick = things.length > 12
  const who = model.people.includes(person) ? person : (model.people[0] ?? 'stranger'), row = { sides, onOpen, live }
  const caption = `${sides[0]} beside ${sides[1]}`, one = useMemo(() => [who], [who])
  const table = (phone: boolean): ReactNode => phone
    ? <table className="chart"><caption className="sr">{WHO[who]}, {caption}</caption><thead><tr>{TABLE_ACTS.map((a) => <th key={a} scope="col">{VERB[a]}</th>)}</tr></thead><tbody>{shown.filter((t) => t.cells[who]).map((t) => <PhoneRow key={t.name + t.kind} t={t} people={one} {...row} />)}</tbody></table>
    : <table className={`chart ${stick ? 'stick' : ''}`}><caption className="sr">Every permission, {caption}</caption><thead><tr><th scope="col"><span className="sr">Name</span></th>{model.people.map((p) => <th key={p} scope="colgroup" colSpan={4} className="gap">{WHO[p]}</th>)}</tr><tr><td />{model.people.map((p) => TABLE_ACTS.map((a, i) => <th key={p + a} scope="col" className={i ? undefined : 'gap'}>{VERB[a]}</th>))}</tr></thead><tbody>{shown.map((t) => <WideRow key={t.name + t.kind} t={t} people={model.people} {...row} />)}</tbody></table>
  return <div className={`sheet ${many ? 'many' : ''}`} id="chart">
    {width !== false && <div className="chart-d">{live ? table(false) : <Arrive className="wave">{table(false)}</Arrive>}</div>}
    {width !== true && <div className="chart-p"><PeopleTabs before="person" people={model.people} person={who} onChange={onPerson} label="Whose access to show" counts={(p) => changesFor(model, p)}>{table(true)}</PeopleTabs></div>}
    {!rows.length && !live && <p className="chart-none soft" role="status">{q ? (things.some((t) => t.name.toLowerCase().includes(q)) ? 'Nothing with that name changed. Turn off “Changes only” to see it.' : 'No table has that name.') : 'Nothing changed. Every permission is the same.'}</p>}
    {rows.length > shown.length && <p className="chart-more"><TextButton onClick={() => setAll(true)}>Show {rows.length - shown.length} more</TextButton></p>}
    <Legend sides={sides} />
  </div>
}
/** The chart with its switch and, for a big app, a search box. */
export function useChartTools(model: Model | null) {
  const [only, setOnly] = useState(false), [find, setFind] = useState(''), later = useDeferredValue(find), many = new Set(model?.all.filter((p) => !isWay(p.act)).map((p) => p.thing)).size > 12
  return { onlyChanges: only, find: later, tools: <div className="chart-tools">{many && <Search label="Find a table" value={find} onChange={setFind} />}<Switch label="Changes only" checked={only} onChange={setOnly} /></div> }
}
