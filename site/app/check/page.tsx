import type { Metadata } from 'next'
import { Suspense } from 'react'
import { Shell } from '@/components/Shell'
import { CheckPage } from './CheckPage'

export const metadata: Metadata = { title: 'Check an app', description: 'Find out who can get into an app, and whether moving it to AWS Amplify lets anyone new in. It runs in this tab.' }
export default function Page() { return <Suspense fallback={<Shell><div className="blank"><noscript><p className="wrap sec">The check runs in your browser, so it needs JavaScript. Turn it on for this page, then load it again.</p></noscript></div></Shell>}><CheckPage /></Suspense> }
