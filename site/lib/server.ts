import 'server-only'
import { serverRpc, type ProbeTarget, type Rpc } from '@samelocks/server'

const answer = (what: string) => Response.json({ code: 'unavailable', message: what }, { status: 503, headers: { 'cache-control': 'no-store' } })
/** The database exists only where Amplify provides it. Without one, the page says so plainly. */
export const noStore = () => answer('Saving results is not set up on this copy of the site.')
export const noProbe = () => answer('The live check is not set up on this copy of the site.')

let store: Rpc | null = null
export function database(): Rpc | null {
  if (!process.env.AMPLIFY_BACKEND_URL) return null
  return (store ??= serverRpc())
}
/** The deployed sample and its two ordinary test accounts. Read here only, and never sent to a browser. */
export function probeTarget(): ProbeTarget | null {
  const { PROBE_URL: url, PROBE_KEY: key, PROBE_OWNER_EMAIL, PROBE_OWNER_PASSWORD, PROBE_OTHER_EMAIL, PROBE_OTHER_PASSWORD } = process.env
  if (!url || !key || !PROBE_OWNER_EMAIL || !PROBE_OWNER_PASSWORD || !PROBE_OTHER_EMAIL || !PROBE_OTHER_PASSWORD) return null
  return { url, key, owner: { email: PROBE_OWNER_EMAIL, password: PROBE_OWNER_PASSWORD }, other: { email: PROBE_OTHER_EMAIL, password: PROBE_OTHER_PASSWORD } }
}
