import { databaseRoute, reading } from '@samelocks/server'
import { database } from '@/lib/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30
let route: ReturnType<typeof databaseRoute> | null = null
/** Shares the daily budget for reading repos. */
export const POST = (req: Request) => (route ??= ((rpc) => { const spend = rpc && reading(rpc); return databaseRoute({}, spend ? (_, job) => spend(job) : undefined) })(database()))(req)
