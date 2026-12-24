'use client'
import { useRef, useState } from 'react'
import { actsOf, isChange, isWay, ordered, type Model } from '@/lib/model'
import { VERB, WHO, type Half } from '@/lib/words'
import { reason } from '@/lib/verdict'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { LockCutaway } from './LockCutaway'
import { Name } from './Rich'
import { Notice } from './Section'
import { wordFor, type Sides } from './PermissionChart'

const EMPTY: Record<Half, string> = { allow: '', deny: 'no rows', untested: 'We have no reason to show.', pending: '' }
const RESULT: Record<Half, string> = { allow: 'Opens.', deny: 'Stays shut.', untested: 'Not tested.', pending: 'No result yet.' }

/** What happened on each side for one permission, with a way through all the changes. */
export function PermissionDetail({ model, at, onMove, onClose, sides = ['Original', 'Amplify'], explain = reason, onSql }: { model: Model; at: string | null; onMove: (key: string) => void; onClose: () => void; sides?: Sides; explain?: typeof reason; /** Shown only where the page has the SQL. */ onSql?: (thing: string) => void }) {
  // Keeps the last one on show while the panel slides away.
  const [last, setLast] = useState(at), [first, setFirst] = useState(at), toSql = useRef(false)
  if (at && at !== last) { if (!last || !first) setFirst(at); setLast(at) }
  const p = model.all.find((x) => x.key === (at ?? last))
  const t = p && model.things.find((x) => x.name === p.thing)
  const changed = ordered(model.things).flatMap((x) => model.people.flatMap((w) => actsOf(x.kind).flatMap((a) => { const c = x.cells[w]?.[a]; return c && isChange(c) ? [c] : [] })))
  const i = p ? changed.findIndex((x) => x.key === p.key) : -1, acts = p && t && !isWay(p.act) ? actsOf(t.kind).filter((a) => t.cells[p.person]?.[a]) : []
  const go = (d: number) => { const to = changed[i + d]; return <Button line disabled={!to} onClick={() => to && onMove(to.key)}>{d < 0 ? 'Previous' : 'Next'} change</Button> }
  return <Dialog open={!!at && !!p} look="drawer" onClose={() => { onClose(); setFirst(null) }} returnTo={() => {
    if (toSql.current) { toSql.current = false; const h = document.querySelector<HTMLElement>('#changed h2'); h?.scrollIntoView({ block: 'start' }); return h }
    return [...document.querySelectorAll<HTMLElement>('[data-key]')].find((e) => e.dataset.key === (first ?? last) && e.offsetParent) ?? null
  }}
    title={p ? <>{WHO[p.person]}, {VERB[p.act].toLowerCase()} <Name>{p.thing}</Name></> : ''}>
    {p && t && <>
      <dl className="sides">{([0, 1] as const).map((s) => { const r = s ? p.after : p.before, note = p.notes[s] || EMPTY[r]; return <div key={s}><dt>{sides[s]}</dt><dd className="lk"><LockCutaway halves={acts.map((a) => { const c = t.cells[p.person]![a]!; return s ? c.after : c.before })} labels={acts.map((a) => VERB[a])} pick={acts.indexOf(p.act)} play="now" /></dd><dd>{RESULT[r]}{note && <code>{note}</code>}</dd></div> })}</dl>
      {p.verdict && <Notice strong title={wordFor(sides, p.verdict)}><p>{explain(p)}</p></Notice>}
      {onSql && <p><a href="#changed" onClick={(e) => { e.preventDefault(); toSql.current = true; onSql(p.thing); onClose() }}>See the SQL for this table</a></p>}
      {i >= 0 && changed.length > 1 && <><div className="acts">{go(-1)}{go(1)}</div><p className="small soft" role="status">Change {i + 1} of {changed.length}</p></>}
    </>}
  </Dialog>
}
