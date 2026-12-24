'use client'
import { useMemo, useState, type ReactNode } from 'react'
import type { FullReport } from '@samelocks/engine'
import type { Person } from '@samelocks/engine/types'
import { Boundary } from '@/components/Boundary'
import { Actions, Button, LinkButton } from '@/components/Button'
import { Checklist, featureCounts } from '@/components/Checklist'
import { CodeBlock } from '@/components/CodeBlock'
import { ErrorPanel } from '@/components/ErrorPanel'
import { QuietList } from '@/components/ExposureList'
import { placesOn, roomFor } from '@/components/HeroKeys'
import { Keys } from '@/components/KeyPair'
import { Lock } from '@/components/Lock'
import { LoadErrors } from '@/components/LoadErrors'
import { PermissionChart, useChartTools } from '@/components/PermissionChart'
import { PermissionDetail } from '@/components/PermissionDetail'
import { Name, Rich } from '@/components/Rich'
import { Band, BandHead, Card, CheckAgain, LinkRow, LinkRows, Notice, Section, SideSection } from '@/components/Section'
import { ShareDialog } from '@/components/ShareDialog'
import { SqlChanges } from '@/components/SqlChanges'
import { Swap } from '@/components/Swap'
import { PeopleTabs } from '@/components/Tabs'
import { compareFiles } from '@/lib/diff'
import { contents, download } from '@/lib/download'
import { FEEDBACK } from '@/lib/links'
import { changesFor, explain, fromGrids, isWay, readKey, type Model } from '@/lib/model'
import { ABOUT } from '@/lib/samples'
import type { Run } from '@/lib/session'
import { toReceipt } from '@/lib/share'
import { awsUrl, changeUrl, titleOf } from '@/lib/source'
import { laidOut } from '@/lib/today'
import { firstPerson, headline, outcomeOf, summary } from '@/lib/verdict'
import { DOES, VERB, WAYS, count, names } from '@/lib/words'

const OPEN = ['unlocked', 'promotable', 'public', 'shared']
export const summaryOf = (run: Pick<Run, 'report'>, m: Model) => summary(m, !!run.report?.passed, {
  openTables: run.report?.translation.openTables ?? [], rows: run.report?.checklist.rows ?? [], stillOpen: !!run.report?.today.things.some((t) => OPEN.includes(t.level)),
  loadErrors: run.report?.errors.source.length ? 'source' : run.report?.errors.target.length ? 'target' : null,
})

/** The keys and the chart for a comparison. The shared page and the live check use it too. */
export function useComparison(model: Model, passed: boolean) {
  const [person, setPerson] = useState<Person>(() => firstPerson(model)), [at, setAt] = useState<string | null>(null), [hot, setHot] = useState<string | null>(null), chart = useChartTools(model)
  // Opens the first thing that changed there, or else the first one that opens.
  const pick = (thing: string) => { const all = model.all.filter((p) => p.person === person && p.thing === thing && !isWay(p.act)), p = all.find((x) => x.verdict !== 'same') ?? all.find((x) => x.before === 'allow') ?? all[0]; if (p) setAt(p.key) }
  const keys = <PeopleTabs people={model.people} person={person} onChange={(p) => { setHot(null); setPerson(p) }} label="Whose key to show" counts={(p) => changesFor(model, p)}><Keys model={model} person={person} settled onHot={setHot} onPick={pick} /></PeopleTabs>
  const says = <Swap at={hot} others={placesOn(model, person)} room={roomFor(model)}>{model.all.length > 0 && explain(model, person)}</Swap>
  return { person, setPerson, at, setAt, chart, keys, says, outcome: outcomeOf(model, passed) }
}

function Gained({ report, onOther }: { report: FullReport; onOther: ReactNode }) {
  const g = report.gained, first = g[0] ? readKey(g[0].key) : null
  const rules = (refs: FullReport['gained'][number]['before']) => refs.length ? refs.map((r, i) => <div key={i} className="stack-s"><CodeBlock label={r.name}>{r.sql}</CodeBlock>{r.file && <p className="small soft"><code>{r.file.split('/').pop()}{r.line ? `:${r.line}` : ''}</code></p>}</div>) : <p className="soft">No rule is in force here.</p>
  return <SideSection id="fix" title="Do not use this version" intro={first ? <>These are the rules on <Name>{first.thing}</Name> that decide who can {isWay(first.act) ? 'raise their own role' : DOES[first.act].replace(/ in$/, '')}. We list them, and do not guess which one is at fault.</> : 'Someone gets in on Amplify who could not get in before.'}>
    <Card className="fix">
      {g.slice(0, 5).map((x, i) => { const k = readKey(x.key); return <div key={x.key} className="stack-s">{i > 0 && <h3>{VERB[k.act]} <Name>{k.thing}</Name></h3>}<div className="pairs"><div><h3>Original</h3>{rules(x.before)}</div><div><h3>Amplify</h3>{rules(x.after)}</div></div></div> })}
      {g.length > 5 && <p className="soft">{g.length - 5} more are listed in the chart below.</p>}
      <p>Your original app is not affected.{FEEDBACK && ' Reporting this helps us fix it. Nothing about your app is sent by itself, so say what you can share about these rules.'}</p>
      <Actions>{FEEDBACK && <LinkButton href={FEEDBACK}>Report this</LinkButton>}{onOther}</Actions>
    </Card>
  </SideSection>
}

function Ways({ model }: { model: Model }) {
  const tried = WAYS.flatMap((a) => { const p = model.all.filter((x) => x.act === a).sort((x, y) => (x.after === 'allow' || x.before === 'allow' ? 0 : 1) - (y.after === 'allow' || y.before === 'allow' ? 0 : 1))[0]; return p ? [p] : [] })
  if (!tried.length) return null
  const gained = tried.some((p) => p.verdict === 'looser'), was = tried.some((p) => p.before === 'allow'), un = tried.some((p) => p.verdict === 'untested')
  const says = gained ? 'Yes, on Amplify. They could not do it before the move. This blocks the download.' : was ? 'Yes, and they could before the move too. The verdict is Same, because the move changed nothing.' : un ? 'We cannot say. Some of the ways could not be tested, so check them by hand.' : `No. An ordinary user tried ${count(tried.length)} ${tried.length === 1 ? 'way' : 'ways'}, on both versions, and was refused each time.`
  return <div className="promo"><div className="stack-s"><h3 className="mid">Can someone make themselves an admin?</h3><p className="soft">{says}</p></div>
    <ul className="rows">{tried.map((p) => <li key={p.act}><Lock size="mid" before={p.before} after={p.after} verdict={p.verdict} /><span>{VERB[p.act]}<span className="sr">. Original: {p.before === 'allow' ? 'works' : p.before === 'deny' ? 'refused' : 'not tested'}. Amplify: {p.after === 'allow' ? 'works' : p.after === 'deny' ? 'refused' : 'not tested'}.</span></span></li>)}</ul></div>
}

function BeforeMove({ run, report, onAccept, title }: { run: Run; report: FullReport; onAccept: (tables: string[]) => void; title: string }) {
  const { today, translation } = report, planted = run.source.kind === 'sample' ? ABOUT[run.source.name].about : ''
  const loud = today.things.filter((t) => translation.proposals.some((p) => p.table === t.name)), rest = today.things.filter((t) => !loud.includes(t))
  if (!loud.length) {
    const shared = rest.filter((t) => t.level === 'shared' && t.kind === 'table'), everyTable = shared.length && rest.filter((t) => t.kind === 'table').length === shared.length
    return today.things.length ? <SideSection id="before" title="Before the move" intro={!today.complete ? 'This list is incomplete, so nothing here is called private.' : everyTable ? `Anyone who signs up can read all ${count(shared.length)} tables. Some apps want that. You decide.` : rest.some((t) => OPEN.includes(t.level)) ? 'Open access may be what you want. You decide.' : 'Nothing was left open.'}><QuietList things={rest} /></SideSection> : null
  }
  return <Section id="before" title={`Before the move, ${loud.length === 1 ? 'one table was' : `${count(loud.length)} tables were`} open`} intro={planted || (today.complete ? `This is how ${title} is now.` : 'This list is incomplete, so nothing here is called private.')}>
    <div className="before"><Card className="open-item">{loud.map((t) => { const p = translation.proposals.find((x) => x.table === t.name)!, used = run.options.accept.includes(t.name); return <div key={t.name} className="stack"><h3><Name>{t.name}</Name> was {t.level === 'unlocked' ? 'unlocked' : 'open'}</h3><p>{t.why}</p><p>{used ? 'It now ships with this rule in use, so each user gets back their own rows and nobody else’s.' : 'It now ships locked, which also locks out its owner. This rule gives each user back their own rows.'}</p><CodeBlock label={used ? 'The rule in use' : 'Suggested rule'}>{laidOut(p.sql)}</CodeBlock></div> })}
      {loud.some((t) => !run.options.accept.includes(t.name)) && <Button onClick={() => onAccept(loud.map((t) => t.name))}>{loud.length === 1 ? 'Use this rule and check again' : 'Use these rules and check again'}</Button>}</Card><QuietList things={rest} /></div>
  </Section>
}

export function Result({ run, onAccept, onAgain, onOther, recordedOn }: { run: Run; onAccept: (tables: string[]) => void; onAgain: () => void; onOther: () => void; /** Set when this result was not made in this browser. */ recordedOn?: string }) {
  const report = run.report!, title = titleOf(run.source)
  const model = useMemo(() => fromGrids(report.source, report.target, report.verdicts), [report]), c = useComparison(model, report.passed), { outcome } = c
  const files = useMemo(() => (outcome === 'looser' || !run.files ? [] : compareFiles(run.files.sql, report.translation, run.options.accept)), [report, outcome]), [file, setFile] = useState('')
  const [sharing, setSharing] = useState(false), [failed, setFailed] = useState(false), [making, setMaking] = useState(false)
  const take = async () => { setMaking(true); setFailed(false); try { await download(title, report) } catch { setFailed(true) } setMaking(false) }
  const zip = <Button busy={making} onClick={take}>{outcome === 'passed' ? 'Download the zip' : 'Download anyway'}</Button>, other = <Button line onClick={onOther}>Check another app</Button>
  const accepted = run.options.accept.filter((t) => report.translation.openTables.includes(t)), errors = report.errors.source.length ? report.errors.source : report.errors.target, skipped = run.repo?.skipped ?? 0
  const again = run.source.kind === 'repo' && <CheckAgain onAgain={onAgain} />
  const showSql = (thing: string) => { const f = files.find((x) => !x.isNew && x.hunks.length && new RegExp(`\\b${thing.replace(/[^\w]/g, '\\$&')}\\b`).test(x.text)); if (f) setFile(f.label) }
  return <>
    <Band stopped={outcome === 'looser'} labelledBy="say">
      <BandHead title={headline(model, report.passed)}><p>{recordedOn && <>Recorded on {recordedOn}. </>}<Rich text={summaryOf(run, model)} />{accepted.length > 0 && <Rich text={` This uses the suggested rule for ${names(accepted)}.`} />}</p></BandHead>
      {model.all.length > 0 && c.keys}
      <div className="band-foot">{c.says}<Actions>{outcome === 'looser' ? <LinkButton href="#fix">Compare the rules</LinkButton> : <>{zip}{!recordedOn && run.source.kind !== 'database' && model.all.length > 0 && <Button line onClick={() => setSharing(true)}>Share this result</Button>}</>}</Actions></div>
    </Band>
    {failed && <section className="wrap sec near"><ErrorPanel look="boxed" trouble={{ what: 'The zip could not be made.', fix: 'Your result is still here. Try again, or run the check again.', drawing: 'broken' }}><Button onClick={take}>Try again</Button></ErrorPanel></section>}
    {skipped > 0 && <section className="wrap sec near"><Notice><p><strong>{skipped === 1 ? '1 file was too large to read, so it was not checked.' : `${skipped} files were too large to read, so they were not checked.`}</strong> {skipped === 1 ? 'Its' : 'Their'} features are missing from “Nothing lost”.</p></Notice></section>}
    {run.source.kind === 'database' && <section className="wrap sec near"><Notice><p><strong>We saw your database, not your app’s code.</strong> So “Nothing lost” covers the database only. To check sign-in, files and live updates too, use a GitHub link.</p></Notice></section>}
    {outcome === 'looser' && <Boundary><Gained report={report} onOther={other} /></Boundary>}
    {errors.length > 0 && <Boundary><LoadErrors errors={errors} onAgain={run.source.kind === 'repo' ? onAgain : undefined} translated={!report.errors.source.length} untested={new Set(model.all.filter((p) => p.verdict === 'untested').map((p) => p.thing)).size} /></Boundary>}
    <Boundary><BeforeMove run={run} report={report} onAccept={onAccept} title={title} /></Boundary>
    {model.all.length > 0 && <Boundary><Section title="Every lock" headingId="ch" intro="Same: nothing changed. Stricter: fewer people get in. Looser: someone new gets in. Select a lock to see what happened." tools={c.chart.tools}><PermissionChart model={model} person={c.person} onPerson={c.setPerson} onOpen={c.setAt} {...c.chart} /><Ways model={model} /></Section></Boundary>}
    <Boundary><SideSection id="lost" title="Nothing lost" intro={featureCounts(report.checklist)} small="This accounts for features by reading the code. It does not click through your pages."><Checklist checklist={report.checklist} /></SideSection></Boundary>
    {outcome !== 'looser' && files.length > 0 && <Boundary><Section id="changed" title="What changed in the SQL" intro="For developers. Each edit has a reason. No AI wrote these, so the same app always gives the same result."><SqlChanges files={files} at={file} onFile={setFile} /></Section></Boundary>}
    {outcome !== 'looser' && <Boundary><section className="sec wrap take" id="take"><div><h2>Take it</h2>{outcome === 'passed' ? <p>Copy the zip over your project and follow GUIDE.md.</p> : <Notice strong><p><strong>This is not a pass.</strong> Check the untested locks by hand.</p></Notice>}<p className="soft">It does not move existing data or users. People sign up again.</p>{zip}</div>
      {outcome === 'passed' ? <ul className="files">{contents(report, run.files?.code.map((f) => f.path) ?? []).map((f) => <li key={f.path}>{f.path}<small>{f.about}</small></li>)}</ul> : <p className="soft">The zip holds the rewritten SQL, a guide, and ACCESS-CHECK.md with every untested lock listed.</p>}</section></Boundary>}
    {outcome !== 'looser' && <LinkRows><LinkRow title="See it on real AWS" action={<LinkButton line href={awsUrl({ source: run.source, options: run.options, view: 'result' })}>See the live check</LinkButton>}>The same tries, on a copy of Crewboard that runs on Amplify.</LinkRow><LinkRow title="After the move" action={<LinkButton line href={changeUrl({ source: run.source, options: run.options, trying: true })}>Try a change</LinkButton>}>Check each new database change before you deploy it. You need <code>samelocks.json</code> from this download.</LinkRow>{again}</LinkRows>}
    {outcome === 'looser' && again && <LinkRows>{again}</LinkRows>}
    <PermissionDetail model={model} at={c.at} onMove={c.setAt} onClose={() => c.setAt(null)} {...(files.length && { onSql: showSql })} />
    <ShareDialog open={sharing} onClose={() => setSharing(false)} receipt={() => toReceipt(run, report)} />
  </>
}
