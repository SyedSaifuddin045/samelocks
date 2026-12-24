'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { backOnline, isOnline, type Auto } from '@/lib/repo'
import { LinkButton } from './Button'
import { Countdown } from './Countdown'

/** Only the last one pressed opens. */
let waiting: AbortController | null = null
/** Opens a sample. Offline, the browser would leave the site for its own error page, so this waits and then carries on. */
export function SampleLink({ href, plain = false, line = false, turn = false, children }: { href: string; /** A link in the text, not a button. */ plain?: boolean; line?: boolean; turn?: boolean; children: ReactNode }) {
  const router = useRouter(), [auto, setAuto] = useState<Auto | null>(null), mine = useRef<AbortController | null>(null)
  useEffect(() => () => mine.current?.abort(), [])
  const go = (e: MouseEvent) => {
    if (isOnline() || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    waiting?.abort()
    const control = (waiting = mine.current = new AbortController())
    setAuto({ says: 'You are offline. We will open the sample as soon as you are back.', from: Date.now(), until: null })
    backOnline(control.signal).then(() => { setAuto(null); router.push(href) }, () => { if (mine.current === control) setAuto(null) })
  }
  return <>{plain ? <Link href={href} onClick={go}>{children}</Link> : <LinkButton href={href} line={line} turn={turn} onClick={go}>{children}</LinkButton>}{auto && <Countdown auto={auto} />}</>
}
