import { Suspense } from 'react'
import { Shell } from '@/components/Shell'
import { pageMeta } from '@/lib/meta'
import { ChangePage } from './ChangePage'

export const metadata = pageMeta('Check what changed', 'Test a new migration before you deploy it, and find out whether it lets anyone new into your app.', '/change')
export default function Page() { return <Suspense fallback={<Shell here="After the move"><div className="blank-page" /></Shell>}><ChangePage /></Suspense> }
