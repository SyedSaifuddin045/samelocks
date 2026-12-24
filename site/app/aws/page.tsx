import { pageMeta } from '@/lib/meta'
import { LivePage } from './LivePage'

export const metadata = pageMeta('Crewboard on AWS', 'The same attack, run on a copy of Crewboard deployed on AWS Amplify.', '/aws')
export default function Page() { return <LivePage /> }
