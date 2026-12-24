'use client'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Suspense, useMemo, useState } from 'react'
import type { Person } from '@samelocks/engine/types'
import { Boundary } from '@/components/Boundary'
import { Actions, Button } from '@/components/Button'
import { ErrorDrawing } from '@/components/ErrorPanel'
import { Probing } from '@/components/Probing'
import { PermissionChart, type Sides } from '@/components/PermissionChart'
import { PermissionDetail } from '@/components/PermissionDetail'
import { Rich } from '@/components/Rich'
import { Band, BandHead, Section } from '@/components/Section'
import { SampleLink } from '@/components/SampleLink'
import { Shell } from '@/components/Shell'
import { Busy } from '@/components/Spinner'
import { useSecondsTo } from '@/lib/hooks'
import { liveModel, liveSays, useLive } from '@/lib/live'
import type { Permission } from '@/lib/model'
import { checkUrl, readPlace } from '@/lib/source'
import { firstPerson } from '@/lib/verdict'
import { atMinute, some } from '@/lib/words'

const SIDES: Sides = ['Expected', 'AWS', 'Does not match', 'AWS let someone in'], CHECK = '/check?sample=crewboard'
const explain = (p: Permission) => (p.verdict === 'same' ? 'AWS did what the browser check said it would.' : p.verdict === 'untested' ? 'AWS gave no clear answer here, so this does not count as a match.' : p.verdict === 'looser' ? 'AWS let them in, and the browser check expected a refusal. Trust AWS over our simulation.' : 'AWS did not do what the browser check expected. Trust AWS over our simulation.')

const HOME = <Link href={`${CHECK}&view=result`}>Crewboard’s result</Link>
/** Back to the check the person came from, whichever app it was. Opened by itself, there is nothing to go back to. */
function Back() { const from = readPlace(useSearchParams()); return from ? <Link href={checkUrl({ ...from, view: 'result' })}>Back to the result</Link> : HOME }

export function LivePage() {
  const { live, attack, reload } = useLive(), { state, problem } = live, last = state?.last ?? null, model = useMemo(() => liveModel(state), [state]), says = model && liveSays(model), [chosen, setPerson] = useState<Person | null>(null), person = chosen ?? (says?.open ? firstPerson(model!) : 'stranger'), [at, setAt] = useState<string | null>(null)
  const wait = useSecondsTo(state?.next_at ? Date.parse(state.next_at) : null), running = live.asked || state?.state === 'running', on = last && atMinute(last.finished_at)
  const next = wait ? <Button disabled>Next check in {wait > 60 ? some(Math.ceil(wait / 60), 'minute') : some(wait, 'second')}</Button> : <Button onClick={attack}>{last ? 'Attack it again now' : 'Attack it now'}</Button>
  const facts = last && <dl className="when"><div><dt>Finished</dt><dd>{on}</dd></div><div><dt>Took</dt><dd>{some(Math.max(1, Math.round(last.result.ms / 1000)), 'second')}</dd></div></dl>
  const [title, line, below] = problem === 'unavailable' ? ['The live check is not set up here.', 'This copy of the site has no deployed app to attack. The check in your browser still works.', <SampleLink key="a" href={CHECK}>Check Crewboard</SampleLink>]
    : problem === 'failed' && !running ? ['We could not reach the live check.', `We tried again by ourselves, and got no answer.${last ? ` The last result, from ${on}, is below.` : ''} The rest of the site still works.`, <Button key="a" onClick={reload}>Try again</Button>]
    : !state && !running ? ['Looking for the last check.', 'This takes a moment.', <Busy key="a">Asking the server</Busy>]
    : running ? ['Attacking the deployed app.', 'This takes a few seconds. It adds its own rows, tries everything, then deletes them.', <Busy key="a">Trying each table as a stranger, another user and the owner</Busy>]
    : state!.state === 'failed' ? ['The live check did not finish.', last ? `This is the last one that did: ${says!.short}. The rest of the site still works.` : 'No earlier check finished either, so there is nothing to show yet. The rest of the site still works.', next]
    : !last ? ['No check has finished yet.', 'Start one now. It takes a few seconds.', next]
    : [says!.title, live.late ? 'A new check can start every 10 minutes, for everyone together. This is the last one.' + (says!.open ? ` ${says!.line}` : '') : says!.line, next]
  const broken = problem || (state?.state === 'failed' && !running)
  return <Shell here="Crewboard on AWS" nav={<Suspense fallback={HOME}><Back /></Suspense>}><Boundary>
    <Band stopped={!!says?.open && !running && !problem && state?.state !== 'failed'} labelledBy="say"><BandHead title={title}><p><Rich text={line} /></p></BandHead>
      {broken && !last && <div className="band-body on-band"><ErrorDrawing name={problem === 'unavailable' ? 'missing' : 'broken'} /></div>}
      {running && !model && <div className="band-body on-band"><Probing /></div>}
      {running ? last && <p className="gap-s">Below is the last run, from {on}.</p> : !problem && facts}
      <p className="sr" role="status">{state || problem ? title : ''}</p>
      <div className="push"><Actions>{below}</Actions></div></Band>
    {model && <Section title="What we expected, and what AWS did" intro="Tables only. Two ordinary accounts and no admin access."><div className={running ? 'probing' : ''}><PermissionChart model={model} person={person} onPerson={setPerson} onOpen={setAt} sides={SIDES} /></div></Section>}
    {model && <PermissionDetail model={model} at={at} onMove={setAt} onClose={() => setAt(null)} sides={SIDES} explain={explain} />}
  </Boundary></Shell>
}
