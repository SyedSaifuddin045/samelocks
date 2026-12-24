'use client'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'

/** A box for SQL. It is a plain text box until the editor has loaded, and stays one if that fails. */
export function SqlEditor({ label, value, onChange, hint }: { label: string; value: string; onChange: (sql: string) => void; hint?: ReactNode }) {
  const id = useId(), place = useRef<HTMLDivElement>(null), plain = useRef<HTMLTextAreaElement>(null), [ready, setReady] = useState(false), change = useRef(onChange), text = useRef(value), view = useRef<{ set(v: string): void; destroy(): void } | null>(null)
  change.current = onChange
  text.current = value
  useEffect(() => {
    let gone = false
    void import('@/lib/editor').then(({ openEditor }) => {
      if (gone || !place.current) return
      const had = document.activeElement === plain.current, at = plain.current?.selectionStart ?? 0
      view.current = openEditor(place.current, { label: `${id}l`, hint: `${id}h`, value: text.current, onChange: (v) => { text.current = v; change.current(v) }, ...(had && { focusAt: at }) })
      // At once, so that the two boxes are never on the page together.
      flushSync(() => setReady(true))
    }).catch(() => {})
    return () => { gone = true; view.current?.destroy(); view.current = null }
  }, [])
  useEffect(() => { view.current?.set(value) }, [value])
  return <div className="field">
    <label id={`${id}l`} htmlFor={ready ? undefined : id}>{label}</label>
    <div className="editor"><div ref={place} />{!ready && <textarea id={id} ref={plain} spellCheck={false} autoCapitalize="none" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={hint ? `${id}h` : undefined} />}</div>
    {hint && <p className="hint" id={`${id}h`}>{hint}</p>}
  </div>
}
