import type { Answer, AnswerItem, AnswerStatus } from '@samelocks/engine'

export const CODES: Record<AnswerStatus, number> = { clear: 0, problems: 1, review: 2, incomplete: 3, failed: 3 }
const TITLE: Record<AnswerStatus, string> = { clear: 'CLEAR', problems: 'PROBLEMS FOUND', review: 'PLEASE LOOK', incomplete: 'NOT FULLY TESTED', failed: 'THE SQL DID NOT RUN' }

/** Names come from the project. Control characters could redraw the terminal, so they are removed. */
export const plain = (s: string) => s.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '')

export function print(a: Answer, extra: { link?: string | null; link_note?: string; written?: string } = {}): string {
  const lines = [`${TITLE[a.status]}  ${a.summary}`]
  const item = (x: AnswerItem) => {
    lines.push(`  - ${x.what}${x.who ? `: ${x.who} can ${x.can?.join(', ') ?? 'get in'}` : ''}`, `    ${x.why}`)
    if (x.fix) lines.push('    Fix, tried on a copy:', ...x.fix.split('\n').map((l) => `      ${l}`))
  }
  const part = (title: string, items: AnswerItem[]) => { if (items.length) { lines.push('', title); items.forEach(item) } }
  part('Problems', a.problems); part('To look at', a.review); part('Not tested', a.untested)
  if (a.errors.length) lines.push('', 'SQL that did not run', ...a.errors.map((e) => `  - ${e.file}${e.line ? `:${e.line}` : ''}  ${e.message}`))
  if (a.private.length) lines.push('', `Only the owner got in: ${a.private.join(', ')}`)
  if (a.questions.length) lines.push('', 'Questions for you', ...a.questions.map((q) => `  - ${q}`))
  if (a.left_out) lines.push('', `${a.left_out} more not shown.`)
  lines.push('', `Next: ${a.next}`)
  if (extra.written) lines.push(`Files to copy over your project are in ${extra.written}. They are not a whole app, so that folder does not build by itself. Follow GUIDE.md there.`)
  if (extra.link) lines.push(`See it: ${extra.link}`)
  if (extra.link_note) lines.push(extra.link_note)
  return plain(lines.join('\n'))
}
