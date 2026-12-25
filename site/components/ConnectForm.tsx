'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState } from 'react'
import { LIVE_QUERY, type LiveDatabase } from '@samelocks/engine/live'
import { connect, readPasted } from '@/lib/connect'
import { keepDatabase } from '@/lib/session'
import { checkUrl } from '@/lib/source'
import { Failed, TROUBLE, type Trouble } from '@/lib/trouble'
import { Button, SmallButton } from './Button'
import { useCopy, CopyKeys } from './CodeBlock'
import { Disclosure } from './Disclosure'
import { ErrorPanel } from './ErrorPanel'
import { Field } from './Field'

/** Opens the check for a database that was just read. */
function useOpen() { const router = useRouter(); return (live: LiveDatabase) => router.push(checkUrl({ source: keepDatabase(live), view: 'today' })) }
const troubleOf = (e: unknown) => (e instanceof Failed ? e.trouble : TROUBLE.failed)

/** A link to a database. It goes to our server once, and the field is emptied as soon as it worked. */
export function LinkForm({ first = null }: { first?: Trouble | null }) {
  const open = useOpen(), field = useRef<HTMLInputElement>(null), work = useRef<AbortController | null>(null), [text, setText] = useState(''), [trouble, setTrouble] = useState(first), [busy, setBusy] = useState(false), [seen, setSeen] = useState(false)
  useEffect(() => () => work.current?.abort(), [])
  const go = async () => {
    const control = (work.current = new AbortController())
    setTrouble(null); setBusy(true)
    try { const live = await connect(text, { signal: control.signal }); setText(''); open(live) }
    catch (e) { if (control.signal.aborted) return; setBusy(false); setTrouble(troubleOf(e)); field.current?.focus() }
  }
  return <form noValidate className="stack" onSubmit={(e) => { e.preventDefault(); if (!busy) void go() }}>
    <Field ref={field} label="Link to your database" type={seen ? 'text' : 'password'} name="database-link" autoComplete="off" autoCapitalize="none" spellCheck={false} data-1p-ignore data-lpignore="true" placeholder="postgresql://name:password@address:5432/postgres" value={text} readOnly={busy}
      onChange={(e) => { setText(e.target.value); setTrouble(null) }} action={<Button type="submit" data-check busy={busy}>{busy ? 'Reading your database' : 'Check this database'}</Button>}
      error={trouble ? <ErrorPanel look="inline" id="link-error" trouble={trouble}>{trouble.again && <Button line onClick={go}>Try again</Button>}</ErrorPanel> : undefined} errorId="link-error"
      hint="We read how your tables are set up and locked. We do not read the rows in them or change anything. The link is used once and never saved." />
    <div className="acts"><SmallButton onClick={() => setSeen(!seen)}>{seen ? 'Hide the link' : 'Show the link'}</SmallButton>{busy && <SmallButton onClick={() => { work.current?.abort(); setBusy(false) }}>Cancel</SmallButton>}</div>
    <div className="more-help"><Disclosure title="Where do I find this link?"><ul className="numbered"><li><strong>Supabase:</strong> open your project, press <strong>Connect</strong> at the top, and copy the “Session pooler” link. Put your database password where it says <code>[YOUR-PASSWORD]</code>.</li><li><strong>Neon, Amazon RDS and others:</strong> look for “Connection string” or “Connection details”. It starts with <code>postgresql://</code>.</li><li><strong>Not comfortable sharing it?</strong> Choose “Copy and paste” above. It needs no password.</li></ul></Disclosure></div>
  </form>
}

/** The way without a password: they ask their own database, and bring us the answer. */
export function PasteForm() {
  const open = useOpen(), id = useId(), field = useRef<HTMLTextAreaElement>(null), query = useRef<HTMLPreElement>(null), [text, setText] = useState(''), [trouble, setTrouble] = useState<Trouble | null>(null), { state, copy } = useCopy(LIVE_QUERY, () => query.current)
  const go = () => { try { open(readPasted(text)) } catch (e) { setTrouble(troubleOf(e)); field.current?.focus() } }
  return <form noValidate className="paste" onSubmit={(e) => { e.preventDefault(); go() }}>
    <ol>
      <li><h3>Copy our question</h3><p className="soft">It asks your database how its tables are set up and locked. It does not read your rows or change anything.</p><div className="stack-s"><Button line onClick={copy}>{state === 'copied' ? 'Copied' : 'Copy the question'}</Button><span className="sr" role="status">{state === 'copied' ? 'Copied' : ''}</span>{state === 'refused' && <CopyKeys />}<div className="more-help"><Disclosure title="Read it first"><pre className="sql query" tabIndex={0} ref={query} role="group" aria-label="The question">{LIVE_QUERY}</pre></Disclosure></div></div></li>
      <li><h3>Ask your database</h3><p className="soft">In Supabase, open <strong>SQL Editor</strong>, paste it and press <strong>Run</strong>. Any other Postgres database has a place to run SQL too. You get one box back. Copy everything in it.</p></li>
      <li><h3><label htmlFor={id}>Paste the answer here</label></h3><textarea id={id} ref={field} className="input area" rows={5} spellCheck={false} autoComplete="off" value={text} onChange={(e) => { setText(e.target.value); setTrouble(null) }} placeholder={'{"samelocks": 1, …}'} aria-invalid={trouble ? true : undefined} aria-describedby={trouble ? 'paste-error' : `${id}h`} />
        {trouble && <ErrorPanel look="inline" id="paste-error" trouble={trouble} />}<p className="hint" id={`${id}h`}>This stays in your browser. Nothing is sent to us.</p><div><Button type="submit" data-check>Check this database</Button></div></li>
    </ol>
  </form>
}
