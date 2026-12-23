import { LinkButton } from '@/components/Button'
import { ErrorDrawing } from '@/components/ErrorPanel'
import { Shell } from '@/components/Shell'

export default function NoResult() {
  return <Shell><div className="wrap gone"><h1>There is no result with that link.</h1><p>Check that the whole address was copied. You can also run the check yourself. It takes about a second.</p><span className="on-page"><ErrorDrawing name="missing" /></span><LinkButton href="/check?sample=crewboard">Check Crewboard</LinkButton></div></Shell>
}
