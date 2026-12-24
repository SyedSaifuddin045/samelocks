'use client'
import { useEffect, useRef, useState } from 'react'
import type { Person } from '@samelocks/engine/types'
import { Actions, Button } from '@/components/Button'
import { Countdown } from '@/components/Countdown'
import { Keys } from '@/components/KeyPair'
import { LoadBar } from '@/components/LoadBar'
import { PermissionChart } from '@/components/PermissionChart'
import { Rich } from '@/components/Rich'
import { Band, BandHead } from '@/components/Section'
import { useStill } from '@/lib/hooks'
import { explain } from '@/lib/model'
import { nowTrying } from '@/lib/playback'
import { stop, type Run } from '@/lib/session'
import { usePlayback, type Shown } from '@/lib/usePlayback'
import { firstPerson, headline } from '@/lib/verdict'
import { some } from '@/lib/words'
import { summaryOf } from './Result'
import { Stage, Steps } from './Stage'

/** The files are still on their way. A repo is read first. */
const loading = (run: Run) => run.stage === 'running' && !!run.load && !run.translation
function words(run: Run, { phase, left, right, model }: Shown): [title: string, line: string] {
  const total = run.today ? ` of ${run.cells.source.length}` : ''
  if (loading(run)) return ['Getting ready', 'The check runs inside this browser tab, so it brings its own small database.']
  switch (phase) {
    case 'reading': return ['Reading your app', run.stage === 'reading' ? 'We look for the files that say who can get in.' : 'Next, we make a private copy of your database and try to get in.']
    case 'translated': return ['Making the Amplify copy', `${some(run.checklist?.found ?? 0, 'feature')} found. ${run.checklist?.counts.changed ?? 0} had to change for Amplify.`]
    case 'original': return ['Trying to get into the original', `${left}${total} locks tried.`]
    case 'amplify': return ['Trying the same on Amplify', `${right}${total} locks tried.`]
    case 'done': return [headline(model, !!run.report?.passed), summaryOf(run, model)]
  }
}
/** The check as it happens. Every cut in the keys is a result that has already arrived. */
export function Running({ run, onResult, onSlow, asked, slow = false }: { /** Plays the check again, step by step. */ onSlow: () => void; slow?: boolean; run: Run; onResult: () => void; /** The person already wants the result. */ asked: boolean }) {
  const still = useStill(), bar = useRef<HTMLOListElement>(null), shown = usePlayback(run, still, slow, bar), [person, setPerson] = useState<Person>('stranger'), done = shown.phase === 'done', [title, line] = words(run, shown)
  const looser = done && shown.model.all.some((p) => p.verdict === 'looser')
  // It is the stranger's key, unless someone else is the one who now gets in.
  const holder: Person = looser ? firstPerson(shown.model) : 'stranger'
  // Read aloud by step, not once for every permission.
  const [said, setSaid] = useState('')
  useEffect(() => { setSaid(done ? `${title} ${line.replaceAll('`', '')}` : title) }, [title, done])
  const now = slow && (shown.phase === 'original' ? nowTrying(run.cells.source, shown.left) : shown.phase === 'amplify' ? nowTrying(run.cells.target, shown.right, run.cells.source) : null)
  return <div className={slow ? 'slow' : ''}>
    <Band stopped={looser} labelledBy="say">
      {slow && <Steps phase={shown.phase} ref={bar} />}
      <BandHead kind="top-line" title={title}><p className="tick"><Rich text={line} /></p></BandHead>
      <p className="sr" role="status">{said}</p>
      {slow && !done && <div className="stage"><Stage run={run} phase={loading(run) ? 'reading' : shown.phase} now={now || null} /></div>}
      <div className="band-body"><Keys model={shown.model} person={holder} settled={done} live={!still && !done} keep={!looser} /></div>
      <div className="band-foot">{run.auto ? <Countdown auto={run.auto} /> : loading(run) ? <LoadBar load={run.load!} /> : <p>{done ? explain(shown.model, holder) : 'Both keys belong to the stranger. Each cut that appears opens a lock.'}</p>}
        <Actions>{done ? <><Button onClick={onResult}>See every detail</Button><Button line onClick={onSlow}>{slow ? 'Watch it again' : 'Watch it step by step'}</Button></> : <><Button line onClick={() => stop(run.key)}>Stop</Button>{asked ? <p role="status">We will show the result as soon as it is ready.</p> : shown.left > 0 && <Button onClick={onResult}>Skip to the result</Button>}</>}</Actions></div>
    </Band>
    <section className="wrap sec near run-chart">{shown.model.all.length > 0 && <PermissionChart model={shown.model} person={person} onPerson={setPerson} live />}</section>
  </div>
}
