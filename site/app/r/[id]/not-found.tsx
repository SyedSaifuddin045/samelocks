import { NavLink } from '@/components/Button'
import { ErrorDrawing } from '@/components/ErrorPanel'
import { SampleLink } from '@/components/SampleLink'
import { Shell } from '@/components/Shell'

export default function NoResult() {
  return <Shell nav={<NavLink href="/#own">Check your app</NavLink>}><div className="wrap gone"><h1>There is no result with that link.</h1><p>Check that the whole address was copied. You can also run the check yourself. It takes a few seconds.</p><span className="on-page"><ErrorDrawing name="missing" /></span><SampleLink href="/check?sample=crewboard">Check Crewboard</SampleLink></div></Shell>
}
