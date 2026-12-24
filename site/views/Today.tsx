'use client'
import { useMemo, useState } from 'react'
import type { PostgresReport } from '@samelocks/engine'
import type { Person } from '@samelocks/engine/types'
import { Boundary } from '@/components/Boundary'
import { Actions, Button, LinkButton } from '@/components/Button'
import { Countdown } from '@/components/Countdown'
import { ErrorDrawing } from '@/components/ErrorPanel'
import { ExposureList } from '@/components/ExposureList'
import { Select } from '@/components/Field'
import { FixCard } from '@/components/FixCard'
import { placesOn } from '@/components/HeroKeys'
import { Keys } from '@/components/KeyPair'
import { LoadBar } from '@/components/LoadBar'
import { LoadErrors } from '@/components/LoadErrors'
import { Name, Rich } from '@/components/Rich'
import { Band, BandHead, Card, CheckAgain, LinkRow, LinkRows, Notice, Section, SideSection } from '@/components/Section'
import { Busy } from '@/components/Spinner'
import { Swap } from '@/components/Swap'
import { PeopleTabs } from '@/components/Tabs'
import { buildModel, fromGrid, reach, readKey } from '@/lib/model'
import { stop, type Run } from '@/lib/session'
import { changeUrl, titleOf } from '@/lib/source'
import { fixesFor, todaySummary } from '@/lib/today'
import { useSecondsTo } from '@/lib/hooks'
import { TABLE_ACTS, cap, count, names } from '@/lib/words'

const OUTSIDERS: Person[] = ['stranger', 'other']
const pending = buildModel(TABLE_ACTS.flatMap((act) => ['a', 'b', 'c', 'd', 'e', 'f'].map((n) => ({ key: `${n}.${act}.stranger`, thing: ' '.repeat(n.charCodeAt(0) - 96), act, person: 'stranger' as const, before: 'pending' as const, after: 'pending' as const, verdict: null, notes: ['', ''] as [string, string] }))))

/** While the first results are on their way. */
export function Trying({ run }: { run: Run }) {
  // Reads the growing list a few times a second, without a new render for every result.
  useSecondsTo(run.auto?.until ?? Infinity)
  const loading = run.stage === 'running' && !!run.load, n = run.cells.source.length, model = n ? fromGrid(Object.fromEntries(run.cells.source)) : pending
  return <Band labelledBy="say"><BandHead title={run.stage === 'reading' && run.source.kind === 'repo' ? 'Reading your app.' : 'Trying to get in.'}><p>We make a private copy of your database, then try each table as a stranger, another user and the owner.</p></BandHead>
    <div className="band-body"><Keys model={model} person="stranger" single keep live={n > 0} /></div>
    <div className="push stack"><p className="sr" role="status">{loading ? 'Loading the check' : 'Trying to get in'}</p>{run.auto ? <Countdown auto={run.auto} /> : loading ? <LoadBar load={run.load!} /> : <><Busy live={false}>{n ? `${n.toLocaleString('en')} attempts so far` : 'Getting the database ready'}</Busy></>}<Actions><Button onClick={() => stop(run.key)}>Stop</Button></Actions></div></Band>
}

function Role({ report, onRole, now }: { report: PostgresReport; onRole: (role: string | null) => void; now: string | null }) {
  const { facts } = report, [role, setRole] = useState(now ?? ''), read = facts.settings.filter((s) => s.means !== 'unknown').map((s) => `the ${s.means} from \`${s.setting}\``), odd = facts.settings.filter((s) => s.means === 'unknown').map((s) => s.setting)
  const from = { sql: 'The SQL names it.', you: 'You chose it.', assumed: 'The SQL does not name one.' }[facts.roleFrom], ask = facts.roleFrom !== 'sql', shown = report.warnings.length ? report.warnings : [`We tried your app as \`${facts.role}\`. ${from}`]
  return <section className="wrap sec near"><Notice strong><div className={ask ? 'role' : 'stack-s'}><div className="stack-s"><h2>{ask ? 'Which role does your app connect as?' : 'How we connected'}</h2>{shown.map((w) => <p key={w}><Rich text={w} /></p>)}{report.warnings.length > 0 && <p className="soft">We tried it as <Name>{facts.role}</Name>. {from}</p>}</div>
    {ask && <form onSubmit={(e) => { e.preventDefault(); onRole(role || null) }}><Select label="Your app connects as" value={role} onChange={(e) => setRole(e.target.value)} action={<Button type="submit">Check again</Button>}><option value="">I don’t know</option>{[...new Set([...facts.otherRoles, ...(now && now !== 'owner' ? [now] : [])])].map((r) => <option key={r} value={r}>{r}</option>)}<option value="owner">The role that owns the tables</option></Select></form>}</div></Notice>
    {(read.length > 0 || odd.length > 0) && <p className="soft push"><Rich text={`${read.length ? `We read ${read.join(' and ')}. ` : ''}${odd.length ? `We could not tell what ${names(odd)} ${odd.length === 1 ? 'means' : 'mean'}. ` : ''}If that is wrong, so are these results.`} /></p>}
    {facts.elsewhere.length > 0 && <p className="soft"><Rich text={`Not tried, because they are outside the public schema: ${names(facts.elsewhere, 6)}.`} /></p>}</section>
}

/** Who can get in now. The same page for every kind of app. */
export function Today({ run, onCompare, onRole, onAgain, onOther }: { run: Run; onCompare: () => void; onRole: (role: string | null) => void; onAgain: () => void; onOther: () => void }) {
  const today = run.today!, pg = run.route === 'postgres' ? (run.project as PostgresReport | null) : null, title = titleOf(run.source), again = run.source.kind === 'repo' ? onAgain : undefined
  const source = run.cells.source, model = useMemo(() => { const m = fromGrid(run.project?.grid ?? run.report?.source ?? Object.fromEntries(source.filter(([k]) => readKey(k).person !== 'admin'))); return m }, [run.project, run.report === null, source])
  const [person, setPerson] = useState<Person>('stranger'), [hot, setHot] = useState<string | null>(null)
  const errors = run.project?.errors ?? run.report?.errors.source ?? [], misnamed = errors.filter((e) => e.line === 0 && /refuses this file name/.test(e.message)), rest = errors.filter((e) => !misnamed.includes(e))
  if (pg?.problem) return <><Band labelledBy="say"><BandHead title="Nothing was tested."><p>This is not a pass. {pg.problem.why}</p></BandHead><div className="push"><Actions><Button onClick={onOther}>Check another app</Button></Actions></div></Band>
    <SideSection title="What to do"><Card className="fix"><div className="drawing-row"><ErrorDrawing name={pg.problem.kind === 'not_postgres' ? 'other-lock' : pg.problem.kind === 'no_rules' ? 'no-lock' : 'torn'} /></div>
      <p>{pg.problem.kind === 'not_loaded' ? 'Those tables are often made in another file, so add that one too.' : pg.problem.kind === 'no_rules' ? 'Turn on row level security and add rules, then check again. Until then, only your app’s own code decides who gets in.' : 'Only Postgres databases can be checked here.'}</p>
      {errors[0] && <><p>First line that did not run: <code>{errors[0].statement.split('\n')[0]!.slice(0, 300) || errors[0].file}</code></p><p className="soft">{errors[0].message}</p></>}{again && <div><Button onClick={again}>Check again</Button></div>}</Card></SideSection></>
  const complete = today.complete && (pg?.complete ?? true), { title: h1, line } = todaySummary({ things: today.things, complete, title, sample: run.source.kind === 'sample', postgres: !!pg, refused: misnamed.length > 0 }), { fixes, without } = fixesFor(run.route, run.proposals, run.project, today.things)
  const untested = today.things.filter((t) => t.untested.length).length, note = pg ? ' Here, a stranger is a request with no user set.' : run.route === 'amplify' ? (run.source.kind === 'database' ? '' : ' We read the migrations, so a change made by hand on the live backend does not show.') : ''
  const where = run.route === 'supabase' ? 'You can fix this in Supabase today, whether or not you move. Paste it into the SQL Editor and press Run.' : run.route === 'amplify' ? 'Add this to your app as a new database change (a migration).' : 'Run this on your database, or add it to your app as a migration.'
  return <>
    <Band labelledBy="say"><BandHead title={h1}><p><Rich text={line} /></p></BandHead>
      {model.all.length > 0 && <PeopleTabs people={OUTSIDERS} person={person} onChange={(p) => { setHot(null); setPerson(p) }} label="Whose key to show"><Keys model={model} person={person} single onHot={setHot} /><div className="push"><Swap at={hot} others={placesOn(model, person, true)}>{reach(model, person)}</Swap></div></PeopleTabs>}</Band>
    {pg && <Role key={run.key} report={pg} onRole={onRole} now={run.options.as} />}
    {misnamed.length > 0 && <SideSection title="Fix this first">{<Card className="fix">{misnamed.slice(0, 5).map((e) => <div key={e.file} className="stack-s"><h3><code>{e.file}</code></h3><p>{e.message}</p></div>)}{again && <div><Button onClick={again}>Check again</Button></div>}</Card>}</SideSection>}
    {rest.length > 0 && <Boundary><LoadErrors errors={rest} onAgain={again} untested={untested} /></Boundary>}
    {today.things.length > 0 && <Boundary><Section title="Every table, view and function" intro={`What strangers and other users could do to rows that are not theirs.${untested ? ` ${cap(count(untested))} ${untested === 1 ? 'was' : 'were'} not fully tested.` : ''}${note}`}><ExposureList things={today.things} model={model} /></Section></Boundary>}
    {(fixes.length > 0 || without.length > 0) && <Boundary><SideSection title="Close it now" intro={fixes.length ? where : undefined}><div className="stack">{fixes.map((f, i) => <FixCard key={f.table} table={f.table} sql={f.sql}>{i === fixes.length - 1 && without.length > 0 && <p className="soft"><Rich text={`We have no tested fix for ${names(without.map((t) => t.name))}. Read their rules and decide who should get in.`} /></p>}</FixCard>)}
      {!fixes.length && <Card className="fix"><h3>We have no tested fix for {without.length === 1 ? 'this one' : 'these'}</h3><p><Rich text={`Look at the rules for ${names(without.map((t) => t.name))}, and decide who should get in.${without.some((t) => t.level === 'promotable') ? ' Only someone who is already an admin should be able to give out a role.' : ''}`} /></p></Card>}</div></SideSection></Boundary>}
    <LinkRows>{run.route === 'supabase' ? <LinkRow title="Moving to AWS Amplify?" action={<Button onClick={onCompare}>Move it and compare</Button>}>We make the Amplify version, try to get into both, and show you if anyone new gets in.</LinkRow>
      : <LinkRow title="Changing your database?" action={<LinkButton href={changeUrl({ source: run.source, options: run.options, trying: true })}>Try a change</LinkButton>}>Test it here first, to see if it lets anyone new in.</LinkRow>}{again && <CheckAgain onAgain={again} />}</LinkRows>
  </>
}
