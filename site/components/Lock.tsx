import type { Verdict } from '@samelocks/engine/types'
import type { Half } from '@/lib/words'

const HALF: Record<Half, string> = { allow: 'o', deny: '', untested: 'u', pending: 'p' }
/** A lock from the front. With two halves, the left is before and the right is after. */
export const Lock = ({ before, after, verdict, size = '', fresh }: { before: Half; after?: Half; verdict?: Verdict | null; size?: '' | 'mid' | 'big'; fresh?: boolean }) =>
  <span className={`plate ${verdict && verdict !== 'same' ? verdict : ''} ${size} ${fresh ? 'fresh' : ''}`} aria-hidden="true"><b className={HALF[before]} />{after !== undefined && <b className={HALF[after]} />}</span>
