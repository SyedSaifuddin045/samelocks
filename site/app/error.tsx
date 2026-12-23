'use client'
import { useEffect } from 'react'
import { Broken, isOld, reloadOnce } from '@/components/Boundary'
import { Shell } from '@/components/Shell'

export default function PageError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => { reloadOnce(error) }, [error])
  return <Shell><section className="sec wrap"><Broken old={isOld(error)} onAgain={reset} /></section></Shell>
}
