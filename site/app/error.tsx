'use client'
import { useEffect } from 'react'
import { Broken } from '@/components/Boundary'
import { Shell } from '@/components/Shell'
import { isOld, reloadOnce } from '@/lib/reload'

export default function PageError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => { reloadOnce(error) }, [error])
  return <Shell><section className="sec wrap"><Broken old={isOld(error)} onAgain={reset} /></section></Shell>
}
