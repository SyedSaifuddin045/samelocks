import type { Receipt } from '@samelocks/server'
import type { SampleName, Source } from '@/lib/source'

export const sourceOf = ({ kind, name }: Receipt['source']): Source => (kind === 'sample' ? { kind, name: name as SampleName } : { kind, address: `github.com/${name}` })
