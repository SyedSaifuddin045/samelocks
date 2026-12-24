import type { ReactNode } from 'react'
import type { Drawing, Trouble } from '@/lib/trouble'
import { FEEDBACK } from '@/lib/links'
import { OutLink } from './Button'
import { Command } from './CodeBlock'
import { Rich } from './Rich'

const key = (x: number, y: number, tail = 'h34v5h-5v5h-6v-5h-4v4h-6v-4h-13z') => <g transform={`translate(${x} ${y})`}><path className="d-metal" fillRule="evenodd" d="M-11 -11a11 11 0 1 0 22 0a11 11 0 1 0 -22 0ZM-7 -11a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z" /><path className="d-metal" d={`M10 -13.5${tail}`} /></g>
const lock = (x: number, y: number, cls = 'd-body', hole = true) => <g transform={`translate(${x} ${y})`}><circle className={cls} r="17" />{hole && <path className="d-hole" d="M0-9a5.5 5.5 0 0 1 2.6 10.2L4.8 9H-4.8L-2.6 1.2A5.5 5.5 0 0 1 0-9Z" />}</g>
/** Each drawing uses the same keys and locks as the results, and shows what went wrong. */
const DRAW: Record<Drawing, ReactNode> = {
  address: <>{key(16, 45)}<path className="d-dash" d="M54 34h14" />{lock(78, 34, 'd-dashed', false)}<path className="d-line" d="M74 30a4.5 4.5 0 1 1 5.5 4.4v3M79.5 42v1" /></>,
  missing: <>{key(16, 45)}{lock(76, 34, 'd-dashed', false)}</>,
  private: <>{lock(68, 34)}{key(14, 45, 'h16v5h-5v5h-6v-5h-5z')}<path className="d-bar" d="M42 10v48" /></>,
  torn: <><path className="d-page" d="M22 8h34l12 12v20l-8 6-8-6-8 6-8-6-8 6-6-4z" /><path className="d-page" d="M22 50l6 4 8-6 8 6 8-6 8 6 8-6v12H22z" /><path className="d-line thin" d="M30 20h18M30 28h28M30 36h22" /></>,
  broken: <>{key(16, 45, 'h14l3 6-4 5h-13z')}<path className="d-metal" d="M36 34l12-1v12h-4v4h-6v-5h-5l4-5z" />{lock(78, 34)}</>,
  waiting: <>{lock(48, 34, 'd-body', false)}<path className="d-line" d="M48 24v10l7 5" /><path className="d-dash" d="M16 34a32 32 0 0 1 9-22M80 34a32 32 0 0 1-9 22" /></>,
  offline: <>{key(14, 45, 'h16v5h-5v5h-6v-5h-5z')}<path className="d-line" d="M46 22l8 24M54 22l-8 24" />{lock(78, 34)}</>,
  large: <><g transform="translate(-14 -14) scale(1.6)">{key(20, 42)}</g>{lock(84, 50, 'd-body tiny')}</>,
  'other-lock': <>{key(14, 45)}<rect className="d-body" x="60" y="17" width="34" height="34" rx="4" /><path className="d-hole" d="M71 28h12v12H71z" /></>,
  'no-lock': <>{key(14, 45)}<path className="d-body" d="M60 8h34v52H60z" /><path className="d-line thin" d="M66 8v52" /><circle className="d-hole" cx="88" cy="35" r="2.5" /></>,
  jammed: <>{lock(66, 34)}{key(24, 45, 'h17l-2 5 3 5h-7v-5h-5z')}<path className="d-line" d="M62 8l-4 6M70 7l1 7M78 10l-4 6" /></>,
  stopped: <>{key(12, 45, 'h16v5h-5v5h-6v-5h-5z')}{lock(78, 34)}<path className="d-line" d="M44 22v24M52 22v24" /></>,
  moved: <>{lock(24, 34)}<path className="d-line" d="M46 34h12M53 28l6 6-6 6" />{lock(78, 34, 'd-body')}</>,
}
export const ErrorDrawing = ({ name }: { name: Drawing }) => <svg className="drawing" viewBox="0 0 98 68" aria-hidden="true">{DRAW[name]}</svg>

/** A mistyped address and a question are not problems to report. */
const ASKS = new Set<Drawing>(['address', 'moved'])
/** The one way the site says that something went wrong: a drawing, what happened, how to fix it, and the next step. */
export function ErrorPanel({ trouble, look = 'boxed', id, children, extra }: { trouble: Pick<Trouble, 'what' | 'fix' | 'drawing' | 'command'>; look?: 'boxed' | 'inline' | 'large'; id?: string; /** Buttons. */ children?: ReactNode; extra?: ReactNode }) {
  return <div className={`trouble ${look}`} id={id} role={look === 'inline' ? 'alert' : undefined}>
    <ErrorDrawing name={trouble.drawing} />
    <div className="body"><p className="what"><Rich text={trouble.what} /></p>{trouble.fix && <p><Rich text={trouble.fix} /></p>}{trouble.command && <Command>{trouble.command}</Command>}{extra}{children && <div className="acts">{children}</div>}{FEEDBACK && !ASKS.has(trouble.drawing) && <p className="small"><OutLink href={FEEDBACK}>Report a problem</OutLink></p>}</div>
  </div>
}
