'use client'
import { useEffect } from 'react'
import { warmUp } from '@/lib/loading'

const STARTS = 'a[href^="/check?"], [data-check]'
/** Pointing at, touching or moving to a control that starts a check begins loading what the check needs. */
export function WarmUp() {
  useEffect(() => {
    const seen = (e: Event) => { if (e.target instanceof Element && e.target.closest(STARTS)) warmUp() }, on = ['pointerover', 'focusin', 'touchstart'] as const
    for (const n of on) document.addEventListener(n, seen, { passive: true })
    return () => { for (const n of on) document.removeEventListener(n, seen) }
  }, [])
  return null
}
