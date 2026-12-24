import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { NextConfig } from 'next'
import { feedbackLink } from './lib/links'

const dev = process.env.NODE_ENV === 'development'

/**
 * Nothing on the site comes from another host, and nothing is sent to one.
 * WebAssembly runs the databases. Next.js writes small inline scripts into
 * static pages, which is why inline scripts are allowed. Eval is not.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  `connect-src 'self'${dev ? ' ws:' : ''}`,
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

/** Written by scripts/pack.mjs, which the build runs first. */
const sizes = JSON.parse(readFileSync(path.join(import.meta.dirname, 'generated/sizes.json'), 'utf8')) as Record<'libpg-query' | 'pglite-program' | 'pglite-data', { packed: number; full: number }>

if (process.env.FEEDBACK_URL && !feedbackLink(process.env.FEEDBACK_URL, false)) console.warn('FEEDBACK_URL is not used, because it does not start with https:// or mailto:.')

const config: NextConfig = {
  // How much a check has to load, and how large each file is once unpacked.
  // The site's address and the one for reporting problems are written in during the build too, because the server that answers links does not know them.
  env: { SITE_URL: process.env.SITE_URL ?? 'http://localhost:3000', FEEDBACK_URL: process.env.FEEDBACK_URL ?? '', ENGINE_BYTES: String(Object.values(sizes).reduce((n, f) => n + f.packed, 0)), ENGINE_FULL: [sizes['libpg-query'], sizes['pglite-program'], sizes['pglite-data']].map((f) => f.full).join() },
  // The engine and the server are TypeScript source in this repo.
  transpilePackages: ['@samelocks/engine', '@samelocks/server'],
  turbopack: { root: path.join(import.meta.dirname, '..') },
  outputFileTracingRoot: path.join(import.meta.dirname, '..'),
  // The check that agents ask for runs in a thread, from files that `npm run build:check` makes.
  outputFileTracingIncludes: { '/api/check': ['../packages/cli/dist/check-worker.mjs', '../packages/cli/dist/*.wasm', '../packages/cli/dist/*.data', '../packages/cli/dist/*.tar.gz'] },
  poweredByHeader: false,
  // Next.js would otherwise write an AGENTS.md here while developing.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // `page.dev.tsx` is a page only while developing. The parts page uses it.
  pageExtensions: dev ? ['dev.tsx', 'tsx', 'ts'] : ['tsx', 'ts'],
  headers: async () => [{
    source: '/:path*',
    headers: [
      { key: 'Content-Security-Policy', value: csp },
      { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), microphone=(), payment=(), usb=()' },
    ],
  }],
}
export default config
