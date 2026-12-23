'use client'
import { useMemo } from 'react'
import type { Receipt } from '@samelocks/server'
import { Actions, LinkButton } from '@/components/Button'
import { featureCounts } from '@/components/Checklist'
import { PermissionChart } from '@/components/PermissionChart'
import { PermissionDetail } from '@/components/PermissionDetail'
import { Rich } from '@/components/Rich'
import { Band, BandHead, Notice, Section, SideSection } from '@/components/Section'
import { TABLE_ACTS } from '@/lib/words'
import { explain, fromCells } from '@/lib/model'
import { checkUrl, titleOf } from '@/lib/source'
import { headline, summary } from '@/lib/verdict'
import { useComparison } from '@/views/Result'
import { sourceOf } from './source'

/** A saved result. It shows what one browser reported, and always offers to run the check again. */
export function SharedResult({ receipt, day }: { receipt: Receipt; day: string }) {
  const model = useMemo(() => fromCells(receipt.cells), [receipt]), c = useComparison(model, receipt.passed), source = sourceOf(receipt.source), k = receipt.checklist
  const open = model.things.filter((t) => TABLE_ACTS.every((a) => t.cells.stranger?.[a]?.before === 'allow')).map((t) => t.name)
  const line = c.outcome === 'looser' ? 'They could not do this before the move, so there was no download.' : summary(model, receipt.passed, { openTables: open })
  return <>
    <Band stopped={c.outcome === 'looser'} labelledBy="say"><BandHead title={headline(model, receipt.passed)}><p>{titleOf(source)}, checked on {day}. <Rich text={line} /></p></BandHead>{c.keys}
      <div className="band-foot"><p aria-live="polite">{explain(model, c.person)}</p><Actions><LinkButton href={checkUrl({ source })}>Run this check yourself</LinkButton></Actions></div></Band>
    <section className="wrap sec near"><Notice strong title="This is what the visitor’s browser reported"><p>SameLocks did not verify it on a server. Run the check yourself to be sure.{receipt.source.kind === 'sample' ? ' It takes about a second.' : ' The app may have changed since.'}</p></Notice></section>
    <Section title="Every permission" intro="Select a lock to see what happened on each side." tools={c.chart.tools}><PermissionChart model={model} person={c.person} onPerson={c.setPerson} onOpen={c.setAt} {...c.chart} /></Section>
    <SideSection title="Nothing lost"><div className="stack-s"><p>{featureCounts({ found: k.carried + k.changed + k['needs-you'] + k['could-not-read'], counts: k })}</p><p className="soft">This page holds no SQL and no code, so the details are not here.</p></div></SideSection>
    <PermissionDetail model={model} at={c.at} onMove={c.setAt} onClose={() => c.setAt(null)} />
  </>
}
