import { receiptRoutes } from '@samelocks/server'
import { database, noStore } from '@/lib/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
let routes: ReturnType<typeof receiptRoutes> | null = null
const ready = () => { const rpc = database(); return rpc && (routes ??= receiptRoutes(rpc)) }
export const GET = (req: Request) => ready()?.GET(req) ?? noStore()
export const POST = (req: Request) => ready()?.POST(req) ?? noStore()
