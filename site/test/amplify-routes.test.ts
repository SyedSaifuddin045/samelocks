import { expect, test } from 'vitest'
import { sendPartsToServer } from '../scripts/amplify-routes.mjs'

const cookie = { source: '^/x$', condition: { operationType: 'Header', key: 'cookie', value: 'bypass=1', operation: 'Contains' }, lifecycle: 'preCache', target: { kind: 'compute', computeName: 'default' } }, page = { source: '^/check$', target: { kind: 'rewrite', targetUri: '/check.html' } }
test('requests for part of a page go to the server, before the static page is matched', () => {
  const { routes } = sendPartsToServer({ version: 1, routes: [cookie, page] })
  expect(routes[0]).toEqual({ ...cookie, condition: { ...cookie.condition, key: 'rsc', value: '1' } })
  expect(routes.slice(1)).toEqual([cookie, page])
})
test('an unknown manifest, or one that is done already, is left alone', () => {
  expect(sendPartsToServer({ version: 1, routes: [page] })).toBeNull()
  expect(sendPartsToServer(sendPartsToServer({ version: 1, routes: [cookie, page] }))).toBeNull()
})
