export interface SqlFile { path: string; sql: string }
export type Status = 'carried' | 'changed' | 'needs-you' | 'could-not-read'
/** One thing found in the source. Everything found gets exactly one status. */
export interface Finding { status: Status; what: string; why: string; file: string; line: number }
export interface OwnerPolicyProposal {
  table: string; column: string; why: string
  /** For the translated project. */
  sql: string
  /** For the original Supabase project, to close the table today. Set by `check()` only after trying it there. */
  original?: string
}
/** What the attack needs to know about a function: which column each argument stands for. */
export interface Callable { name: string; args: { name: string; column: string | null; userId: boolean }[] }
export interface Translation {
  files: SqlFile[]
  findings: Finding[]
  /** Columns that hold a user ID, as `table.column`, with how we know. */
  userIds: Record<string, 'traced' | 'by name'>
  /** Tables the source left open (row-level security never turned on). */
  openTables: string[]
  proposals: OwnerPolicyProposal[]
  callables: Callable[]
  /** Function that replaces the signup trigger, when there was one. */
  signup: 'complete_signup' | null
}
export const ACTIONS = ['select', 'insert', 'update', 'delete'] as const
/** `admin` is played only when the app has a way to mark one: a role table, a role column or an is_admin flag. */
export const PEOPLE = ['stranger', 'owner', 'other', 'admin'] as const
/** How an ordinary user might make themselves an admin. Tried only on tables with a role or admin column. */
export const PROMOTIONS = ['self-update', 'self-insert', 'self-signup'] as const
export type Promotion = (typeof PROMOTIONS)[number]
export type Action = (typeof ACTIONS)[number]
export type Person = (typeof PEOPLE)[number]
export type Cell = 'allow' | 'deny' | 'untested'
/** `seen` counts rows returned or changed, so one more row leaking counts as looser even when both sides allow. */
export type Grid = Record<string, { result: Cell; detail: string; seen?: number }>
export type Verdict = 'same' | 'stricter' | 'looser' | 'untested'
export const cellKey = (thing: string, action: Action | Promotion | 'view' | 'call', person: Person) => `${thing}.${action}.${person}`
