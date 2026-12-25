'use client'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { NavLink } from '@/components/Button'
import { Boundary } from '@/components/Boundary'
import { AppForm, type Way } from '@/components/AppForm'
import { Samples } from '@/components/Samples'
import { Ask, Section } from '@/components/Section'
import { Shell, TODAY } from '@/components/Shell'
import { readAddress } from '@/lib/address'
import { useStepFocus, useTitle } from '@/lib/hooks'
import { begin, unplay, useRun } from '@/lib/session'
import { NO_OPTIONS, changeUrl, checkUrl, readPlace, titleOf } from '@/lib/source'
import { TROUBLE, type Trouble } from '@/lib/trouble'
import { Halted } from '@/views/Halted'
import { Result } from '@/views/Result'
import { Running } from '@/views/Running'
import { Today, Trying } from '@/views/Today'

export const Own = ({ start = '', first = null, asking = false, way = 'github' }: { start?: string; first?: Trouble | null; asking?: boolean; way?: Way }) => <><Ask title="Check your own app"><AppForm key={start + first?.code} way={way} start={start} trouble={first} asking={asking} /></Ask><Section title={first ? 'The samples still work' : 'Or try a sample'}><Samples /></Section></>

/** Everything from "checking" to "result". The address says what to check and which part to show. */
export function CheckPage() {
  const params = useSearchParams(), router = useRouter(), place = readPlace(params), run = useRun(place?.source ?? null, place?.options ?? NO_OPTIONS), [take, setTake] = useState(0)
  const title = place ? titleOf(place.source) : '', only = run?.route === 'amplify' || run?.route === 'postgres', today = only || place?.view === 'today'
  const step = !place || !run ? 'none' : run.stage === 'trouble' || run.stage === 'ask' ? run.stage : today ? (run.today && (!only || run.stage === 'done') ? 'today' : 'trying') : place.view === 'result' && run.stage === 'done' ? 'result' : 'running'
  useStepFocus(step === 'none' ? 'running' : step)
  useTitle(!place ? 'Check your own app' : step === 'result' ? `${title} result` : step === 'today' ? `Who can get into ${title} today` : step === 'trouble' ? `${title} was not checked` : `Checking ${title}`)
  const gone = run?.stage === 'moved'
  useEffect(() => { if (gone && place) router.replace(changeUrl({ source: place.source })) }, [gone])

  if (!place) { const typed = params.get('repo'), read = typed ? readAddress(typed) : null; return <Shell nav={<NavLink href="/how-we-know">How we know</NavLink>}><Own start={typed ?? ''} first={read && 'problem' in read ? TROUBLE[read.problem] : null} /></Shell> }
  // Another part of the same page, so nothing is asked of the server and it works offline too. Next.js follows the address.
  const go = (change: Partial<typeof place>) => history.pushState(null, '', checkUrl({ ...place, ...change })), again = () => void begin(place.source, place.options, { fresh: true }), other = () => router.push('/#own')
  const repoTrouble = run?.stage === 'trouble' && place.source.kind !== 'sample' && !run.files
  const asks = repoTrouble || step === 'ask', how = <NavLink href="/how-we-know">How we know</NavLink>
  return <Shell {...(asks ? { nav: how } : { here: step === 'today' || step === 'trying' ? TODAY : title })}><Boundary>
    {!run || step === 'none' ? <div className="blank" />
      : repoTrouble ? <Own start={place.source.kind === 'repo' ? place.source.address : ''} first={run.trouble} way={place.source.kind === 'database' ? 'link' : 'github'} />
      : step === 'ask' ? <Own start={place.source.kind === 'repo' ? place.source.address : ''} asking />
      : step === 'trouble' ? <Halted run={run} onAgain={again} onOther={other} />
      : step === 'trying' ? <Trying run={run} />
      : step === 'today' ? <Today run={run} onCompare={() => go({ view: 'compare' })} onRole={(as) => (as === place.options.as ? again() : go({ options: { ...place.options, as } }))} onAgain={again} onOther={other} />
      : step === 'result' ? <Result key={run.key} run={run} onAccept={(accept) => go({ view: 'compare', options: { ...place.options, accept } })} onAgain={again} onOther={other} />
      : <Running key={`${run.key} ${place.slow} ${take}`} run={run} slow={place.slow} onSlow={() => { unplay(run.key); setTake(take + 1); go({ slow: true }) }} asked={place.view === 'result'} onResult={() => go({ view: 'result', slow: false })} />}
  </Boundary></Shell>
}
