'use client'
import { useRef, useState, type ReactNode } from 'react'
import { Button } from './Button'
import { CopyKeys, useCopy } from './CodeBlock'
import { Tabs } from './Tabs'

export interface TagNote { value: string; label: string; /** What is written on the tag, and copied. */ says: string; /** Where to put it. */ where: ReactNode; /** Something else to do with it. */ more?: ReactNode }
const RingAndKey = () => <><svg className="tag-key" viewBox="0 0 190 250" aria-hidden="true">
  <path className="key-metal" fillRule="evenodd" d="M18 58a45 45 0 1 1 57 43.300V108H79V116H75V238L63 248L51 238V218L63 211L51 204V190L63 183L51 176V162L63 155L51 148V116H47V108H51V101.300A45 45 0 0 1 18 58ZM51 40a12 12 0 1 0 24 0a12 12 0 1 0 -24 0Z" />
  <path className="key-line" d="M31 68A34 34 0 0 0 95 68" /><path className="key-line" d="M69 122V232" />
  <path className="key-ring" d="M63 44C74 2 160 6 168 62" />
</svg><svg className="tag-key s" viewBox="0 0 220 92" aria-hidden="true">
  <path className="key-metal" fillRule="evenodd" d="M4 30a26 26 0 1 0 52 0a26 26 0 1 0 -52 0ZM12 30a8 8 0 1 0 16 0a8 8 0 1 0 -16 0ZM55 21H58V16H63V21H206L214 30L206 39H170L166 32H160L156 39H138L134 32H128L124 39H106L102 32H96L92 39H63V44H58V39H55Z" />
  <path className="key-line" d="M70 26H202" /><path className="key-ring s" d="M20 32C-6 46 2 84 30 82" />
</svg></>
/** A tag on a key ring. What is written on it can be copied and handed to someone, or to an AI agent. */
export function KeyTag({ notes, label }: { notes: TagNote[]; label: string }) {
  const [at, setAt] = useState(notes[0]!.value), [swings, setSwings] = useState(0), box = useRef<HTMLParagraphElement>(null), note = notes.find((n) => n.value === at)!, { state, copy } = useCopy(note.says, () => box.current)
  return <Tabs value={at} onChange={(v) => { setAt(v); setSwings(swings + 1) }} label={label} items={notes}>
    <div className="tag-hang"><RingAndKey /><div className="tag-swing" key={swings}><div className="tag-card">
      <div className="tag-says">{notes.map((n) => <p key={n.value} {...(n === note ? { ref: box, className: 'on' } : { 'aria-hidden': true })}>{n.says}</p>)}</div>
      <div className="tag-foot"><Button onClick={() => { setSwings(swings + 1); void copy() }}>{state === 'copied' ? 'Copied' : 'Copy this'}</Button>{note.more}<p className="small">{note.where}</p><span className="sr" role="status">{state === 'copied' ? 'Copied' : ''}</span></div>
      {state === 'refused' && <CopyKeys />}
    </div></div></div>
  </Tabs>
}
