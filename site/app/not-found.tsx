import type { Metadata } from 'next'
import { LinkButton, NavLink } from '@/components/Button'
import { ErrorDrawing } from '@/components/ErrorPanel'
import { Shell } from '@/components/Shell'

export const metadata: Metadata = { title: 'No page here' }
export default function NotFound() {
  return <Shell nav={<NavLink href="/#own">Check your app</NavLink>}><div className="wrap gone"><h1>There is no page here.</h1><p>Check the address, or start from the first page.</p><span className="on-page"><ErrorDrawing name="missing" /></span><LinkButton href="/">Go to the first page</LinkButton></div></Shell>
}
