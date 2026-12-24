import { readFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * The command line is on npm. Turn this on after it is published, and not before:
 * until then the command fails, and anyone could publish another package under that name.
 */
export const PUBLISHED: boolean = false
export const CLI = 'npx samelocks'
export const SITE = (process.env.SITE_URL ?? 'http://localhost:3000').replace(/\/$/, '')

/** Puts in the site's address, and leaves out what only works once the command is published. */
export const fill = (text: string, { site = SITE, published = PUBLISHED } = {}) => text
  .replace(/<!-- published -->([\s\S]*?)<!-- \/published -->\n?/g, (all, inside: string) => (published ? inside.replace(/^\n/, '') + (all.endsWith('\n') && !inside.endsWith('\n') ? '\n' : '') : all.endsWith('\n') && !inside.endsWith('\n') ? '\n' : ''))
  .replaceAll('https://SITE', site).replace(/\n{3,}/g, '\n\n')
/** What agents read. The files are in docs/agents, so the repo and the site say the same. */
export const instructions = async (file: 'llms.txt' | 'SKILL.md') => fill(await readFile(path.join(process.cwd(), '../docs/agents', file), 'utf8'))
export const asText = async (file: 'llms.txt' | 'SKILL.md') => new Response(await instructions(file), { headers: { 'content-type': file === 'SKILL.md' ? 'text/markdown; charset=utf-8' : 'text/plain; charset=utf-8' } })
