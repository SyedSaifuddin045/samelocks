import Link from 'next/link'
import type { ReactNode } from 'react'
import { FEEDBACK, REPO_PUBLIC, REPO_URL } from '@/lib/links'
import { OutLink } from './Button'

export const TODAY = 'Who can get in today'

export const Mark = () => <svg viewBox="0 0 28 26" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M13 0A13 13 0 0 0 13 26V20H8.8L10.1 13.9A4.6 4.6 0 0 1 13 6ZM15 0A13 13 0 0 1 15 26V20H19.2L17.9 13.9A4.6 4.6 0 0 0 15 6Z" /></svg>
/** The hatching that every drawing uses for "not tested". */
export const Hatch = () => <svg width="0" height="0" className="defs" aria-hidden="true"><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect className="hatch-back" width="6" height="6" /><path className="hatch-line" d="M1 0V6" /></pattern></svg>

/** The frame around every page. */
/** A label too long to stand beside the logo on a phone goes under it, so it is never cut. */
export function Shell({ here, nav, children, home = false }: { here?: string; nav?: ReactNode; children: ReactNode; home?: boolean }) {
  return <div className={`shell ${home ? 'home' : ''}`}>
    <a className="skip" href="#main">Skip to the content</a>
    <header className="wrap top">
      <Link className="mark" href="/"><Mark />SameLocks</Link>
      {here && <span className={`here ${here !== TODAY && here.length > 10 && !(nav && here.length <= 14) ? 'long' : ''}`}>{here === TODAY ? <><span className="xs">{here}</span><span className="only-s">Today</span></> : here}</span>}
      <nav aria-label="Main">{nav ?? <Link href="/#own">Check another<span className="xs">&nbsp;app</span></Link>}</nav>
    </header>
    <main id="main" tabIndex={-1}>{children}</main>
    <footer className="foot"><div className="wrap">
      <p>We test private copies, and never change your real database. <Link href="/how-we-know">How we know</Link></p>
      <p><Link href="/agents">For AI agents</Link></p>
      {FEEDBACK && <p><OutLink href={FEEDBACK}>Report a problem</OutLink></p>}
      <p>{REPO_PUBLIC ? <><OutLink href={REPO_URL}>Source code</OutLink>, Apache-2.0.</> : 'Licence: Apache-2.0.'} Not affiliated with AWS, Supabase, Lovable, Bolt or Replit.</p>
    </div></footer>
  </div>
}
