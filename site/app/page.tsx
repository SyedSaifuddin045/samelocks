import type { Metadata } from 'next'
import recorded from '@/data/recorded.json'
import { Actions, LinkButton, NavLink } from '@/components/Button'
import { AppForm } from '@/components/AppForm'
import { HeroKeys } from '@/components/HeroKeys'
import { Lock } from '@/components/Lock'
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

export const metadata: Metadata = { ...pageMeta(LEAD, ABOUT_SITE, '/'), title: { absolute: 'SameLocks: do the locks still work?' } }
export default function Home() {
  return <Shell home nav={<><NavLink href="/#own">Check your app</NavLink><NavLink className="xs" href="/#how">How to use it</NavLink><NavLink className="xs" href="/agents">For AI agents</NavLink><NavLink className="xs" href="/how-we-know">How we know</NavLink></>}>
    <Band labelledBy="say">
      <BandHead kind="wide" title="You moved your app to AWS. Do the locks still work?"><p>Your app has locks that decide who can see and change your data. SameLocks tries every one, before and after a move to AWS Amplify, and shows you who gets in.</p></BandHead>
      <HeroKeys model={model} foot={<Actions><SampleLink turn href="/check?sample=crewboard&slow=1">Watch a check, step by step</SampleLink><p className="small">Takes about a minute. No sign-up.</p></Actions>}><strong>These are a stranger’s keys to Crewboard, a sample app.</strong> Each cut opens a lock. In the original, a stranger could read, add, change and delete invoices. On Amplify, those four no longer open. Pick a name on the keys to see what it opens.</HeroKeys>
    </Band>
    <Section id="how" title="How to use it" intro="You do not need to know any code."><ol className="how">
      <li><h3>Show us your app</h3><p>Paste a link to its code, or connect its database. No app yet? Start with one of our samples.</p></li>
      <li><h3>Watch us try to get in</h3><p>We make a private copy with made-up rows. Then we try to read, add, change and delete them as three different people. Your real app is never touched.</p></li>
      <li><h3>See who got in, and fix it</h3><p>You get a plain list of what is open, and a fix to copy where we have one. Moving to Amplify? Compare both versions and download the new one.</p></li></ol></Section>
    <div className="tinted" id="own"><section className="wrap own"><div><h2>Check your app</h2><p className="soft">For apps built on Supabase, Postgres or AWS Amplify. Built it with an AI tool such as Lovable or Bolt? It probably uses one of these.</p></div><AppForm /></section></div>
    <Section id="samples" title="Or try a sample" intro="Three small apps we made. They open right away."><Samples /></Section>
    <Section title="How we try to get in" intro="Crewboard keeps its invoices in a table. Nobody had put a lock on it."><ul className="who">
        <li><h3>Stranger</h3><p>Someone who has not signed in. Usually they should get nothing.</p></li>
        <li><h3>Another user</h3><p>Someone with an account, trying to reach rows that are not theirs.</p></li>
        <li><h3>Owner</h3><p>The person the rows belong to. They should still get in.</p></li></ul>
      <ol className="story">
      <li><div><h3>The stranger tries the original</h3><p>They could read, add, change and delete anyone’s invoices.</p></div><TryLock halves={halves('before')} labels={labels}><strong>It opens.</strong><br />The key has a cut for each action, so every pin drops to the line.</TryLock></li>
      <li><div><h3>The stranger tries Amplify</h3><p>The same four tries are refused. We locked the table when we rewrote it.</p></div><TryLock halves={halves('after')} labels={labels}><strong>It stays shut.</strong><br />The key has no cuts, so the pins block the lock.</TryLock></li></ol></Section>
    <Section title="What the answers mean"><ul className="means">
      <li><Lock size="big" before="deny" after="deny" /><div><h3>Same</h3><p>The move changed nothing here.</p></div></li>
      <li><Lock size="big" before="allow" after="deny" verdict="stricter" /><div><h3>Stricter</h3><p>Fewer people get in than before. Check that nobody needs it.</p></div></li>
      <li><Lock size="big" before="deny" after="allow" verdict="looser" /><div><h3>Looser</h3><p>Someone new gets in. We stop you from downloading this version.</p></div></li>
      <li><Lock size="big" before="untested" after="untested" /><div><h3>Not tested</h3><p>We could not try it, so we never count it as a pass.</p></div></li></ul></Section>
    <Section title="When to check" intro="You do not have to move to use the first one."><ol className="moments">
      <li><h3>Before you move</h3><p>What can strangers read or change in your app right now?</p><div><SampleLink line href="/check?sample=crewboard&view=today">See it on Crewboard</SampleLink></div></li>
      <li><h3>While you move</h3><p>Does the Amplify version let in anyone the original kept out?</p><div><SampleLink line href="/check?sample=crewboard">Compare Crewboard</SampleLink></div></li>
      <li><h3>After you move</h3><p>Does your next database change open something by accident?</p><div><LinkButton line href="/change">Check what changed</LinkButton></div></li></ol></Section>
    <LinkRows><LinkRow title="Let your AI agent check for you" action={<LinkButton line href="/agents">Set up your agent</LinkButton>}>Give it one line to follow, and it tests every database change here before it touches your app.</LinkRow></LinkRows>
    <section className="sec wrap halves"><div className="stack-s"><h2>Does our copy behave like real Amplify?</h2><p className="soft">So far, yes. We made the same tries on the real thing and compared.</p><div className="push"><LinkButton line href="/how-we-know">How we know</LinkButton></div></div>
      <div className="rows"><p><strong className="block">182 of 182 locks matched</strong>Amplify running on our own computer, across three samples.</p><p><strong className="block">63 of 63 locks matched on real AWS</strong>Crewboard, running on Amplify.</p></div></section>
    <section className="sec wrap halves"><div><h2>What it does not do</h2></div><ul className="rows"><li>Move your existing data or users.</li><li>Convert file storage, live updates, scheduled jobs or server functions. It lists each one with a next step.</li><li>Read private GitHub projects. Connect the database instead.</li><li>Check MySQL, SQL Server or MongoDB. Their locks work in another way.</li><li>Write the Amplify version of apps that are not on Supabase. It can still show who gets in today.</li><li>Click through your pages.</li></ul></section>
  </Shell>
}
