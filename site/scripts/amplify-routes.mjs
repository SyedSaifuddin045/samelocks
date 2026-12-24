// Runs after Amplify's Next.js adapter, on the output it wrote.
// The adapter answers every request for a static page with the whole page, even when Next.js asks only for
// the part that changes (the `RSC: 1` header). Next.js then reloads the page, which loses the results in memory.
// This sends those requests to the server, which has the right answer. It copies the shape of the adapter's own
// rule for preview mode. If that rule is gone, nothing is changed: links then reload the page, and still work.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export function sendPartsToServer(manifest) {
  const routes = manifest.routes ?? [], isRsc = (r) => r.condition?.key === 'rsc'
  const at = routes.findIndex((r) => r.condition?.operationType === 'Header' && r.condition.key === 'cookie' && r.target?.kind === 'compute' && r.lifecycle === 'preCache')
  if (at < 0 || routes.some(isRsc)) return null
  const rule = { ...routes[at], condition: { ...routes[at].condition, key: 'rsc', value: '1' } }
  return { ...manifest, routes: [...routes.slice(0, at), rule, ...routes.slice(at)] }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = new URL('../.amplify/deployment-manifest.json', import.meta.url), next = sendPartsToServer(JSON.parse(readFileSync(file, 'utf8')))
  if (next) writeFileSync(file, JSON.stringify(next, null, 2))
  console.log(next ? 'Requests for part of a page now go to the server.' : 'The Amplify manifest has changed or is done already, so its routes were left alone. Check that links do not reload the page.')
}
