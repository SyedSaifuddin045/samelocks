/// <reference lib="webworker" />
/**
 * Loads the files of the check, counts what arrives, and then starts the
 * engine's own worker. The page needs to know whether a file failed to arrive
 * or the check itself failed, because the two are put right in different ways.
 */
const FILES = {
  parser: new URL('../../node_modules/libpg-query/wasm/libpg-query.wasm', import.meta.url).href,
  program: new URL('../../node_modules/@electric-sql/pglite/dist/pglite.wasm', import.meta.url).href,
  data: new URL('../../node_modules/@electric-sql/pglite/dist/pglite.data', import.meta.url).href,
}
const fetchFile = self.fetch.bind(self)
const missing = () => self.postMessage({ stage: 'file-missing' })

let got = 0, told = 0
const tell = (now = performance.now()) => { told = now; self.postMessage({ stage: 'loading', got }) }
/** Every byte counted here has really arrived, after the browser has unpacked it. */
async function load(url: string): Promise<Blob> {
  const answer = await fetchFile(url)
  if (!answer.ok || !answer.body) throw new Error('A file did not arrive.')
  const parts: Uint8Array<ArrayBuffer>[] = [], reader = answer.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    got += value.byteLength
    if (performance.now() - told > 100) tell()
  }
  tell()
  return new Blob(parts, { type: url.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' })
}
tell()
const parser = load(FILES.parser), program = load(FILES.program), data = load(FILES.data), all = Promise.all([parser, program, data])

// The engine asks for these files by names the build has changed. It gets the ones that are here already.
self.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input), here = /(^|\/)libpg-query(\.[\w-]+)?\.wasm$/.test(url) ? parser : /(^|\/)pglite(\.[\w-]+)?\.wasm$/.test(url) ? program : /(^|\/)pglite(\.[\w-]+)?\.data$/.test(url) ? data : null
  try {
    if (here) return new Response(await here)
    const answer = await fetchFile(input, init)
    if (!answer.ok) missing()
    return answer
  } catch (e) { missing(); throw e }
}

Promise.all([import('@samelocks/engine/worker'), all]).then(
  () => { tell(); self.postMessage({ stage: 'ready' }) },
  missing,
)
export {}
