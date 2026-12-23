/// <reference lib="webworker" />
/**
 * Starts the engine's own worker, and tells the page which part it has reached.
 * The page needs to know whether a file failed to arrive or the check itself
 * failed, because the two are put right in different ways.
 */
const early: MessageEvent[] = []
// The SQL parser asks for this file as soon as it loads, by a name the build has changed.
const parser = new URL('../../node_modules/libpg-query/wasm/libpg-query.wasm', import.meta.url).href
const fetchFile = self.fetch.bind(self)
self.fetch = async (input, init) => {
  try {
    const answer = await fetchFile(/(^|\/)libpg-query\.wasm$/.test(String(input)) ? parser : input, init)
    if (!answer.ok) self.postMessage({ stage: 'file-missing' })
    return answer
  } catch (e) {
    self.postMessage({ stage: 'file-missing' })
    throw e
  }
}
self.onmessage = (e: MessageEvent) => void early.push(e)

import('@samelocks/engine/worker').then(
  () => {
    self.postMessage({ stage: 'ready' })
    // The engine has put its own handler in place by now.
    for (const e of early) self.onmessage?.(e)
  },
  () => {
    self.postMessage({ stage: 'file-missing' })
    self.postMessage({ stage: 'failed', message: 'The check could not be loaded.' })
  },
)
export {}
