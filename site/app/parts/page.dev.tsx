import type { Metadata } from 'next'
import { PartsPage } from './PartsPage'

/** Every shared part in every state. The file name keeps it out of the production build. */
export const metadata: Metadata = { title: 'Parts' }
export default function Page() { return <PartsPage /> }
