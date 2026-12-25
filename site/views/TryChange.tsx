'use client'
import { useEffect, useRef, useState } from 'react'
import type { ChangeInput } from '@samelocks/engine'
import { Actions, Button, SmallButton } from '@/components/Button'
import { Countdown } from '@/components/Countdown'
import { ErrorPanel } from '@/components/ErrorPanel'
import { Card } from '@/components/Section'
import { Busy } from '@/components/Spinner'
import { SqlEditor } from '@/components/SqlEditor'
import { describe, type ChangeSays } from '@/lib/change'
import { runChange } from '@/lib/engine'
import type { Auto } from '@/lib/repo'
import { Failed, RUN_TROUBLE, type Trouble } from '@/lib/trouble'
import { Outcome } from './Outcome'

export type Base = ChangeInput['translation']
/** What a person typed is kept while they move around the site, one draft for each app. */
const drafts = new Map<string, string>()
const START = `create policy "Anyone can read invoices"
  on public.invoices for select to anon
  using (true);
grant select on public.invoices to anon;`

interface Props { id: string; title: string; kind: 'amplify' | 'postgres'; base: Base | null; /** Why the app could not be read. */ blocked: Trouble | null; onRetry: () => void; auto: Auto | null; example: boolean }
export function TryChange({ id, title, kind, base, blocked, onRetry, auto, example }: Props) {
  const [sql, setSql] = useState(() => drafts.get(id) ?? (example ? START : '')), [says, setSays] = useState<ChangeSays | null>(null), [trouble, setTrouble] = useState<Trouble | null>(null), [asked, setAsked] = useState(false), [own, setOwn] = useState<Auto | null>(null), [empty, setEmpty] = useState(false), [edited, setEdited] = useState(false), work = useRef<AbortController | null>(null), out = useRef<HTMLDivElement>(null)
  useEffect(() => { drafts.set(id, sql) }, [id, sql])
  useEffect(() => () => work.current?.abort(), [])
  // The test starts once the app is ready, so pressing early is fine.
  useEffect(() => {
    if (!asked || !base) return
    const control = (work.current = new AbortController())
    runChange({ translation: base, change: sql }, { signal: control.signal, onAuto: setOwn })
      // An answer to SQL that is no longer in the box is thrown away.
      .then((r) => { if (work.current === control) setSays(describe(r)) }, (e: unknown) => { if (work.current === control) setTrouble(control.signal.aborted ? RUN_TROUBLE.stopped : e instanceof Failed ? e.trouble : RUN_TROUBLE.crashed) })
      .finally(() => { if (work.current === control) { setAsked(false); setOwn(null) } })
    return () => control.abort()
  }, [asked, !base])
  const shown = says ?? trouble
  useEffect(() => { if (shown && innerWidth <= 1000) out.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) }, [shown])
  const test = () => { setEmpty(!sql.trim()); if (!sql.trim()) return; setSays(null); setTrouble(null); setEdited(false); setAsked(true) }
  // An answer belongs to the SQL that was tested, so an edit takes it away.
  const edit = (v: string) => {
    if (v === sql) return
    setSql(v)
    if (v.trim()) setEmpty(false)
    if (!shown && !(asked && base)) return
    const old = work.current
    work.current = null
    old?.abort()
    setSays(null); setTrouble(null); setAsked(false); setOwn(null); setEdited(true)
  }
  const stop = () => { work.current?.abort(); setAsked(false) }
  const waiting = asked && !blocked
  return <div className="wrap try">
    <div><h1 tabIndex={-1}>Try a change</h1><p>Paste a new change to {title}’s database (a migration). We try to get in without it, then with it, and tell you if anyone new does.</p>
      <div className="push"><SqlEditor label="Your database change" value={sql} onChange={edit} hint={kind === 'amplify' ? 'It must be written for Amplify, where user IDs are text. Nothing is saved, and your deployed app is not touched.' : 'Write it as you would for your own database. Nothing is saved, and your database is not touched.'} /></div>
      {empty && <p className="push" role="alert"><strong>There is no SQL to test yet.</strong> Paste a change first.</p>}
      <div className="push"><Actions><Button busy={waiting} onClick={test}>{waiting ? 'Testing' : 'Test this change'}</Button>{waiting && <SmallButton onClick={stop}>Stop</SmallButton>}</Actions></div></div>
    <div ref={out} className="out-place" role="status">
      {blocked ? <ErrorPanel trouble={blocked}><Button onClick={onRetry}>Try again</Button></ErrorPanel>
        : waiting ? <Card className="out">{auto ?? own ? <Countdown auto={(auto ?? own)!} /> : <Busy live={false}>{base ? 'Trying to get in without this change, then with it' : `Getting ${title} ready`}</Busy>}</Card>
        : says ? <Outcome says={says} />
        : trouble ? <ErrorPanel trouble={{ ...trouble, fix: trouble.code === 'stopped' ? 'Nothing was compared.' : trouble.fix }}><Button onClick={test}>Test it again</Button></ErrorPanel>
        : edited ? <Card className="out"><h2>You changed the SQL.</h2><p className="soft">This version has not been tested yet. Test it to get an answer.</p></Card>
        : <Card className="out"><h2>The answer appears here.</h2><p className="soft">It takes about two seconds.</p></Card>}
    </div>
  </div>
}
