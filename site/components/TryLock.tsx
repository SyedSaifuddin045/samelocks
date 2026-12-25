'use client'
import { useState, type ReactNode } from 'react'
import type { Half } from '@/lib/words'
import { SmallButton } from './Button'
import { LockCutaway } from './LockCutaway'

/** A lock with a key that anyone can try, as often as they like. */
export function TryLock({ halves, labels, children }: { halves: Half[]; labels: string[]; children: ReactNode }) {
  const [turn, setTurn] = useState(0), again = () => setTurn(turn + 1)
  return <div className="big"><div className="lock-hit" onClick={again}><LockCutaway halves={halves} labels={labels} play="seen" turn={turn} /></div><div className="stack-s"><p>{children}</p><SmallButton onClick={again}>Try the key again</SmallButton></div></div>
}
