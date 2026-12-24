'use client'
import { useRef, type ReactNode } from 'react'
import { useArrival } from '@/lib/hooks'

/** Lets what is inside move into place the first time it is scrolled to. The stylesheet says what moves. */
export function Arrive({ children, className = '' }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null), at = useArrival(box, 0.12)
  return <div ref={box} className={`${className} ${at === 'here' ? '' : at}`}>{children}</div>
}
