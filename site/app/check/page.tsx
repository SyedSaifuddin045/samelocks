import { Suspense } from 'react'
import { Shell } from '@/components/Shell'
import { pageMeta } from '@/lib/meta'
import { CheckPage } from './CheckPage'

export const metadata = pageMeta('Check an app', 'Find out who can get into an app, and whether moving it to AWS Amplify lets anyone new in. It runs in this tab.', '/check')
export default function Page() { return <Suspense fallback={<Shell><div className="blank"><noscript><p className="wrap sec">The check runs in your browser, so it needs JavaScript. Turn it on for this page, then load it again.</p></noscript></div></Shell>}><CheckPage /></Suspense> }
