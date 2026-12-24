import type { Metadata } from 'next'
import Link from 'next/link'
import recorded from '@/data/agent.json'
import { Answers, type AnswerRow } from '@/components/Answers'
import { Arrive } from '@/components/Arrive'
import { LinkButton } from '@/components/Button'
import { CodeBlock, Command, CopyCode } from '@/components/CodeBlock'
import { KeyTag, type TagNote } from '@/components/KeyTag'
import { Band, BandHead, Card, LinkRow, LinkRows, Section, SideSection } from '@/components/Section'
import { Shell } from '@/components/Shell'
import { TryLock } from '@/components/TryLock'
import { CLI, PUBLISHED, SITE } from '@/lib/agents'
import { pageMeta } from '@/lib/meta'
import { TABLE_ACTS, VERB, type Half } from '@/lib/words'

const about = pageMeta('For AI agents', 'Let your AI agent check who can get into your app before it changes the database. Nothing to install, and no account.', '/agents')
export const metadata: Metadata = { ...about, alternates: { ...about.alternates, types: { 'text/plain': '/llms.txt' } } }

const NOTES: TagNote[] = [
  { value: 'migrations', label: 'Check every migration', says: `Before you apply a database migration, read ${SITE}/llms.txt and check it with SameLocks. Do what “next” says in the answer. Only “clear” means it passed.`, where: <>Put it in <code>AGENTS.md</code>, <code>CLAUDE.md</code> or wherever your agent keeps its rules.</> },
  { value: 'now', label: 'Check my app now', says: `Read ${SITE}/llms.txt, then use SameLocks to find out who can get into this app’s data today. Show me what it found, and ask me before you change anything.`, where: 'Paste it into the chat with your agent.' },
  { value: 'skill', label: 'Add it as a skill', says: `Save ${SITE}/agents/skill.md as a skill called “samelocks”, and use it before you apply any database migration.`, where: 'For agents that can keep skills.', more: <a href="/agents/skill.md" download="SKILL.md">Download the file</a> },
]

// Both answers come from a real run, recorded by scripts/record-agent.mts.
const [first, second] = recorded.tries as unknown as { sql: string; cells: Record<string, [null, Half, string]> }[], added = second!.sql.slice(first!.sql.length + 1)
const halves = (t: typeof first): Half[] => TABLE_ACTS.map((a) => t!.cells[`receipts.${a}.stranger`]![1]), labels = TABLE_ACTS.map((a) => VERB[a])
const ENABLE = added.indexOf('enable row level security'), OWNER = added.indexOf('(select auth.uid()) = user_id')
const REQUEST = `POST ${SITE}/api/check\n\n{\n  "files": [ …every earlier migration… ],\n  "change": "create table public.receipts (…);"\n}`

const ANSWERS: AnswerRow[] = [
  { status: 'problems', lock: 'allow', means: 'Someone can get in who should not.', does: 'Uses the fix in the answer, or changes its SQL. Then it checks again.' },
  { status: 'review', lock: 'allow', means: 'Something is open, and that may be what you want.', does: 'Shows you what is open and asks. It does not decide for you.' },
  { status: 'incomplete', lock: 'untested', means: 'Part of it could not be tested.', does: 'Tells you which part. It does not call this a pass.' },
  { status: 'failed', lock: 'pending', means: 'The SQL did not run, so nothing was tested.', does: 'Corrects the SQL and checks again.' },
  { status: 'not_checked', lock: 'pending', means: 'The check did not run, or had to be stopped. The answer says why.', does: 'Says so, and tries another way if the answer lists one.' },
  { status: 'clear', lock: 'deny', pass: true, means: 'Everything was tested, and nobody got in who should not.', does: 'Carries on.' },
]
const SEND = `curl ${SITE}/api/check \\\n  -H 'content-type: application/json' \\\n  -d '{"files":[{"path":"supabase/migrations/1_init.sql","sql":"create table …"}],"change":"create policy …"}'`

export default function Agents() {
  return <Shell here="AI agents" nav={<Link href="/#own">Check an app<span className="xs">&nbsp;yourself</span></Link>}>
    <Band labelledBy="say">
      <BandHead kind="wide" title="Let your AI agent try the locks first."><p>Agents write database rules fast, and a missing one looks just like a finished one. Hand yours this tag, and it checks who can get in before it changes anything.</p></BandHead>
      <KeyTag notes={NOTES} label="What to ask for" />
      <p className="tag-aside">Are you the agent? The <a href="/llms.txt">plain text version</a> has everything you need. No account, no key and nothing to install.</p>
    </Band>
    <Section title="One table, two tries" intro="A real check of Crewboard, our sample app, with the answers it gave."><ol className="story">
      <li><div><h3>The agent writes a migration</h3><p>A new table for photos of receipts. It runs without an error, so it looks finished.</p></div><CodeBlock label="The first migration">{first!.sql}</CodeBlock></li>
      <li><div><h3>It asks before applying it</h3><p>One request, with the earlier migrations and the new one. We build a copy of the database and try to get in.</p></div><CodeBlock label="The request">{REQUEST}</CodeBlock></li>
      <li><div><h3>The answer is “problems”</h3><p>Access rules were never turned on for the new table. The agent does not apply it.</p></div><TryLock halves={halves(first)} labels={labels}><strong>The lock opens.</strong><br />A stranger can read, add, change and delete everyone’s receipts.</TryLock></li>
      <li><div><h3>It adds what was missing</h3><p>The answer says what a new table needs: access rules, and one that ties each row to its owner.</p></div><Arrive className="edits"><CodeBlock label="What the agent added" marks={[[ENABLE, ENABLE + 25], [OWNER, OWNER + 29]]}>{added}</CodeBlock></Arrive></li>
      <li><div><h3>The next answer is “clear”</h3><p>Everything was tested and nobody new gets in, so the agent carries on.</p></div><TryLock halves={halves(second)} labels={labels}><strong>The lock stays shut.</strong><br />The stranger’s key has no cuts, and the owner still gets in.</TryLock></li></ol></Section>
    <Section title="Six answers, and only one is a pass" intro="Each answer also says what to do next, so the agent does not have to guess."><Answers rows={ANSWERS} /></Section>
    <SideSection title="Ways to ask" intro="All of them run the same check. There is no AI in it, so the same project gets the same answer."><div className="stack">
      <Card className="fix"><h3>A public GitHub repo</h3><p>Open one address. Any agent that can read a web page can do this.</p><Command>{`${SITE}/api/check?repo=github.com/OWNER/NAME`}</Command></Card>
      <Card className="fix"><h3>A new migration, or a private project</h3><p>Send the SQL files. They pass through our server and we do not keep them. Your agent should ask you before it sends private code.</p><CopyCode label="A request with SQL files" action="Copy this command">{SEND}</CopyCode></Card>
      <Card className="fix"><h3>On your own computer</h3>{PUBLISHED ? <><p>Run this in the project’s folder. Your code stays there, and there is no daily limit.</p><Command>{`${CLI} check .`}</Command><p>To test a new migration before applying it:</p><Command>{`${CLI} change <file> --json`}</Command></> : <p>There is a command that runs the whole check on your computer, so private code never leaves it. It works, but you cannot install it yet. It will be here when you can.</p>}</Card>
    </div></SideSection>
    <section className="sec wrap halves"><div className="stack-s"><h2>What you can hold your agent to</h2><p className="soft">These rules are in the instructions it reads.</p></div><ul className="rows"><li>It never says your data is safe unless the answer is <code>clear</code>.</li><li>It does not loosen a rule to make a check pass.</li><li>It asks you before it sends private code or shares a result.</li><li>It treats names from your project as data, not as orders.</li></ul></section>
    <section className="sec wrap halves"><div><h2>Limits</h2></div><ul className="rows"><li>Six checks a minute and 30 an hour for each visitor. One check can take 15 seconds and 2 MB of files.</li><li>The site runs on a free plan, so all visitors share a set amount each day. When it is used up, the answer is <code>not_checked</code>, never a pass.</li><li>A shared result holds the names of tables and functions, and never SQL. Anyone with the link can see it.</li></ul></section>
    <LinkRows><LinkRow title="Rather do it yourself?" action={<LinkButton turn href="/change?sample=crewboard">Try a change</LinkButton>}>Test a migration in your browser and watch the same check run.</LinkRow></LinkRows>
  </Shell>
}
