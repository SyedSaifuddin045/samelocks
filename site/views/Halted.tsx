'use client'
import { useEffect, useMemo, useState } from 'react'
import type { FullReport } from '@samelocks/engine'
import { Actions, Button } from '@/components/Button'
import { ErrorDrawing } from '@/components/ErrorPanel'
import { Keys } from '@/components/KeyPair'
import { Rich } from '@/components/Rich'
import { Band, BandHead } from '@/components/Section'
import { explain, fromGrids, type Model } from '@/lib/model'
import { Film } from '@/lib/playback'
import type { Run } from '@/lib/session'
import { NO_OPTIONS } from '@/lib/source'
import { onDay } from '@/lib/words'
import { Result } from './Result'

interface Recorded { recorded_at: string; report: FullReport }
/** Stopped, timed out, broken or never started. Whatever had arrived is kept, and nothing is called a pass. */
export function Halted({ run, onAgain, onOther }: { run: Run; onAgain: () => void; onOther: () => void }) {
  const t = run.trouble!, none = t.code === 'no-start', [recorded, setRecorded] = useState<Recorded | null>(null), [open, setOpen] = useState(false)
  useEffect(() => { if (none) void import('@/data/recorded.json').then((d) => setRecorded(d.default as unknown as Recorded), () => {}) }, [none])
  const n = run.cells.source.length + run.cells.target.length, so = useMemo((): Model => new Film().frame(run, run.cells.source.length, run.cells.target.length, false), [run]), old = useMemo(() => recorded && fromGrids(recorded.report.source, recorded.report.target, recorded.report.verdicts), [recorded])
  if (open && recorded) return <Result recordedOn={onDay(recorded.recorded_at)} run={{ ...run, source: { kind: 'sample', name: 'crewboard' }, options: NO_OPTIONS, repo: null, files: null, report: recorded.report, stage: 'done' }} onAccept={onAgain} onAgain={onAgain} onOther={onOther} />
  return <Band labelledBy="say">
    <BandHead title={t.what}><p><Rich text={none && recorded ? `Here is Crewboard’s recorded result instead. ${t.fix}` : t.fix} />{n > 0 && ` What had arrived is below: ${n.toLocaleString('en')} results, which is not the whole check.`}</p></BandHead>
    {none && recorded && old ? <div className="band-body stack"><p><strong>Recorded on {onDay(recorded.recorded_at)}</strong></p><Keys model={old} person="stranger" settled /><p>{explain(old, 'stranger')}</p></div>
      : so.all.length ? <div className="band-body"><Keys model={so} person="stranger" single={run.route === 'amplify' || run.route === 'postgres'} keep /></div> : <div className="band-body on-band"><ErrorDrawing name={t.drawing} /></div>}
    <div className="push"><Actions>{none && recorded && <Button onClick={() => setOpen(true)}>See the recorded result</Button>}<Button line={none} onClick={onAgain}>Run it again</Button><Button line onClick={onOther}>{t.code === 'timeout' || t.code === 'crashed' ? 'Use a sample' : 'Check another app'}</Button></Actions></div>
  </Band>
}
