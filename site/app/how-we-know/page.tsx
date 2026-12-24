import Link from 'next/link'
import type { ReactNode } from 'react'
import { Arrive } from '@/components/Arrive'
import { OutLink } from '@/components/Button'
import { Shell } from '@/components/Shell'
import { REPO_PUBLIC, REPO_URL } from '@/lib/links'
import { pageMeta } from '@/lib/meta'

export const metadata = pageMeta('How we know', 'What we compared the browser check with, what matched, and what it cannot tell you.', '/how-we-know')
const Fact = ({ figure, children }: { figure: string; children: ReactNode }) => <div className="ev"><strong>{figure}</strong><p>{children}</p></div>
const REPOS = [['full', 12, 'passed in full'], ['', 20, 'checked, but not a pass'], ['none', 9, 'could not be checked']] as const

// Every figure here comes from docs/evidence. Change it there first.
export default function HowWeKnow() {
  return <Shell here="How we know" nav={<Link href="/#own">Check an app</Link>}><div className="wrap"><div className="read">
    <section><h1>How we know, and what we don’t</h1><p className="lead">The check runs on simulated copies of two databases, in your browser. So the fair question is whether those copies behave like the real thing.</p></section>
    <section><h2>We ran the same attacks on real Amplify</h2><div className="rows">
      <Fact figure="182 of 182">locks matched Amplify’s own local backend, across all three samples. None was looser.</Fact>
      <Fact figure="114 of 114">matched the local backend for an Amplify project we did not translate. We wrote that project ourselves.</Fact>
      <Fact figure="63 of 63">matched on real AWS, for Crewboard. Team roles and Chat have not been deployed there.</Fact>
      <Fact figure="1 to 3 seconds">to open a sample and check it in full, in Chromium on a laptop.</Fact></div></section>
    <section><h2>We ran them on a real Postgres server too</h2><div className="rows"><Fact figure="3,836 of 3,836">locks matched Postgres 16, across 54 public projects that are not Supabase or Amplify apps. Function calls were not compared.</Fact></div></section>
    <section><h2>We tried moving 41 public repos</h2>
      <Arrive><div className="repos" aria-hidden="true">{REPOS.flatMap(([look, n]) => Array.from({ length: n }, (_, i) => ({ look, key: look + i }))).map(({ look, key }, i) => <i key={key} className={look} style={{ transitionDelay: `${i * 18}ms` }} />)}</div></Arrive>
      <ul className="repos-key">{REPOS.map(([look, n, says]) => <li key={look}><i className={look} />{n} {says}</li>)}</ul>
      <p>Most of the others were blocked because their own SQL does not load from scratch, or because some locks could not be tested.</p><p><strong>We saw no false pass, but we have no answer key to prove there are none.</strong></p></section>
    <section><h2>What happens to a database link</h2><ul className="rows"><li>Your browser sends it to our server once, inside the request and never in a web address. We do not save it or write it down.</li><li>The server connects over an encrypted line, in a session that can only read. It asks one question about how your tables are set up and locked, and hangs up. It does not read the rows in them.</li><li>Encrypted is not the same as proven. We do not check that the server at the other end is really yours, as most database tools do not either unless you give them a certificate.</li><li>Rather not share it? “Copy and paste” does the same check, and nothing leaves your browser. You can also change the database password afterwards.</li><li>We compared this with the files it came from, on a real Postgres 16 server: all 287 locks behaved the same, across six databases. We have not tried it on a live Supabase project yet.</li></ul></section>
    <section><h2>What this cannot tell you</h2><ul className="rows"><li>The check passes in Safari’s engine, WebKit, and in phone-sized windows, but Safari itself and real phones are untested.</li><li>Files, live updates and Edge Functions are listed, not attacked.</li><li>Our test rows are fixed. A rule that lets people in only for certain rows is reported for you to read.</li><li>Whether open access is a mistake. A public blog should be public. You decide.</li></ul></section>
    {REPO_PUBLIC && <section><p><OutLink href={`${REPO_URL}/tree/main/docs/evidence`}>Read the full test records</OutLink></p></section>}
  </div></div></Shell>
}
