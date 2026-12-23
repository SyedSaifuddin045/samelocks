import type { Level } from '@samelocks/engine'
import { LEVEL } from '@/lib/words'

/** How open a table, view or function is. Two levels are loud, because they are almost never meant. */
export const Tag = ({ level }: { level: Level }) => <span className={`level ${level === 'unlocked' || level === 'promotable' ? 'loud' : ''}`}>{LEVEL[level]}</span>
