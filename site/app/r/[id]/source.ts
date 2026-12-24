import type { Source as Saved } from '@samelocks/server'
import { titleOf, type SampleName, type Source } from '@/lib/source'

/** Null for a project on someone's computer. There is nothing to open again. */
export const sourceOf = ({ kind, name }: Saved): Source | null => (kind === 'sample' ? { kind, name: name as SampleName } : kind === 'repo' ? { kind, address: `github.com/${name}` } : null)
export const nameOf = (s: Saved) => { const source = sourceOf(s); return source ? titleOf(source) : s.name === 'files' ? 'A project sent as files' : s.name }
