import { repoRoute, repoRouteWithin } from '@samelocks/server'
import { database } from '@/lib/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30
let route: typeof repoRoute | null = null
/** With a database, reading repos stays inside a daily budget. */
export const GET = (req: Request) => (route ??= ((rpc) => (rpc ? repoRouteWithin(rpc) : repoRoute))(database()))(req)
