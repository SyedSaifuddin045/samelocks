import type { Level } from '@samelocks/engine'
import type { Action, Cell, Person, Promotion, Status, Verdict } from '@samelocks/engine/types'

export type Act = Action | Promotion | 'view' | 'call'
/** `pending` means the result has not arrived yet. */
export type Half = Cell | 'pending'

export const PEOPLE: Person[] = ['stranger', 'other', 'owner', 'admin']
export const WHO: Record<Person, string> = { stranger: 'Stranger', other: 'Another user', owner: 'Owner', admin: 'Admin' }
export const ONE: Record<Person, string> = { stranger: 'a stranger', other: 'another user', owner: 'the owner', admin: 'an admin' }
export const TABLE_ACTS = ['select', 'insert', 'update', 'delete'] as const
export const WAYS = ['self-update', 'self-insert', 'self-signup'] as const
export const VERB: Record<Act, string> = {
  select: 'Read', insert: 'Add', update: 'Change', delete: 'Delete', view: 'See rows', call: 'Call',
  'self-update': 'Change the role on their own row', 'self-insert': 'Add a row for themselves with that role', 'self-signup': 'Ask for the role at sign-up',
}
/** For use inside a sentence, before the name of the thing. */
export const DOES: Record<Act, string> = {
  select: 'read', insert: 'add', update: 'change', delete: 'delete', view: 'see rows in', call: 'call',
  'self-update': 'change their role in', 'self-insert': 'give themselves a role in', 'self-signup': 'ask for a role at sign-up in',
}
export const VERDICT: Record<Verdict, string> = { same: 'Same', stricter: 'Stricter', looser: 'Looser', untested: 'Not tested' }
export const RANK: Record<Verdict, number> = { looser: 0, untested: 1, stricter: 2, same: 3 }
export const SAYS: Record<Half, string> = { allow: 'opens', deny: 'stays shut', untested: 'not tested', pending: 'no result yet' }
export const LEVEL: Record<Level, string> = {
  unlocked: 'Unlocked', promotable: 'Can promote themselves', public: 'Open to anyone', shared: 'Open to anyone who signs up',
  unknown: 'Not fully tested', conditional: 'Depends on a rule', private: 'Private',
}
export const STATUS: Record<Status, string> = { 'needs-you': 'Needs you', 'could-not-read': 'Could not read', changed: 'Changed', carried: 'Carried over' }

export const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s)
export const list = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`)
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
/** Small numbers read better as words. */
export const count = (n: number) => NUMBERS[n] ?? n.toLocaleString('en')
export const some = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`
/** In `Rich` text, a name between backticks is shown as code. */
export const name = (s: string) => `\`${s.replaceAll('`', "'")}\``
/** Up to three names, then a count of the rest. */
export const names = (all: string[], most = 3) => list(all.length > most ? [...all.slice(0, most - 1).map(name), `${count(all.length - most + 1)} more`] : all.map(name))

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
const minute = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
export const onDay = (at: string | number) => day.format(new Date(at))
export const atMinute = (at: string | number) => minute.format(new Date(at)).replace(' at ', ', ')
