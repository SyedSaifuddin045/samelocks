import type { ChangeReport } from '@samelocks/engine'
import type { Person, Verdict } from '@samelocks/engine/types'
import { actsOf, isWay, kindOf, readKey } from './model.ts'
import { DOES, PEOPLE, TABLE_ACTS, WHO, cap, count, list, name, names, type Act, type Half } from './words.ts'

export interface ChangeRow { before: Half; after?: Half; verdict?: Verdict; who: string; does: string; thing: string; says: string }
export interface ChangeSays { title: string; lead: string; rows: ChangeRow[]; notes: { title: string; text: string }[]; foot: string; bad: boolean }
/** What the file is called in the report when the person typed it. */
export const TYPED = 'your change'
const BAD: Partial<Record<string, true>> = { unlocked: true, promotable: true }, LOOK: Partial<Record<string, true>> = { public: true, shared: true, conditional: true }
const people = (all: Person[]) => { const s = PEOPLE.filter((p) => all.includes(p)); return s.length === PEOPLE.length || (s.length === 3 && !s.includes('admin')) ? 'Everyone' : list(s.map((p, i) => (i ? WHO[p].toLowerCase() : WHO[p]))) }

interface Item { thing: string; acts: Act[]; persons: Person[]; before: Half | null; after: Half | null; verdict: string; detail: string }
/** One line for the same thing happening to several people or in several ways. */
function gather(items: Item[]): Item[] {
  const merge = (all: Item[], id: (x: Item) => string, into: (a: Item, b: Item) => void) => {
    const by = new Map<string, Item>()
    for (const x of all) { const k = id(x), have = by.get(k); if (have) into(have, x); else by.set(k, { ...x, acts: [...x.acts], persons: [...x.persons] }) }
    return [...by.values()]
  }
  const same = (x: Item) => [x.thing, x.before, x.after, x.verdict, x.detail].join('\n')
  return merge(merge(items, (x) => `${same(x)}\n${x.acts}`, (a, b) => a.persons.push(...b.persons)), (x) => `${same(x)}\n${x.persons}`, (a, b) => a.acts.push(...b.acts))
}

/** Turns a tested change into words. It says "nobody new" only for what was tested. */
export function describe(r: ChangeReport, { word = 'change', deploy = false }: { word?: 'change' | 'migration'; deploy?: boolean } = {}): ChangeSays {
  const verb = deploy ? 'deploy' : 'run', entries = Object.entries(r.verdicts)
  if (r.outcome === 'failed') {
    const theirs = r.errors.some((e) => e.file === TYPED || deploy), by = new Map<string, typeof r.errors>()
    for (const e of r.errors) by.set(e.message, [...(by.get(e.message) ?? []), e])
    const at = (e: (typeof r.errors)[number]) => [e.file !== TYPED && !deploy ? name(e.file) : '', e.line ? `line ${e.line}` : '', e.statement ? name(e.statement.split('\n')[0]!.slice(0, 90)) : ''].filter(Boolean).join(', ')
    const block = r.errors.length > 0 && r.errors.every((e) => /^(begin|commit|start transaction|end|rollback)\b/i.test(e.statement.trim()))
    return {
      title: 'This did not run, so nothing was compared.', lead: theirs ? '' : 'The app itself did not load, so this says nothing about your change.', rows: [], bad: false,
      notes: [...by].slice(0, 5).map(([text, all]) => ({ title: cap(list(all.slice(0, 3).map(at).filter(Boolean)).replace(/ and /, ', and ')) || 'The SQL', text })),
      foot: !theirs ? '' : block ? `Take out ${names([...new Set(r.errors.map((e) => e.statement.trim().replace(/;$/, '').toLowerCase()))])}, then test it again.` : 'Put this right, then test it again.',
    }
  }
  const items = entries.map(([key, verdict]): Item & { key: string } => { const k = readKey(key), b = r.before[key], a = r.after[key]; return { key, thing: k.thing, acts: [k.act], persons: [k.person], before: b?.result ?? null, after: a?.result ?? null, verdict, detail: verdict === 'untested' || a?.result === 'untested' ? (a?.result === 'untested' ? a.detail : (b?.detail ?? '')) : '' } })
  const of = (f: (x: Item) => boolean) => gather(items.filter(f))
  const looser = of((x) => x.verdict === 'looser'), un = of((x) => x.verdict === 'untested' || (x.verdict === 'new' && x.after === 'untested')), stricter = of((x) => x.verdict === 'stricter'), fresh = of((x) => x.verdict === 'new' && x.after !== 'untested' && !x.persons.includes('admin')), removed = [...new Set(items.filter((x) => x.verdict === 'removed').map((x) => x.thing))]
  const row = (x: Item, says: string, verdict?: Verdict): ChangeRow => ({ ...(x.before === null || x.verdict === 'new' ? { before: x.after ?? 'untested' } : { before: x.before, after: x.after ?? 'untested' }), ...(verdict && { verdict }), who: people(x.persons), does: x.verdict === 'new' && x.acts.length === actsOf(kindOf(x.acts[0]!)).length && !isWay(x.acts[0]!) && x.acts.length > 1 ? '' : list([...x.acts].sort((a, b) => TABLE_ACTS.indexOf(a as never) - TABLE_ACTS.indexOf(b as never)).map((a) => DOES[a])), thing: x.thing, says })
  const rows = [
    ...looser.map((x) => row(x, x.before === 'allow' ? `Looser. It lets in more rows with this ${word} than before.` : `Looser. Shut before, opens with this ${word}.`, 'looser')),
    ...un.map((x) => row(x, `${x.verdict === 'new' ? 'New, and not tested.' : 'Not tested.'}${x.detail ? ` ${cap(x.detail).replace(/[.\s]*$/, '.')}` : ''}`)),
    ...stricter.map((x) => row(x, x.after === 'allow' ? `Stricter. Fewer rows come back with this ${word}.` : `Stricter. Opened before, shut with this ${word}.`, 'stricter')),
    ...fresh.map((x) => row(x, x.after === 'allow' ? 'New. Opens.' : 'New. Stays shut.')),
  ]
  const notes = [
    ...r.added.filter((e) => BAD[e.level] || LOOK[e.level]).map((e) => ({ title: `${name(e.name)} is new`, text: e.why })),
    ...r.notes.map((n) => ({ title: cap(n.what.replace(/^(rule ".*" on |restriction on )(.+)$/, (_, a: string, t: string) => a + name(t))), text: n.why })),
    ...(removed.length ? [{ title: `${names(removed)} ${removed.length === 1 ? 'is' : 'are'} gone`, text: `This ${word} removes ${removed.length === 1 ? 'it' : 'them'}, so there was nothing to compare.` }] : []),
  ]
  const same = entries.filter(([, v]) => v === 'same').length, other = entries.some(([, v]) => v !== 'same'), old = entries.filter(([, v]) => v !== 'new').length
  const foot = !same ? '' : r.outcome === 'untested' ? `Check ${un.length === 1 ? (un[0]!.acts[0] === 'call' ? 'this function' : 'it') : 'these'} by hand. ${same === old ? `The ${same} permissions that were there before are the same.` : `${same} other permissions are the same.`}`
    : other ? `The other ${same} permissions are the same.` : `All ${same} permissions are the same${r.outcome === 'clear' ? ` with this ${word}` : ''}.`
  switch (r.outcome) {
    case 'opens': {
      const ways = looser.some((x) => x.acts.some(isWay)) || r.added.some((e) => e.level === 'promotable'), open = looser.filter((x) => !x.acts.some(isWay)), stranger = open.some((x) => x.persons.includes('stranger')) || r.added.some((e) => e.level === 'unlocked' && e.stranger.length), things = [...new Set([...open.map((x) => x.thing), ...r.added.filter((e) => BAD[e.level]).map((e) => e.name)])]
      // The answer agents get says the same: people reaching their own rows is usually the point.
      if (!ways && open.length && !r.added.some((e) => BAD[e.level]) && open.every((x) => x.persons.every((p) => p === 'owner' || p === 'admin'))) return { title: `${people([...new Set(open.flatMap((x) => x.persons))])} can do more with this ${word}.`, lead: `They could not do this before. That is fine if it is what you want.${un.length ? ' Part of it could not be tested.' : ''}`, rows, notes, foot, bad: false }
      const mean = ways ? 'let people give themselves more power' : stranger ? `open ${names(things)} to the public` : `open ${names(things)} to other users`
      return { title: 'This lets someone new in.', lead: `Do not ${verb} it unless you mean to ${mean}.`, rows, notes, foot, bad: true }
    }
    case 'review': return { title: 'Nobody new got in with our rows, but look at this.', lead: un.length ? 'Part of it could not be tested either.' : '', rows, notes, foot, bad: false }
    case 'untested': return { title: entries.length ? 'Part of this could not be tested.' : 'Nothing was tested.', lead: 'So we cannot say that nobody new gets in.', rows, notes, foot, bad: false }
    case 'clear': return { title: 'Everything was tested and nobody new got in.', lead: r.added.length ? `This adds ${r.added.length === 1 ? `a ${r.added[0]!.kind}` : `${count(r.added.length)} things`}, so there is nothing to compare it with. ${r.added.length === 1 && r.added[0]!.kind !== 'table' ? 'The plate has' : 'Each plate has'} one half.` : '', rows, notes, foot, bad: false }
  }
}
