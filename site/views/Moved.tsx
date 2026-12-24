'use client'
import { useState, type ReactNode } from 'react'
import type { RepoFiles } from '@samelocks/server'
import { Actions, Button, LinkButton } from '@/components/Button'
import { CodeBlock } from '@/components/CodeBlock'
import { Countdown } from '@/components/Countdown'
import { Disclosure } from '@/components/Disclosure'
import { ErrorDrawing, ErrorPanel } from '@/components/ErrorPanel'
import { FileButton } from '@/components/Field'
import { RepoForm } from '@/components/RepoForm'
import { Rich } from '@/components/Rich'
import { SampleLink } from '@/components/SampleLink'
import { Ask, Card, LinkRow, LinkRows } from '@/components/Section'
import { Busy } from '@/components/Spinner'
import { describe } from '@/lib/change'
import { byNeed, stopMove, type Move, type Tested } from '@/lib/move'
import { NO_OPTIONS, changeUrl, checkUrl, type Source } from '@/lib/source'
import { RUN_TROUBLE } from '@/lib/trouble'
import { cap, count, names } from '@/lib/words'
import { Findings } from './Outcome'

const WORD = { opens: 'Lets someone in', review: 'Needs a look', untested: 'Not all tested', failed: 'Does not run', clear: 'Lets nobody new in' }
const file = (path: string) => path.split('/').pop()!
interface Props { move: Move | null; source: Source | null; lost?: boolean; onRepo: (source: Source, repo: RepoFiles) => void; onFiles: (files: File[]) => void; onAgain: () => void; onTry: () => void }

const Lost = ({ children, actions }: { children: ReactNode; actions?: ReactNode }) => <div className="trouble inline" id="move-notice" role="alert"><ErrorDrawing name="missing" /><div className="body">{children}{actions && <Actions>{actions}</Actions>}</div></div>

/** Before anything is chosen, and when samelocks.json is missing or cannot be read. */
function Start({ move, source, lost, onRepo, onFiles }: Props) {
  const repo = source?.kind === 'repo', address = repo ? source.address : ''
  const says = move?.stage === 'no-file' ? <Lost actions={repo && <LinkButton line href={checkUrl({ source, view: 'today', options: { ...NO_OPTIONS } })}>See who can get in today</LinkButton>}><p className="what">There is no <code>samelocks.json</code> {repo ? 'in this repo' : 'in the files you picked'}. It came in your download. {repo ? 'Put it back in the top folder, commit it, and try again.' : 'Pick it together with your migrations.'}</p><p>Without it we cannot tell which migrations are new.{repo && ' We can still show who gets in today.'}</p></Lost>
    : move?.stage === 'bad-file' ? <Lost><p className="what">We could not read <code>samelocks.json</code>. It may have been edited or cut short.</p><p>Put back the copy from your download{repo ? ', commit it,' : ''} and try again.</p></Lost>
    : lost ? <Lost><p className="what">The files you picked are gone.</p><p>They never left this browser, so a refresh clears them. Choose them again.</p></Lost> : null
  return <><Ask title="Check what changed since the move." lead="Add a migration, and we test whether it lets anyone new into your Amplify app.">
    <div className="ways">
      <RepoForm key={address + (move?.stage ?? '')} start={address} first={repo ? (move?.trouble ?? null) : null} action="Check for changes" onRepo={onRepo} notice={repo ? says : null} hint={<>The repo must hold <code>samelocks.json</code> from your download, and your <code>migrations</code> folder.</>} />
      <p className="or">or</p>
      <div className="field"><h2 className="label">Private repo? Use files from your computer</h2><div><FileButton accept=".sql,.json" onFiles={onFiles}>Choose files</FileButton></div>{!repo && says}<p className="hint">Pick <code>samelocks.json</code> and everything in <code>migrations</code>. They stay in this browser.</p></div>
    </div></Ask>{!source && !says && <LinkRows><LinkRow title="Want to see it work first?" action={<SampleLink line href={changeUrl({ source: { kind: 'sample', name: 'crewboard' }, trying: true })}>Try a change on Crewboard</SampleLink>}>Test a migration on our sample app. You need no repo and no files.</LinkRow></LinkRows>}</>
}

function Item({ t }: { t: Tested }) {
  const o = t.report.outcome, full = describe(t.report, { word: 'migration', deploy: true }), one = o === 'opens' && full.rows.length === 1
  // The label above already says how it ended, so the text does not repeat it.
  const says = { ...full, rows: full.rows.map((r) => (one ? { ...r, says: `${r.says.replace(/^Looser\. /, '')} ${full.foot}`.trim() } : r)), foot: one || o === 'review' ? '' : full.foot }
  return <li className={`moved ${o === 'opens' || o === 'failed' ? 'bad' : o === 'clear' ? '' : 'look'}`}><Disclosure level="h2" toggle={false} open={o !== 'clear'} title={<><code className="file">{file(t.path)}</code><strong>{WORD[o]}</strong></>}>
    <div className="inner"><Findings says={says} foot={o !== 'opens'} short />{o === 'opens' && <><CodeBlock label={file(t.path)}>{t.sql.length > 4000 ? `${t.sql.slice(0, 4000)}\n…` : t.sql.trimEnd()}</CodeBlock><p><Rich text={`${says.lead} ${says.foot}`.trim()} /></p></>}{o === 'clear' && says.lead && <p>{says.lead}</p>}</div></Disclosure></li>
}
const headline = (all: Tested[]) => {
  const n = (o: string) => all.filter((t) => t.report.outcome === o).length, say = (k: number, one: string, many: string) => `${cap(count(k))} new ${k === 1 ? `migration ${one}` : `migrations ${many}`}.`
  return n('opens') ? say(n('opens'), 'lets someone in', 'let someone in') : n('failed') ? say(n('failed'), 'does not run', 'do not run') : n('untested') ? say(n('untested'), 'could not be fully tested', 'could not be fully tested') : n('review') ? say(n('review'), 'needs a look', 'need a look') : all.length === 1 ? 'The new migration lets nobody new in.' : 'The new migrations let nobody new in.'
}

export function Moved(props: Props) {
  const { move, onAgain, onTry, onFiles, source } = props, [all, setAll] = useState(false)
  if (!move || move.stage === 'no-file' || move.stage === 'bad-file' || (move.stage === 'trouble' && source?.kind === 'repo' && !(move.trouble!.code in RUN_TROUBLE))) return <Start {...props} />
  // A browser will not read the same files twice, so the person picks them again.
  const again = source ? <Button onClick={onAgain}>Check again</Button> : <FileButton accept=".sql,.json" onFiles={onFiles}>Choose files again</FileButton>, unsaved = <Button line onClick={onTry}>Test SQL you have not saved yet</Button>, who = move.name
  switch (move.stage) {
    case 'reading': return <Ask title="Reading your migrations." lead="We look for the ones added since the move."><Card className="fix push">{move.auto ? <Countdown auto={move.auto} /> : <Busy>Reading {who}</Busy>}<div><Button line onClick={() => stopMove(move.key)}>Stop</Button></div></Card></Ask>
    case 'testing': return <Ask title={`Testing ${move.at + 1} of ${move.later.length} new migrations.`} lead="Each one is tested on top of the last. We stop after 90 seconds."><Card className="fix push">{move.auto ? <Countdown auto={move.auto} /> : <Busy>Testing <code>{file(move.later[move.at]!.path)}</code></Busy>}{move.at > 0 && <p className="soft"><Rich text={`Done: ${names(move.later.slice(0, move.at).map((f) => file(f.path)))}`} /></p>}<div><Button line onClick={() => stopMove(move.key)}>Stop</Button></div></Card></Ask>
    case 'trouble': return <Ask title={move.trouble!.what} lead={move.trouble!.code === 'stopped' ? 'Nothing here is a result.' : <Rich text={move.trouble!.fix} />}><div className="push on-page"><ErrorDrawing name={move.trouble!.drawing} /></div><div className="push"><Actions>{again}</Actions></div></Ask>
    case 'none': return <Ask title="Nothing new since the move." lead={`${cap(who)} has the ${move.ours} ${move.ours === 1 ? 'migration' : 'migrations'} SameLocks wrote, unchanged, and no others.`}><div className="push"><Actions>{again}{unsaved}</Actions></div></Ask>
    case 'edited': return <Ask title={move.edited.length === 1 ? 'We cannot compare this one.' : 'We cannot compare these.'} lead={move.edited.length === 1 ? 'A migration is not where we left it.' : `${cap(count(move.edited.length))} migrations are not where we left them.`}><Card className="fix push"><h2 className="mid">Put this right first</h2><ul>{(all ? move.edited : move.edited.slice(0, 8)).map((p) => <li key={p}><code>{p}</code></li>)}</ul>{move.edited.length > 8 && !all && <div><Button line onClick={() => setAll(true)}>Show {move.edited.length - 8} more</Button></div>}<p>{move.edited.length === 1 ? 'It was changed or removed, or it is' : 'Each was changed or removed, or is'} new and would run before one of ours. Either way we cannot tell what each new migration does.</p><p>If we wrote it, put it back as it was and move your edit into a new migration. If you wrote it, give it a later number.</p><Actions>{again}</Actions></Card></Ask>
    case 'done': {
      const failed = move.tested.find((t) => t.report.outcome === 'failed'), rest = move.later.slice(move.tested.length).map((f) => file(f.path)), before = move.tested.filter((t) => t !== failed), says = failed && describe(failed.report, { word: 'migration', deploy: true })
      const cards = <ol className="files-moved">{byNeed(before).map((t) => <Item key={t.path} t={t} />)}</ol>, order = before.length > 1 && <p className="small soft gap-s">Listed with the ones that need you first. The {move.ours} migrations SameLocks wrote are unchanged.</p>
      if (failed) return <Ask title={before.some((t) => t.report.outcome === 'opens') ? headline(before) : 'One new migration does not run.'} lead="We stop at the first one that fails, so nothing after it was tested."><Card className="fix push"><h2 className="mid"><code>{failed.path}</code> does not run</h2>{says!.notes.map((n, i) => <div key={i}><h3><Rich text={n.title} /></h3><p><Rich text={n.text} /></p></div>)}{rest.length > 0 && <p className="soft"><Rich text={`Not tested: ${names(rest)}.`} /></p>}<Actions>{again}</Actions></Card>{before.length > 0 && <div className="push">{cards}{order}</div>}</Ask>
      return <Ask title={headline(move.tested)} lead={`${cap(count(move.tested.length))} ${move.tested.length === 1 ? 'was' : 'were'} added to ${who} since the move. We tested ${move.tested.length === 1 ? 'it on top of the rest' : 'them in order, each on top of the last'}.`}><div className="push">{cards}{order}<div className="push"><Actions>{again}{unsaved}</Actions></div></div></Ask>
    }
    default: return <Start {...props} />
  }
}
