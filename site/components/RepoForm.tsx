'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { RepoFiles } from '@samelocks/server'
import { readAddress } from '@/lib/address'
import { choose, readRepo, type Auto } from '@/lib/repo'
import { keepRepo, wasRead } from '@/lib/session'
import { NO_OPTIONS, changeUrl, checkUrl, type Source } from '@/lib/source'
import { Failed, TROUBLE, type Trouble } from '@/lib/trouble'
import { Button, TextButton } from './Button'
import { Countdown } from './Countdown'
import { ErrorPanel } from './ErrorPanel'
import { Field } from './Field'

interface Props {
  start?: string
  first?: Trouble | null
  action?: string
  hint?: ReactNode
  /** Handles the repo itself, instead of opening the check that fits it. */
  onRepo?: (source: Source, repo: RepoFiles) => void
  /** What to show under the field in place of an error. */
  notice?: ReactNode
  asking?: boolean
}
/** Reads a public repo where the person typed its address, and keeps what they typed whatever happens. */
export function RepoForm({ start = '', first = null, action = 'Check this app', hint, onRepo, notice, asking = false }: Props) {
  const router = useRouter(), field = useRef<HTMLInputElement>(null), work = useRef<AbortController | null>(null)
  const [text, setText] = useState(start), [trouble, setTrouble] = useState<Trouble | null>(first), [auto, setAuto] = useState<Auto | null>(null), [busy, setBusy] = useState(false), [moved, setMoved] = useState<Source | null>(asking && start ? { kind: 'repo', address: start } : null), [quiet, setQuiet] = useState(false)
  useEffect(() => () => work.current?.abort(), [])

  const go = async () => {
    work.current?.abort()
    const read = readAddress(text)
    setMoved(null); setQuiet(true)
    if ('problem' in read) { setTrouble(TROUBLE[read.problem]); field.current?.focus(); return }
    const control = (work.current = new AbortController()), source: Source = { kind: 'repo', address: read.address }
    setText(read.address); setTrouble(null); setBusy(true)
    try {
      const repo = await readRepo(read.address, { signal: control.signal, onAuto: setAuto, fresh: !!trouble || wasRead(read.address) })
      keepRepo(read.address, repo)
      if (onRepo) { setBusy(false); return onRepo(source, repo) }
      const route = choose(repo)
      if (route === 'ask') { setBusy(false); setMoved(source) }
      else if (route === 'moved') router.push(changeUrl({ source }))
      else if (route) router.push(checkUrl({ source, view: 'today' }))
      else throw new Failed(TROUBLE.unreadable)
    } catch (e) {
      if (control.signal.aborted) return
      setBusy(false); setAuto(null)
      setTrouble(e instanceof Failed ? e.trouble : TROUBLE.failed)
    }
  }
  const cancel = () => { work.current?.abort(); setBusy(false); setAuto(null) }
  const under = trouble ? <ErrorPanel look="inline" id="repo-error" trouble={trouble}>{trouble.again && <Button line onClick={go}>Try again</Button>}</ErrorPanel>
    : moved ? <ErrorPanel look="inline" id="repo-error" trouble={{ what: 'This app was already moved to Amplify. Which do you want to check?', fix: '', drawing: 'moved' }}><Button onClick={() => router.push(changeUrl({ source: moved }))}>What changed since the move</Button><Button line onClick={() => router.push(checkUrl({ source: moved, view: 'today', options: { ...NO_OPTIONS, original: true } }))}>The original again</Button></ErrorPanel>
    : !quiet ? notice : null
  return <form noValidate onSubmit={(e) => { e.preventDefault(); if (!busy) void go() }}>
    <Field ref={field} label="Your public GitHub repo" name="repo" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="github.com/someone/their-app" value={text} readOnly={busy}
      onChange={(e) => { setText(e.target.value); if (trouble && !trouble.again) setTrouble(null) }}
      action={<Button type="submit" data-check busy={busy}>{busy ? 'Reading the repo' : action}</Button>}
      error={trouble ? under : undefined} errorId="repo-error" hint={hint ?? 'Works with Supabase, AWS Amplify and other Postgres apps that keep their access rules in the repo. Your code is read, never run.'} />
    {!trouble && under}
    {busy && <div className="line-in">{auto && <Countdown auto={auto} />}<TextButton onClick={cancel}>Cancel</TextButton></div>}
  </form>
}
