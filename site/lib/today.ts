import type { Exposure, PostgresReport, ProjectReport } from '@samelocks/engine'
import type { OwnerPolicyProposal } from '@samelocks/engine/types'
import type { Route } from './repo.ts'
import { cap, count, list, name, names } from './words.ts'

export interface TodaySummary { title: string; line: string }
const plain = (t: Exposure) => t.name
const does = (acts: string[]) => list(acts.filter((a) => a !== 'read' || acts.length === 1))
/** The big line for an app as it is now. It never says that an app is safe. */
export function todaySummary({ things, complete, title, sample = false, postgres = false, refused = false }: { things: Exposure[]; complete: boolean; title: string; sample?: boolean; postgres?: boolean; refused?: boolean }): TodaySummary {
  const at = (l: Exposure['level']) => things.filter((t) => t.level === l), open = at('unlocked'), raise = at('promotable'), functions = at('public').filter((t) => t.kind === 'function'), pub = at('public').filter((t) => t.kind !== 'function'), shared = at('shared')
  const partly = complete ? '' : ' Some of the SQL did not load, so this list is not complete.'
  const staff = raise.length ? ` And anyone who signs up can ${raise[0]!.raises.some((r) => /add/i.test(r)) || /adding a row/.test(raise[0]!.why) ? 'add themselves to' : 'raise their own role in'} ${name(raise[0]!.name)}.` : ''
  // A file that Amplify refuses is not deployed, so nothing about the whole can be claimed.
  if (refused) return { title: 'This list is not complete.', line: 'Amplify refuses one of the file names, so nothing here is called private.' }
  if (open.length) {
    const byStranger = open.filter((t) => t.stranger.length), first = byStranger[0] ?? open[0]!, more = open.length > 1 ? ` ${cap(count(open.length - 1))} more ${open.length === 2 ? 'table is' : 'tables are'} unlocked too.` : ''
    if (postgres && byStranger.length) return { title: `Nothing protects your ${plain(first)}.`, line: `Any request can ${list(first.stranger)} every row. Only your app’s own code can hold people back.${more}${partly}` }
    if (byStranger.length) return { title: `Anyone can ${first.stranger.some((a) => a === 'change') ? 'change' : does(first.stranger)} your ${plain(first)}.`, line: `They do not even need to sign in.${staff || (sample ? ` This is ${title} as it is now, before any move.` : '')}${more}${partly}` }
    return { title: `Anyone who signs up can ${first.other.includes('change') ? 'change' : does(first.other)} your ${plain(first)}.`, line: `Access rules were never turned on for it.${staff}${more}${partly}` }
  }
  if (raise.length) return { title: 'Anyone who signs up can become an admin.', line: `${raise[0]!.why}${partly}` }
  if (!complete) return { title: 'This list is not complete.', line: things.some((t) => t.untested.length) || !postgres ? 'Some of it could not be tested, so nothing here is called private.' : 'Nothing here is called private.' }
  if (!things.length) return { title: 'Nothing was tested.', line: 'This is not a pass. We found no table, view or function to try.' }
  const parts = [functions.length ? `${count(functions.length)} ${functions.length === 1 ? 'function answers' : 'functions answer'} anyone` : '', pub.length ? `anyone can reach ${names(pub.map(plain))}` : '', shared.length ? `people who sign up can reach each other’s rows in ${names(shared.map(plain))}` : ''].filter(Boolean)
  return { title: 'No table was left unlocked.', line: parts.length ? `${cap(list(parts))}. That may be what you want. You decide.` : 'Strangers and other users were kept out of everything we tried. Read the rules marked below, if there are any.' }
}

/** Breaks a long rule over lines. Only the spaces change. */
export const laidOut = (sql: string) => sql.replace(/ for all to authenticated\n?/, '\n  for all to authenticated\n').replace(/\) with check \(/, ')\n  with check (').replace(/^(grant [^;\n]*?) on /m, '$1\n  on ')
export interface Fix { table: string; sql: string }
/** Only fixes that were tried on a copy. An open table without one is named, so it is not forgotten. */
export function fixesFor(route: Route | null, proposals: OwnerPolicyProposal[], project: ProjectReport | PostgresReport | null, things: Exposure[]): { fixes: Fix[]; without: Exposure[] } {
  const fixes = route === 'supabase' ? proposals.flatMap((p) => (p.original ? [{ table: p.table, sql: p.original }] : [])) : (project?.fixes ?? []).map(({ table, sql }) => ({ table, sql })), done = new Set(fixes.map((f) => f.table))
  return { fixes, without: things.filter((t) => (t.level === 'unlocked' || t.level === 'promotable' || (t.level === 'public' && t.kind === 'view')) && !done.has(t.name)) }
}
