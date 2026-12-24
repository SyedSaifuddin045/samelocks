import type { ReactNode } from 'react'
import { Lock } from '@/components/Lock'
import { Rich } from '@/components/Rich'
import { Notice } from '@/components/Section'
import type { ChangeSays } from '@/lib/change'

/** What one change does: who gets in, what to read, and what stayed the same. */
export function Findings({ says, foot = true, short = false }: { says: ChangeSays; foot?: boolean; short?: boolean }) {
  return <>
    {says.rows.length > 0 && <ul>{says.rows.map((r, i) => <li className="rowp" key={i}><Lock size="big" before={r.before} {...(r.after && { after: r.after })} {...(r.verdict && { verdict: r.verdict })} /><div><strong>{r.who}, {r.does && `${r.does} `}<code>{r.thing}</code></strong><p className="soft"><Rich text={r.says} /></p></div></li>)}</ul>}
    {says.notes.map((n, i) => short ? <p key={i}><strong><Rich text={n.title} />.</strong> <Rich text={n.text} /></p> : <Notice strong key={i} title={<Rich text={n.title} />}><p><Rich text={n.text} /></p></Notice>)}
    {foot && says.foot && <p className="soft"><Rich text={says.foot} /></p>}
  </>
}
export const Outcome = ({ says, children }: { says: ChangeSays; children?: ReactNode }) => <div className={`sheet out ${says.bad ? 'bad' : ''}`}><h2 tabIndex={-1}>{says.title}</h2>{says.lead && <p><Rich text={says.lead} /></p>}<Findings says={says} />{children}</div>
