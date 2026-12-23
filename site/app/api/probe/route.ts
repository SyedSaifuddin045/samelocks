import { probeRoutes, runProbe, type ProbePlan } from '@samelocks/server'
import plan from '@/data/probe-plan.json'
import { database, noProbe, probeTarget } from '@/lib/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
function ready() {
  const rpc = database(), target = probeTarget()
  return rpc && target && probeRoutes(rpc, () => runProbe(plan as unknown as ProbePlan, target))
}
export const GET = (req: Request) => ready()?.GET(req) ?? noProbe()
export const POST = (req: Request) => ready()?.POST(req) ?? noProbe()
