'use client'
import { useEffect, useState } from 'react'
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
import { stop, type Run } from '@/lib/session'
import { usePlayback, type Shown } from '@/lib/usePlayback'
import { firstPerson, headline } from '@/lib/verdict'
import { some } from '@/lib/words'
import { summaryOf } from './Result'

/** The files are still on their way. A repo is read first. */
const loading = (run: Run) => run.stage === 'running' && !!run.load && !run.translation
function words(run: Run, { phase, left, right, model }: Shown): [title: string, line: string] {
  const total = run.today ? ` of ${run.cells.source.length}` : '', files = run.files?.sql.length ?? 0
  if (loading(run)) return ['Loading the check', 'It runs in this tab, so it brings its own small Postgres database.']
  switch (phase) {
    case 'reading': return [run.stage === 'reading' && run.source.kind === 'repo' ? 'Reading the repo' : `Reading ${files ? some(files, 'migration') : 'the migrations'}`, run.stage === 'reading' ? 'We look for the files that say who can get in.' : 'Everything is loaded. Next, we build your database and try to get in.']
    case 'translated': return ['Translated', `${some(run.checklist?.found ?? 0, 'backend feature')} found. ${run.checklist?.counts.changed ?? 0} changed for Amplify.`]
    case 'original': return ['Attacking the original', `${left}${total} permissions tried on the original.`]
    case 'amplify': return ['Attacking the Amplify version', `${right}${total} permissions tried on Amplify.`]
    case 'done': return [headline(model, !!run.report?.passed), summaryOf(run, model)]
  }
}
/** The check as it happens. Every cut in the keys is a result that has already arrived. */
export function Running({ run, onResult, asked }: { run: Run; onResult: () => void; /** The person already wants the result. */ asked: boolean }) {
  const still = useStill(), shown = usePlayback(run, still), [person, setPerson] = useState<Person>('stranger'), done = shown.phase === 'done', [title, line] = words(run, shown)
  const looser = done && shown.model.all.some((p) => p.verdict === 'looser')
  // It is the stranger's key, unless someone else is the one who now gets in.
  const holder: Person = looser ? firstPerson(shown.model) : 'stranger'
  // Read aloud by step, not once for every permission.
  const [said, setSaid] = useState('')
  useEffect(() => { setSaid(done ? `${title} ${line.replaceAll('`', '')}` : title) }, [title, done])
  return <>
    <Band stopped={looser} labelledBy="say">
      <BandHead kind="top-line" title={title}><p className="tick"><Rich text={line} /></p></BandHead>
      <p className="sr" role="status">{said}</p>
      <div className="band-body"><Keys model={shown.model} person={holder} settled={done} live={!still && !done} keep={!looser} /></div>
      <div className="band-foot">{run.auto ? <Countdown auto={run.auto} /> : loading(run) ? <LoadBar load={run.load!} /> : <p>{done ? explain(shown.model, holder) : 'Both keys belong to the stranger. Each cut that appears opens a lock.'}</p>}
        <Actions>{done ? <Button onClick={onResult}>See every detail</Button> : <><Button line onClick={() => stop(run.key)}>Stop</Button>{asked ? <p role="status">We will show the result as soon as it is ready.</p> : shown.left > 0 && <Button onClick={onResult}>Skip to the result</Button>}</>}</Actions></div>
    </Band>
    <section className="wrap sec near run-chart">{shown.model.all.length > 0 && <PermissionChart model={shown.model} person={person} onPerson={setPerson} live />}</section>
  </>
}
