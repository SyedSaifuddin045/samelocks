export class Refusal extends Error { status: number; code: string; constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code } }

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers } })

/** Turns a refusal into a plain answer, and hides the details of anything unexpected. */
export const handler = (fn: (req: Request) => Promise<Response>) => async (req: Request): Promise<Response> => {
  try { return await fn(req) } catch (e) {
    if (e instanceof Refusal) return json({ code: e.code, message: e.message }, e.status)
    console.error(e)
    return json({ code: 'failed', message: 'Something went wrong on our side. The samples still work.' }, 500)
  }
}

/** Only good enough for a brake: someone determined can send a false address. The daily budget is the real limit. */
export const visitorOf = (req: Request) => req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'

/** A brake per visitor and server instance. */
export function limiter(max: number, windowMs: number) {
  const seen = new Map<string, number[]>()
  return (req: Request) => {
    const who = visitorOf(req), now = Date.now()
    const recent = (seen.get(who) ?? []).filter((t) => now - t < windowMs)
    if (recent.length >= max) throw new Refusal(429, 'slow_down', 'Too many requests. Try again in a minute.')
    seen.set(who, [...recent, now])
    if (seen.size > 5000) seen.delete(seen.keys().next().value!)
  }
}

export async function readBody(stream: ReadableStream<Uint8Array> | null, max: number, tooBig: () => Refusal): Promise<Uint8Array> {
  const parts: Uint8Array[] = []; let size = 0
  if (stream) for await (const part of stream as unknown as AsyncIterable<Uint8Array>) { size += part.length; if (size > max) throw tooBig(); parts.push(part) }
  return Buffer.concat(parts)
}
