import type { Metadata } from 'next'
import { Suspense } from 'react'
import { Shell } from '@/components/Shell'
import { ChangePage } from './ChangePage'

export const metadata: Metadata = { title: 'Check what changed', description: 'Test a new migration before you deploy it, and find out whether it lets anyone new into your app.' }
export default function Page() { return <Suspense fallback={<Shell here="After the move"><div className="blank-page" /></Shell>}><ChangePage /></Suspense> }
