export interface SqlFile { path: string; sql: string }
export type Status = 'carried' | 'changed' | 'needs-you' | 'could-not-read'
/** One thing found in the source. Everything found gets exactly one status. */
export interface Finding { status: Status; what: string; why: string; file: string; line: number }
export interface OwnerPolicyProposal { table: string; column: string; sql: string; why: string }
export interface Translation {
  files: SqlFile[]
  findings: Finding[]
  /** Columns that hold a user ID, as `table.column`, with how we know. */
  userIds: Record<string, 'traced' | 'by name'>
  /** Tables the source left open (row-level security never turned on). */
  openTables: string[]
  proposals: OwnerPolicyProposal[]
}
export const ACTIONS = ['select', 'insert', 'update', 'delete'] as const
export const PEOPLE = ['stranger', 'owner', 'other'] as const
export type Action = (typeof ACTIONS)[number]
export type Person = (typeof PEOPLE)[number]
export type Cell = 'allow' | 'deny' | 'untested'
export type Grid = Record<string, { result: Cell; detail: string }>
export type Verdict = 'same' | 'stricter' | 'looser' | 'untested'
export const cellKey = (table: string, action: Action, person: Person) => `${table}.${action}.${person}`
