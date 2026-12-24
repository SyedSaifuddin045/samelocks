'use client'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect } from 'react'
import type { PostgresReport } from '@samelocks/engine'
import { Boundary } from '@/components/Boundary'
import { LinkButton } from '@/components/Button'
import { LinkRow, LinkRows } from '@/components/Section'
import { Shell } from '@/components/Shell'
import { useStepFocus, useTitle } from '@/lib/hooks'
import { FILES, checkFiles, checkMoved, useMove, type Move } from '@/lib/move'
import { begin, useRun, type Run } from '@/lib/session'
import { changeUrl, checkUrl, readPlace, titleOf, type Place } from '@/lib/source'
import { RUN_TROUBLE } from '@/lib/trouble'
import { Moved } from '@/views/Moved'
import { TryChange, type Base } from '@/views/TryChange'

/** The app a change is tried on. Checking it again gives it to us, when it is not already here. */
const baseOf = (run: Run | null): Base | null => (!run ? null : run.project ? (run.project.project as Base) : (run.translation as Base | null))
const NOT_READY = { ...RUN_TROUBLE.crashed, what: 'We could not get this app ready.', fix: 'Its new migrations have to run first. Look at what changed since the move.' }

function TryRun({ place }: { place: Place }) {
  const key = place.source.kind === 'repo' ? place.source.address : '', run = useRun(place.source, place.options), move = useMove(key), moved = run?.stage === 'moved' || run?.stage === 'ask'
  // Reading the repo again also drops what we found in its migrations, so this one retry serves both.
  useEffect(() => { if (moved) checkMoved(key) }, [moved, key])
  const base = moved ? settled(move) : baseOf(run), blocked = moved ? stuck(move) : run?.stage === 'trouble' && !base ? run.trouble : (run?.project as PostgresReport | null)?.problem ? { ...NOT_READY, fix: (run!.project as PostgresReport).problem!.why } : null
  return <TryChange key={run?.key ?? ''} id={titleOf(place.source)} title={titleOf(place.source)} kind={run?.route === 'postgres' ? 'postgres' : 'amplify'} base={base} blocked={blocked} onRetry={() => void begin(place.source, place.options, { fresh: true })} auto={(moved ? move?.auto : run?.auto) ?? null} example={place.source.kind === 'sample' && place.source.name === 'crewboard'} />
}
const settled = (m: Move | null) => (m && (m.stage === 'done' || m.stage === 'none') ? m.base : null)
const stuck = (m: Move | null) => (!m ? null : m.stage === 'trouble' ? m.trouble : ['no-file', 'bad-file', 'edited'].includes(m.stage) || (m.stage === 'done' && !m.base) ? NOT_READY : null)

export function ChangePage() {
  const params = useSearchParams(), router = useRouter(), place = readPlace(params), trying = params.has('try'), files = params.has('files'), key = place?.source.kind === 'repo' ? place.source.address : FILES
  const move = useMove(key), sample = place?.source.kind === 'sample', tryIt = trying && (place || (files && move))
  useEffect(() => { if (place?.source.kind === 'repo' && !trying && !move) checkMoved(key) }, [key, trying, !move])
  const step = tryIt ? 'try' : (move?.stage ?? 'start')
  useStepFocus(step)
  useTitle(tryIt ? 'Try a change' : step === 'done' || step === 'none' ? 'What changed since the move' : 'Check what changed')
  // A sample has no history of its own, so the only thing to do with one is to try a change.
  useEffect(() => { if (sample && !trying) router.replace(changeUrl({ source: place!.source, trying: true })) }, [sample, trying])
  const pick = (picked: File[]) => { if (!picked.length) return; checkFiles(picked); if (!files || trying || place) router.push('/change?files=1') }
  return <Shell here={place && tryIt ? titleOf(place.source) : 'After the move'} {...(!tryIt ? { nav: <Link href="/#own">Check another<span className="xs">&nbsp;app</span></Link> } : { nav: place && !(move && !sample) ? <Link href={checkUrl({ source: place.source, options: place.options, view: 'result' })}>Back to the result</Link> : <Link href={place ? changeUrl({ source: place.source }) : '/change?files=1'}>Back to what changed</Link> })}><Boundary>
    {tryIt ? place ? <TryRun key={changeUrl(place)} place={place} /> : <TryChange id="files" title="your app" kind="amplify" base={settled(move)} blocked={stuck(move)} onRetry={() => router.push('/change?files=1')} auto={move?.auto ?? null} example={false} />
      : sample ? <div className="blank-page" />
      : <Moved move={place || files ? move : null} source={place?.source ?? null} lost={files && !move} onRepo={(source) => { if (source.kind === 'repo') checkMoved(source.address, { again: true }); router.push(changeUrl({ source })) }} onFiles={pick} onAgain={() => checkMoved(key, { fresh: true })} onTry={() => router.push(place ? changeUrl({ source: place.source, trying: true }) : '/change?files=1&try=1')} />}
    {(tryIt || !sample) && <LinkRows><LinkRow title="Does an AI agent write your migrations?" action={<LinkButton line href="/agents">Set up your agent</LinkButton>}>It can run this check by itself, before it changes your database.</LinkRow></LinkRows>}
  </Boundary></Shell>
}
