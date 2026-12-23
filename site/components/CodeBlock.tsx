'use client'
import { useRef, useState, type ReactNode } from 'react'
import { Button } from './Button'

/** SQL as plain text. Marked parts are given as ranges, never as markup. */
export function CodeBlock({ children, label, marks = [] }: { children: string; label?: string; marks?: [from: number, to: number][] }) {
  const out: ReactNode[] = []
  let at = 0
  for (const [a, b] of marks) { if (a > at) out.push(children.slice(at, a)); out.push(<mark key={a}>{children.slice(a, b)}</mark>); at = b }
  out.push(children.slice(at))
  return <pre className="sql" tabIndex={0} role="group" aria-label={label ?? 'SQL'}>{out}</pre>
}

/** Copies text. If the browser refuses, it selects the text and says which keys to press. */
export function useCopy(text: string, find: () => HTMLElement | null) {
  const [state, setState] = useState<'idle' | 'copied' | 'refused'>('idle'), timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const copy = async () => {
    clearTimeout(timer.current)
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
      timer.current = setTimeout(() => setState('idle'), 1800)
    } catch {
      const el = find()
      if (el instanceof HTMLInputElement) { el.focus(); el.select() }
      else if (el) { const range = document.createRange(); range.selectNodeContents(el); const s = getSelection(); s?.removeAllRanges(); s?.addRange(range) }
      setState('refused')
    }
  }
  return { state, copy }
}
export const CopyKeys = () => <p className="small" role="status">Your browser refused to copy. The text is selected, so press {typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.userAgent) ? '⌘ C' : 'Ctrl C'}.</p>

export function CopyCode({ children, label, action = 'Copy this SQL' }: { children: string; label?: string; action?: string }) {
  const box = useRef<HTMLDivElement>(null), { state, copy } = useCopy(children, () => box.current?.querySelector('pre') ?? null)
  return <><div ref={box}><CodeBlock {...(label && { label })}>{children}</CodeBlock></div><div className="stack-s"><Button onClick={copy}>{state === 'copied' ? 'Copied' : action}</Button><span className="sr" role="status">{state === 'copied' ? 'Copied' : ''}</span>{state === 'refused' && <CopyKeys />}</div></>
}
/** One command to run in a terminal. */
export function Command({ children }: { children: string }) {
  const box = useRef<HTMLElement>(null), { state, copy } = useCopy(children, () => box.current)
  return <div className="stack-s"><div className="cmd"><code ref={box}>{children}</code><button type="button" onClick={copy}>{state === 'copied' ? 'Copied' : 'Copy'}</button></div>{state === 'refused' && <CopyKeys />}</div>
}
