/// <reference lib="webworker" />
import { run, testChange, checkPostgres, checkProject, type PostgresOptions, testChanges, type ChangeInput, type ChangesInput, type Input, type SqlFile } from './index.ts'

// The SQL parser looks for its .wasm beside this script, but bundlers rename and move it.
// This URL makes the bundler include the file; the wrapper sends the parser to it.
const parser = new URL('../../../node_modules/libpg-query/wasm/libpg-query.wasm', import.meta.url).href
const load = self.fetch.bind(self)
self.fetch = (input, init) => load(typeof input === 'string' && /(^|\/)libpg-query\.wasm$/.test(input) ? parser : input, init)

self.onmessage = async ({ data }: MessageEvent<Input | ChangeInput | ChangesInput | { project: SqlFile[] } | { postgres: SqlFile[]; options?: PostgresOptions }>) => {
  try {
    const report = 'project' in data ? await checkProject(data.project, (key, cell) => self.postMessage({ stage: 'cell', key, cell }))
      : 'postgres' in data ? await checkPostgres(data.postgres, data.options, (key, cell) => self.postMessage({ stage: 'cell', key, cell }))
      : 'later' in data ? await testChanges(data.base, data.later, (path, side, key, cell) => self.postMessage({ stage: 'cell', path, side, key, cell }))
      : 'change' in data ? await testChange(data, (side, key, cell) => self.postMessage({ stage: 'cell', side, key, cell }))
      : await run(data, (p) => self.postMessage(p))
    self.postMessage({ stage: 'done', report })
  }
  catch (e) { self.postMessage({ stage: 'failed', message: (e as Error).message }) }
}
