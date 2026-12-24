import type { Metadata } from 'next'
import Link from 'next/link'
import recorded from '@/data/recorded.json'
import { Actions, LinkButton } from '@/components/Button'
import { CodeBlock } from '@/components/CodeBlock'
import { Arrive } from '@/components/Arrive'
import { HeroKeys } from '@/components/HeroKeys'
import { RepoForm } from '@/components/RepoForm'
import { SampleLink } from '@/components/SampleLink'
import { Samples } from '@/components/Samples'
import { Band, BandHead, LinkRow, LinkRows, Section } from '@/components/Section'
import { Shell } from '@/components/Shell'
import { TryLock } from '@/components/TryLock'
import { ABOUT_SITE, LEAD, pageMeta } from '@/lib/meta'
import { fromGrids } from '@/lib/model'
import { TABLE_ACTS, VERB, type Half } from '@/lib/words'
import type { Grid, Verdict } from '@samelocks/engine/types'

// The keys on this page come from a real run, recorded by scripts/record.mts.
const model = fromGrids(recorded.report.source as Grid, recorded.report.target as Grid, recorded.report.verdicts as Record<string, Verdict>)
const invoices = model.things.find((t) => t.name === 'invoices')!.cells.stranger!, halves = (side: 'before' | 'after'): Half[] => TABLE_ACTS.map((a) => invoices[a]![side]), labels = TABLE_ACTS.map((a) => VERB[a])
const READ = 'create table public.invoices (\n  id uuid primary key default gen_random_uuid(),\n  user_id uuid not null,', NOW = '  user_id text not null,\n…\nalter table public.invoices enable row level security;', at = NOW.indexOf('text'), to = NOW.indexOf('alter')

export const metadata: Metadata = { ...pageMeta(LEAD, ABOUT_SITE, '/'), title: { absolute: 'SameLocks: do the locks still work?' } }
export default function Home() {
  return <Shell home nav={<><Link href="/#own">Check your app</Link><Link className="xs" href="/agents">For AI agents</Link><Link className="xs" href="/how-we-know">How we know</Link></>}>
    <Band labelledBy="say">
      <BandHead kind="wide" title="You moved your app to AWS. Do the locks still work?"><p>See who can get into your app today. Then move it to Amplify, and find out if anyone new gets in.</p></BandHead>
      <HeroKeys model={model} foot={<Actions><SampleLink turn href="/check?sample=crewboard">Check Crewboard</SampleLink><p className="small">Runs in this tab. No login, no AWS account.</p></Actions>}><strong>These are a stranger’s keys to Crewboard, a sample app.</strong> Each cut opens a lock. In the original, a stranger could read, add, change and delete invoices. On Amplify, those four no longer open. Pick a name on the keys to see what it opens.</HeroKeys>
    </Band>
    <section className="sec wrap halves" id="own"><div><h2>Try a sample, or your own app</h2><p className="soft gap-s">The samples come with this site, so they need no repo. Your own app gets the same check, and we say plainly what we could not test.</p><div className="push"><RepoForm /></div></div><Samples /></section>
    <Section title="Check it at three moments" intro="You do not have to move to use the first one."><ol className="moments">
      <li><h3>Before the move</h3><p>What can strangers read or change in your app right now?</p><div><SampleLink plain href="/check?sample=crewboard&view=today">See it on Crewboard</SampleLink></div></li>
      <li><h3>During the move</h3><p>Does the Amplify version let in anyone the original kept out?</p><div><SampleLink plain href="/check?sample=crewboard">Compare Crewboard</SampleLink></div></li>
      <li><h3>After the move</h3><p>Does your new migration open something by accident?</p><div><Link href="/change">Check what changed</Link></div></li></ol></Section>
    <LinkRows><LinkRow title="Let your AI agent check for you" action={<LinkButton line href="/agents">Set up your agent</LinkButton>}>Give it one line to follow, and it tests every migration here before it changes your database.</LinkRow></LinkRows>
    <Section title="How one table goes through it" intro={<>Crewboard’s <code>invoices</code> table, from start to finish.</>}><ol className="story">
      <li><div><h3>Read</h3><p>We find every table, rule, login and backend feature in the code. Nobody turned on row rules for this one.</p></div><CodeBlock label="The original table">{READ}</CodeBlock></li>
      <li><div><h3>Translate</h3><p>User IDs are text on Amplify, so the column changes. The table ships locked.</p></div><Arrive className="edits"><CodeBlock label="The table on Amplify" marks={[[at, at + 4], [to, NOW.length]]}>{NOW}</CodeBlock></Arrive></li>
      <li><div><h3>Attack</h3><p>We try to read, add, change and delete a row as a stranger, another user and the owner, on both versions.</p></div><TryLock halves={halves('before')} labels={labels}><strong>The original opens.</strong><br />The stranger’s key has a cut for each action, so every pin drops to the line.</TryLock></li>
      <li><div><h3>Compare</h3><p>The same attempt on Amplify is refused. Access was lost, not gained, so it does not block the download.</p></div><TryLock halves={halves('after')} labels={labels}><strong>Amplify stays shut.</strong><br />No cuts, so the pins block the lock. We call this stricter.</TryLock></li></ol></Section>
    <section className="sec wrap halves"><div className="stack-s"><h2>Does the browser copy match real Amplify?</h2><p className="soft">So far, yes. We ran the same attacks on the real thing and compared.</p><p><Link href="/how-we-know">How we know</Link></p></div>
      <div className="rows"><p><strong className="block">182 of 182 permissions matched</strong>Amplify’s local backend, across three samples.</p><p><strong className="block">63 of 63 matched on real AWS</strong>Crewboard, deployed on Amplify.</p></div></section>
    <section className="sec wrap halves"><div><h2>What it does not do</h2></div><ul className="rows"><li>Move existing data or users.</li><li>Convert file storage, live updates, scheduled jobs or Edge Functions. It lists each one with a next step.</li><li>Read private repos.</li><li>Check MySQL or MariaDB. They have no row rules to test.</li><li>Move apps that are not Supabase and React. It can still show who gets in today.</li><li>Click through your pages.</li></ul></section>
  </Shell>
}
