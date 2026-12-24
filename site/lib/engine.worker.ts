/// <reference lib="webworker" />
import { AGAIN } from './again.ts'
/**
 * Loads the files of the check, counts what arrives, and then starts the
 * engine's own worker. The page needs to know whether a file failed to arrive
 * or the check itself failed, because the two are put right in different ways.
 */
const [parserSize, programSize, dataSize] = (process.env.ENGINE_FULL ?? '').split(',').map(Number)
interface File { packed: string; size: number | undefined; type: string }
const PARSER: File = { packed: new URL('../generated/libpg-query.bin', import.meta.url).href, size: parserSize, type: 'application/wasm' }
const PROGRAM: File = { packed: new URL('../generated/pglite-program.bin', import.meta.url).href, size: programSize, type: 'application/wasm' }
const DATA: File = { packed: new URL('../generated/pglite-data.bin', import.meta.url).href, size: dataSize, type: 'application/octet-stream' }
const fetchFile = self.fetch.bind(self)
const missing = () => self.postMessage({ stage: 'file-missing' })

/** `sure`: every file came as we packed it, so the total from the build is right. */
let got = 0, sure = true, told = 0
const tell = () => { told = performance.now(); self.postMessage({ stage: 'loading', got, sure }) }
/** Every byte counted here has really arrived. Rejects unless the file is whole. */
async function load({ packed, size, type }: File): Promise<Blob> {
  // After a failure the page starts a second worker, which does not trust the copy the browser kept.
  const answer = await fetchFile(packed, self.name === AGAIN ? { cache: 'reload' } : {})
  if (!answer.ok || !answer.body) throw new Error('A file did not arrive.')
  const parts: Uint8Array<ArrayBuffer>[] = [], reader = answer.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    got += value.byteLength
    if (performance.now() - told > 100) tell()
  }
  const file = new Blob(parts), start = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  // A server on the way may have unpacked it already, so the file itself decides, not its headers.
  const zipped = start[0] === 0x1f && start[1] === 0x8b
  if (!zipped) sure = false
  tell()
  const whole = zipped ? await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).blob() : file
  if (size && whole.size !== size) throw new Error('A file arrived damaged.')
  return whole.slice(0, whole.size, type)
}
tell()
const parser = load(PARSER), program = load(PROGRAM), data = load(DATA), all = Promise.all([parser, program, data])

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
