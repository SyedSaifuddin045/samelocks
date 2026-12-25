'use client'
import { useState } from 'react'
import type { FullReport } from '@samelocks/engine'
import type { Status } from '@samelocks/engine/types'
import { STATUS } from '@/lib/words'
import { SmallButton } from './Button'
import { Disclosure } from './Disclosure'
import { Card } from './Section'

const ICON: Record<Status, React.ReactNode> = {
  'needs-you': <><path className="i-fill" d="M2 2h16v16H2z" /><path className="i-cut" d="M10 5v6.5M10 13.5v2" /></>,
  'could-not-read': <path className="i-line dashed" d="M3 3h14v14H3z" />,
  changed: <><path className="i-line" d="M3 3h14v14H3z" /><path className="i-fill" d="M17 3v14H3z" /></>,
  carried: <path className="i-line" d="M3 3h14v14H3z" />,
}
const FIRST = 6
const short = (path: string) => (/migrations\//.test(path) ? path.split('/').pop()! : path)
function Group({ status, rows }: { status: Status; rows: FullReport['checklist']['rows'] }) {
  const [all, setAll] = useState(false), shown = all ? rows : rows.slice(0, FIRST)
  return <div className="group"><Disclosure open={status === 'needs-you' || status === 'could-not-read'} title={<><svg className="st" viewBox="0 0 20 20" aria-hidden="true">{ICON[status]}</svg>{STATUS[status]} <span className="count">{rows.length}</span></>}>
    {shown.map((r, i) => <div className="feat" key={i}><h4>{r.what}</h4><p>{r.why}</p><span className="mono">{short(r.file)}{r.line ? `:${r.line}` : ''}</span></div>)}
    {rows.length > shown.length && <SmallButton className="more" onClick={() => setAll(true)}>Show {rows.length - shown.length} more</SmallButton>}
  </Disclosure></div>
}
export const featureCounts = ({ found, counts: c }: { found: number; counts: Record<Status, number> }) => `${found} backend ${found === 1 ? 'feature' : 'features'} found: ${c.carried} carried over, ${c.changed} changed, ${c['needs-you']} ${c['needs-you'] === 1 ? 'needs' : 'need'} you and ${c['could-not-read']} could not be read.`
/** Every backend feature found in the code, by what became of it. */
export const Checklist = ({ checklist }: { checklist: FullReport['checklist'] }) => <Card>{(['needs-you', 'could-not-read', 'changed', 'carried'] as const).map((s) => { const rows = checklist.rows.filter((r) => r.status === s); return rows.length ? <Group key={s} status={s} rows={rows} /> : null })}{!checklist.found && <p>We found no backend features in this code.</p>}</Card>
