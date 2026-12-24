import type { APIRequestContext } from '@playwright/test'
import sample from '../data/samples/crewboard.json' with { type: 'json' }

export const files = sample.sql
let visitor = 0
/** Asks as an agent would. Each call is another visitor, and it waits its turn: the server runs one check at a time. */
export async function ask(api: APIRequestContext, data: object) {
  for (let i = 0; ; i++) {
    const r = await api.post('/api/check', { data, headers: { 'x-forwarded-for': `10.9.${process.pid % 250}.${visitor++ % 250}` } }), body = await r.json()
    if (body.code !== 'busy' || i > 40) return body
    await new Promise((f) => setTimeout(f, 400))
  }
}
export const results = async (api: APIRequestContext, status: 'failed'): Promise<string> => { const r = await ask(api, { files, change: 'creat table x', share: true }); if (r.status !== status) throw new Error(JSON.stringify(r)); return r.link }
