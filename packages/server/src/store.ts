import { createClient } from '@aws-amplifygen3/backend-client-js'
import { fromNodeProviderChain } from '@aws-sdk/credential-providers'

export type Rpc = (name: string, args?: Record<string, unknown>) => Promise<unknown>
/** Calls the site's own database as the server. Never import this from browser code. */
export function serverRpc(url = process.env.AMPLIFY_BACKEND_URL, awsCredentialsProvider = fromNodeProviderChain()): Rpc {
  if (!url) throw new Error('AMPLIFY_BACKEND_URL is not set')
  const db = createClient(url, { awsCredentialsProvider })
  return async (name, args) => { const { data, error } = await db.rpc(name as never, args as never); if (error) throw Object.assign(new Error(error.message), { code: error.code }); return data }
}
