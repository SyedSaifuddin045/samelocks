/** The worker before it is built, for tests and for running from source. Apart from node.ts, because a site's bundler would try to follow it. */
export const SOURCE = new URL('./node-worker.ts', import.meta.url)
