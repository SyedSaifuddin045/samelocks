'use client'
import { useState, type ReactNode } from 'react'
import recorded from '@/data/recorded.json'
import { Broken } from '@/components/Boundary'
import { Actions, Button, LinkButton, SmallButton } from '@/components/Button'
import { Checklist } from '@/components/Checklist'
import { CodeBlock, Command, CopyCode, CopyKeys } from '@/components/CodeBlock'
import { Countdown } from '@/components/Countdown'
import { Dialog } from '@/components/Dialog'
import { Disclosure } from '@/components/Disclosure'
import { ErrorPanel } from '@/components/ErrorPanel'
import { ExposureList, QuietList } from '@/components/ExposureList'
import { Field, FileButton, Search, Select, Switch } from '@/components/Field'
import { FixCard } from '@/components/FixCard'
import { KeyPair, KeySingle } from '@/components/KeyPair'
import { LoadErrors } from '@/components/LoadErrors'
import { Lock } from '@/components/Lock'
import { LockCutaway } from '@/components/LockCutaway'
import { PermissionChart, useChartTools } from '@/components/PermissionChart'
import { Answers } from '@/components/Answers'
import { KeyTag } from '@/components/KeyTag'
import { PermissionDetail } from '@/components/PermissionDetail'
import { RepoForm } from '@/components/RepoForm'
import { Rich } from '@/components/Rich'
import { Samples } from '@/components/Samples'
import { Ask, Band, BandHead, Card, LinkRow, LinkRows, Notice, Section, SideSection } from '@/components/Section'
import { Shell } from '@/components/Shell'
import { Busy } from '@/components/Spinner'
import { SqlEditor } from '@/components/SqlEditor'
import { PeopleTabs, Tabs } from '@/components/Tabs'
import { Swap } from '@/components/Swap'
import { TryLock } from '@/components/TryLock'
import { Tag } from '@/components/Tag'
import type { FullReport, Level } from '@samelocks/engine'
import type { Person } from '@samelocks/engine/types'
import { useAlive } from '@/lib/hooks'
import { cutsFor, fromGrid, fromGrids, type Cut } from '@/lib/model'
import { RUN_TROUBLE, TROUBLE } from '@/lib/trouble'
import { LEVEL, TABLE_ACTS, VERB, type Half } from '@/lib/words'

const report = recorded.report as unknown as FullReport, model = fromGrids(report.source, report.target, report.verdicts), today = fromGrid(report.source), LABELS = TABLE_ACTS.map((a) => VERB[a]), HALVES: Half[] = ['allow', 'deny', 'untested', 'pending']
const LOOSER: Cut[] = [{ thing: 'jobs', before: 'deny', after: 'allow', verdict: 'looser' }, { thing: 'jobs', before: 'allow', after: 'allow', verdict: 'same' }, { thing: 'jobs', before: 'untested', after: 'untested', verdict: 'untested' }, { thing: 'jobs', before: 'pending', after: 'pending', verdict: null }, { thing: 'notes', before: 'allow', after: 'deny', verdict: 'stricter' }, { thing: 'notes', before: 'deny', after: 'deny', verdict: 'same' }]
function Clocks() { const [now] = useState(() => Date.now()); return <><Countdown auto={{ says: 'Too many requests. We will try once more by ourselves.', from: now, until: now + 60_000 }} /><Countdown auto={{ says: 'You are offline.', from: now, until: null }} /></> }
const Part = ({ name, children }: { name: string; children: ReactNode }) => <SideSection title={name}><div className="stack">{children}</div></SideSection>

export function PartsPage() {
  const [person, setPerson] = useState<Person>('stranger'), [on, setOn] = useState(true), [find, setFind] = useState(''), [tab, setTab] = useState('one'), [dialog, setDialog] = useState<'modal' | 'drawer' | null>(null), [at, setAt] = useState<string | null>(null), [sql, setSql] = useState('select 1;'), chart = useChartTools(model), alive = useAlive()
  return <Shell here="Parts">
    <Ask title="Every part, in every state" lead="For development only. It is not in the production build."><></></Ask>
    <Part name="Button"><Actions><Button>Button</Button><Button line>Line</Button><Button busy>Busy</Button><Button disabled>Disabled</Button><LinkButton href="/">LinkButton</LinkButton><SmallButton>SmallButton</SmallButton></Actions></Part>
    <Part name="Field"><Field label="Field" hint="A hint." action={<Button>Go</Button>} /><Field label="Field with an error" defaultValue="nonsense" errorId="pe" error={<ErrorPanel id="pe" look="inline" trouble={TROUBLE['not-an-address']} />} /><Select label="Select" action={<Button>Check again</Button>}><option>I don’t know</option></Select><Switch label="Switch" checked={on} onChange={setOn} /><Search label="Search" value={find} onChange={setFind} /><div><FileButton onFiles={() => {}}>FileButton</FileButton></div><SqlEditor label="SqlEditor" value={sql} onChange={setSql} hint="A plain text box until the editor has loaded." /></Part>
    <Part name="RepoForm"><RepoForm /></Part>
    <Part name="Tabs"><Tabs look="pick" label="Files" value={tab} onChange={setTab} items={[{ value: 'one', label: 'one.sql' }, { value: 'two', label: 'two.sql' }]}><p>{tab}</p></Tabs></Part>
    <Part name="Disclosure, Card, Notice"><Card><div className="group"><Disclosure title="Closed">Inside</Disclosure></div><div className="group"><Disclosure open title="Open">Inside</Disclosure></div></Card><Notice title="Notice"><p>Something to know.</p></Notice><Notice strong title="Strong notice"><p>Something that matters to the result.</p></Notice></Part>
    <Part name="CodeBlock"><CodeBlock label="Marked" marks={[[8, 12]]}>{'user_id text not null'}</CodeBlock><CopyCode>select 1;</CopyCode><Command>supabase db pull</Command><CopyKeys /></Part>
    <Part name="Dialog"><Actions><Button onClick={() => setDialog('modal')}>Modal</Button><Button line onClick={() => setDialog('drawer')}>Drawer</Button></Actions><Dialog open={dialog === 'modal'} onClose={() => setDialog(null)} title="Modal"><p>It grows from its button.</p></Dialog><Dialog open={dialog === 'drawer'} look="drawer" onClose={() => setDialog(null)} title="Drawer"><p>It comes from the side.</p></Dialog></Part>
    <Part name="Spinner and Countdown"><Busy>Reading the repo</Busy>{alive && <Clocks />}</Part>
    <Part name="Lock"><div className="acts">{HALVES.map((b) => <Lock key={b} before={b} />)}{HALVES.flatMap((b) => HALVES.map((a) => <Lock key={b + a} before={b} after={a} />))}</div><div className="acts"><Lock before="allow" after="deny" verdict="stricter" /><Lock before="deny" after="allow" verdict="looser" /><Lock size="mid" before="allow" after="allow" /><Lock size="big" before="deny" after="allow" verdict="looser" /></div></Part>
    <Part name="Answers"><Answers rows={[{ status: 'problems', lock: 'allow', means: 'It opens.', does: 'Fixes it.' }, { status: 'clear', lock: 'deny', pass: true, means: 'It stays shut.', does: 'Carries on.' }]} /></Part>
    <Part name="TryLock"><TryLock halves={['allow', 'deny', 'allow', 'allow']} labels={LABELS}><strong>One pin blocks it.</strong></TryLock></Part>
    <Part name="Swap"><Swap at={null} others={{ a: 'Another line in the same place.' }}>The first line.</Swap></Part>
    <Part name="LockCutaway"><div className="cuts"><LockCutaway halves={['allow', 'allow', 'allow', 'allow']} labels={LABELS} /><LockCutaway halves={['deny', 'deny', 'deny', 'deny']} labels={LABELS} /><LockCutaway halves={['allow', 'deny', 'untested', 'allow']} labels={LABELS} /><LockCutaway halves={['allow', 'deny', 'deny', 'allow']} labels={LABELS} pick={1} /></div></Part>
    <Part name="Tag"><div className="acts">{(Object.keys(LEVEL) as Level[]).map((l) => <Tag key={l} level={l} />)}</div></Part>
    <Band labelledBy="b1"><BandHead id="b1" title="Band, KeyPair and PeopleTabs"><p>The deep band.</p></BandHead><PeopleTabs people={model.people} person={person} onChange={setPerson} label="Whose key" counts={() => 4}><KeyPair cuts={cutsFor(model, person)} tag="Stranger" settled /></PeopleTabs><p>Small, for phones</p><KeyPair cuts={cutsFor(model, person)} small settled /></Band>
    <Band labelledBy="b3"><BandHead id="b3" title="KeyTag" /><KeyTag label="What it says" notes={[{ value: 'a', label: 'One', says: 'Something to hand over.', where: 'Where to put it.' }, { value: 'b', label: 'Two', says: 'Something longer to hand over, which takes more room than the first.', where: 'Somewhere else.' }]} /></Band>
    <Band stopped labelledBy="b2"><BandHead id="b2" title="Stopped: every kind of cut"><p>Looser, same, not tested, waiting and stricter.</p></BandHead><KeyPair cuts={LOOSER} tag="Another user" settled /><p>KeySingle</p><KeySingle cuts={cutsFor(today, 'stranger', { opens: true })} tag="Stranger" /></Band>
    <Section title="PermissionChart and PermissionDetail" intro="Select a lock." tools={chart.tools}><PermissionChart model={model} person={person} onPerson={setPerson} onOpen={setAt} {...chart} /><PermissionDetail model={model} at={at} onMove={setAt} onClose={() => setAt(null)} /></Section>
    <Section title="ExposureList"><ExposureList things={report.today.things} model={today} /></Section>
    <Part name="QuietList"><QuietList things={report.today.things} /></Part>
    <Part name="FixCard"><FixCard table="invoices" sql={report.translation.proposals[0]!.original ?? ''} /></Part>
    <Part name="Checklist"><Checklist checklist={report.checklist} /></Part>
    <LoadErrors untested={2} errors={[{ file: '1.sql', line: 4, statement: 'create table x (at no_such_type);', message: 'type "no_such_type" does not exist' }]} onAgain={() => {}} />
    <Section title="ErrorPanel, for every problem"><div className="stack">{[...Object.values(TROUBLE), ...Object.values(RUN_TROUBLE)].map((t) => <div key={t.code}><p className="small soft"><code>{t.code}</code></p><ErrorPanel trouble={t}>{t.again && <Button>Try again</Button>}</ErrorPanel></div>)}<Broken old={false} onAgain={() => {}} /><Broken old onAgain={() => {}} /></div></Section>
    <Section title="Samples"><Samples /></Section>
    <LinkRows><LinkRow title="LinkRow" action={<LinkButton line href="/">Go</LinkButton>}><Rich text="Leads to another page, with `code` in it." /></LinkRow></LinkRows>
  </Shell>
}
