'use client'
import { useMemo, useState } from 'react'
import type { ChangeReport, Exposure } from '@samelocks/engine'
import type { Cell, Person, Verdict } from '@samelocks/engine/types'
import type { CheckReceipt, SavedReceipt } from '@samelocks/server'
import { Actions, LinkButton } from '@/components/Button'
import { ExposureList } from '@/components/ExposureList'
import { Keys } from '@/components/KeyPair'
import { Rich } from '@/components/Rich'
import { Band, BandHead, Card, Section, SideSection } from '@/components/Section'
import { Swap } from '@/components/Swap'
import { PeopleTabs } from '@/components/Tabs'
import { placesOn } from '@/components/HeroKeys'
import { describe } from '@/lib/change'
import { buildModel, reach, readKey } from '@/lib/model'
import { changeUrl, checkUrl } from '@/lib/source'
import { todaySummary } from '@/lib/today'
import { cap, list } from '@/lib/words'
import { Findings } from '@/views/Outcome'
import { RanBy } from './RanBy'
import { nameOf, sourceOf } from './source'

/** Only names are saved, so the reason is put together again from who got in. */
const why = (t: CheckReceipt['things'][number]) => t.raises.length ? `Anyone who signs up can ${list(t.raises)}.` : t.stranger.length ? `Anyone, even signed out, can ${list(t.stranger)}${t.kind === 'function' ? ' this' : ' rows here'}.` : t.other.length ? `Anyone who signs up can ${list(t.other)}${t.kind === 'function' ? ' this' : ' other people’s rows here'}.`
  : t.level === 'private' ? 'Only the owner got in.' : t.level === 'unknown' ? 'Part of this could not be tried.' : 'Our test users were kept out, but its rules can let in people our test rows do not cover.'
const OUTCOME = { problems: 'opens', failed: 'failed', incomplete: 'untested', review: 'review', clear: 'clear' } as const

/** What an agent, or the command line, was told. */
export function AgentResult({ receipt, day }: { receipt: CheckReceipt & Pick<SavedReceipt, 'ranBy'>; day: string }) {
  const { check, cells, status, complete, kind } = receipt, change = check === 'change', source = sourceOf(receipt.source)
  const things = useMemo(() => receipt.things.map((t): Exposure => ({ ...t, rules: [], untested: t.level === 'unknown' ? ['some'] : [], why: why(t) })), [receipt])
  const model = useMemo(() => {
    // What the migration touches comes first, so it is always on the keys. A new thing had no lock before, so nobody could open it.
    const touched = new Set(Object.entries(cells).filter(([, c]) => c.length === 3 && c[2] !== 'same').map(([k]) => readKey(k).thing)), first = (k: string) => (touched.has(readKey(k).thing) ? 0 : 1)
    return buildModel(Object.entries(cells).sort(([a], [b]) => first(a) - first(b)).map(([key, c]) => {
      const [a, b = a, v] = c as [Cell | null, Cell | null | undefined, string | undefined], at = readKey(key), outside = at.person === 'stranger' || at.person === 'other'
      const verdict: Verdict | null = !v ? null : v === 'new' ? (outside && b === 'allow' ? 'looser' : 'same') : v === 'removed' ? 'same' : v as Verdict
      return { key, ...at, before: a ?? 'deny', after: b ?? 'deny', verdict, notes: ['', ''] as [string, string] }
    }))
  }, [cells])
  const says = useMemo(() => { const grid = (i: 0 | 1) => Object.fromEntries(Object.entries(cells).flatMap(([k, c]) => (c[i] ? [[k, { result: c[i] as Cell, detail: '' }]] : []))); return change ? describe({ outcome: OUTCOME[status], before: grid(0), after: grid(1), verdicts: Object.fromEntries(Object.entries(cells).map(([k, c]) => [k, c[2]])), added: things, notes: [], errors: [], userIds: {}, callables: [] } as unknown as ChangeReport, { word: 'migration' }) : null }, [cells, change, status, things])
  const people = change ? model.people : model.people.filter((p) => p === 'stranger' || p === 'other'), [person, setPerson] = useState<Person>(people[0] ?? 'stranger'), [hot, setHot] = useState<string | null>(null)
  const head = status === 'failed' ? { title: 'The SQL did not run, so nothing was tested.', line: 'This is not a pass. The SQL has to be corrected and checked again.' }
    : says ? { title: says.title, line: status === 'clear' ? '' : says.lead } : todaySummary({ things, complete, title: nameOf(receipt.source), postgres: kind === 'postgres' })
  const line = `${cap(nameOf(receipt.source))}, checked on ${day}. ${change && status !== 'failed' ? 'This is what a new migration would change. ' : ''}${head.line}`.trim()
  return <>
    <Band labelledBy="say"><BandHead title={head.title}><p><Rich text={line} /></p></BandHead>
      {model.all.length > 0 && <PeopleTabs people={people} person={person} onChange={(p) => { setHot(null); setPerson(p) }} label="Whose key to show"><Keys model={model} person={person} single={!change} {...(change && { names: ['Before', 'After'] as [string, string], settled: true })} onHot={setHot} />
        {!change && <div className="push"><Swap at={hot} others={placesOn(model, person, true)}>{reach(model, person)}</Swap></div>}</PeopleTabs>}
      <div className="push"><Actions>{source ? <LinkButton turn href={change ? changeUrl({ source }) : checkUrl({ source, view: 'today' })}>{change ? 'Try a change to it yourself' : 'Run this check yourself'}</LinkButton> : <LinkButton turn href="/#own">Check your own app</LinkButton>}</Actions></div></Band>
    <RanBy receipt={receipt} />
    {says && status !== 'failed' && (says.rows.length > 0 || says.notes.length > 0 || says.foot) && <Section title="What the migration changes"><Card className="out plain"><Findings says={says} /></Card></Section>}
    {!change && things.length > 0 && <Section title="Every table, view and function" intro="What we managed to do to someone else’s rows."><ExposureList things={things} model={model} /></Section>}
    <SideSection title={status === 'clear' ? 'What is saved here' : 'How to fix it'}><div className="stack-s"><p>This page holds names and results, but no SQL and no code. {status === 'clear' ? 'There was nothing to fix.' : 'The agent that ran the check has the details and any fix we tested, so ask it.'}</p></div></SideSection>
  </>
}
