import type { Metadata } from 'next'
import { LivePage } from './LivePage'

export const metadata: Metadata = { title: 'Crewboard on AWS', description: 'The same attack, run on a copy of Crewboard deployed on AWS Amplify.' }
export default function Page() { return <LivePage /> }
