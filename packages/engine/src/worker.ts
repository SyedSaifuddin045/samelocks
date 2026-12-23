/// <reference lib="webworker" />
import { run, type Input } from './index.ts'
self.onmessage = async ({ data }: MessageEvent<Input>) => {
  try { self.postMessage({ stage: 'done', report: await run(data, (p) => self.postMessage(p)) }) }
  catch (e) { self.postMessage({ stage: 'failed', message: (e as Error).message }) }
}
