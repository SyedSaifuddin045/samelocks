/// <reference lib="webworker" />
import { run, testChange, type ChangeInput, type Input } from './index.ts'

// The SQL parser looks for its .wasm beside this script, but bundlers rename and move it.
// This URL makes the bundler include the file; the wrapper sends the parser to it.
const parser = new URL('../../../node_modules/libpg-query/wasm/libpg-query.wasm', import.meta.url).href
const load = self.fetch.bind(self)
self.fetch = (input, init) => load(typeof input === 'string' && /(^|\/)libpg-query\.wasm$/.test(input) ? parser : input, init)

self.onmessage = async ({ data }: MessageEvent<Input | ChangeInput>) => {
  try { self.postMessage({ stage: 'done', report: 'change' in data ? await testChange(data, (side, key, cell) => self.postMessage({ stage: 'cell', side, key, cell })) : await run(data, (p) => self.postMessage(p)) }) }
  catch (e) { self.postMessage({ stage: 'failed', message: (e as Error).message }) }
}
