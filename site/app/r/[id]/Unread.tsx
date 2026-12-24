'use client'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { Button } from '@/components/Button'
import { ErrorPanel } from '@/components/ErrorPanel'
import { SampleLink } from '@/components/SampleLink'

/** The result may exist, but it could not be read. */
export function Unread({ off }: { off: boolean }) {
  const router = useRouter(), [busy, start] = useTransition()
  return <div className="wrap gone"><h1>We could not open this result.</h1><ErrorPanel trouble={off ? { what: 'Saved results are not set up on this copy of the site.', fix: 'You can still run the check yourself.', drawing: 'missing' } : { what: 'The server that keeps results did not answer.', fix: 'The link may still be good. Try again in a minute.', drawing: 'broken' }}>{!off && <Button busy={busy} onClick={() => start(() => router.refresh())}>Try again</Button>}<SampleLink line={!off} href="/check?sample=crewboard">Check Crewboard</SampleLink></ErrorPanel></div>
}
