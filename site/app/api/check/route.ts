import path from 'node:path'
import { checkRoutes } from '@samelocks/server/check'
import { CLI, PUBLISHED } from '@/lib/agents'
import { database } from '@/lib/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
let routes: ReturnType<typeof checkRoutes> | null = null
/** Built by `npm run build:check`. next.config.ts sends it along with this route. */
const worker = path.join(process.cwd(), '../packages/cli/dist/check-worker.mjs')
const ready = () => { const rpc = database(); return rpc && (routes ??= checkRoutes(rpc, { worker, ...(PUBLISHED && { cli: `${CLI} check .` }) })) }
/** The daily limit is kept in the database, so nothing runs without one. */
const off = () => Response.json({ status: 'not_checked', code: 'unavailable', message: 'Checks on the server are not set up on this copy of the site.', next: 'Nothing was tested. Do not tell the user this passed.' }, { status: 503, headers: { 'cache-control': 'no-store' } })
export const GET = (req: Request) => ready()?.GET(req) ?? off()
export const POST = (req: Request) => ready()?.POST(req) ?? off()
