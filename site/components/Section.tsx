import type { ReactNode } from 'react'
import { Button } from './Button'

/** The deep band that holds the keys. */
export const Band = ({ stopped, children, labelledBy }: { stopped?: boolean; children: ReactNode; labelledBy?: string }) => <section className={`band ${stopped ? 'stopped' : ''}`} aria-labelledby={labelledBy}><div className="wrap">{children}</div></section>
export function BandHead({ title, children, kind = '', id = 'say', headingRef }: { title: ReactNode; children?: ReactNode; kind?: '' | 'wide' | 'top-line'; id?: string; headingRef?: React.Ref<HTMLHeadingElement> }) {
  return <div className={`band-head ${kind}`}><h1 id={id} ref={headingRef} tabIndex={-1}>{title}</h1>{children}</div>
}
/** A section with its heading on top, and anything that belongs beside the heading. */
export function Section({ title, intro, tools, id, children, headingId }: { title: ReactNode; intro?: ReactNode; tools?: ReactNode; id?: string; headingId?: string; children: ReactNode }) {
  return <section className="sec wrap" id={id} aria-labelledby={headingId}><div className="sec-head"><div><h2 id={headingId} tabIndex={id ? -1 : undefined}>{title}</h2>{intro && <p className="soft">{intro}</p>}</div>{tools}</div>{children}</section>
}
/** A section with its heading on the left. */
export function SideSection({ title, intro, small, id, children }: { title: ReactNode; intro?: ReactNode; small?: ReactNode; id?: string; children: ReactNode }) {
  return <section className="sec wrap side" id={id}><header><h2>{title}</h2>{intro && <p>{intro}</p>}{small && <p className="small">{small}</p>}</header>{children}</section>
}
export const Card = ({ pad = true, children, className = '' }: { pad?: boolean; children: ReactNode; className?: string }) => <div className={`sheet ${pad ? 'pad' : ''} ${className}`}>{children}</div>
/** A row that leads to another page. */
export const LinkRow = ({ title, children, action }: { title: string; children: ReactNode; action: ReactNode }) => <div className="linkrow"><div><h2>{title}</h2><p className="soft">{children}</p></div>{action}</div>
/** A result belongs to one copy of a repo. This reads a new one. */
export const CheckAgain = ({ onAgain }: { onAgain: () => void }) => <LinkRow title="Changed something in the repo?" action={<Button line onClick={onAgain}>Check again</Button>}>We read it again and run the whole check on the new copy.</LinkRow>
export const LinkRows = ({ children }: { children: ReactNode }) => <section className="sec wrap">{children}</section>
/** A line down the side. Strong ones matter to the result. */
export const Notice = ({ strong, title, children }: { strong?: boolean; title?: ReactNode; children: ReactNode }) => <div className={`note ${strong ? 'strong' : ''}`}>{title && <h3>{title}</h3>}{children}</div>
/** For pages that open with a question. */
export const Ask = ({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) => <section className="wrap ask"><h1 tabIndex={-1}>{title}</h1>{lead && <p className="lead">{lead}</p>}{children}</section>
