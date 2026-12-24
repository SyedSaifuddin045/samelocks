'use client'
import { useEffect, useState } from 'react'
import type { Half } from '@/lib/words'
import { LockCutaway } from './LockCutaway'

const KEYS: Half[][] = [['deny', 'deny', 'deny', 'deny'], ['allow', 'deny', 'deny', 'deny'], ['allow', 'allow', 'allow', 'allow']]
/** One key after another goes into the lock, while we wait for real results. It shows no result itself. */
export function Probing() {
  const [n, setN] = useState(0)
  useEffect(() => { const t = setInterval(() => setN((x) => x + 1), 2200); return () => clearInterval(t) }, [])
  return <LockCutaway halves={KEYS[n % KEYS.length]!} labels={[]} play="now" turn={n} />
}
