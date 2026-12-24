import { useEffect, useRef, useState, type RefObject } from 'react'
import { Film, Player, type Phase, worthALook } from './playback.ts'
import type { Model } from './model.ts'
import { markPlayed, type Run } from './session.ts'

export interface Shown { phase: Phase; left: number; right: number; model: Model }
/** Plays the results of a running check. With `still`, it goes straight to what has arrived. With `slow`, it goes step by step, and `line` is told on every frame how far each step is. */
export function usePlayback(run: Run, still: boolean, slow = false, line?: RefObject<HTMLElement | null>): Shown {
  const live = useRef(run), player = useRef<Player>(null), film = useRef<Film>(null)
  live.current = run
  const shot = (): Shown => {
    const p = (player.current ??= new Player(slow)), f = (film.current ??= new Film())
    return { phase: p.phase, left: Math.floor(p.left), right: Math.floor(p.right), model: f.frame(live.current, Math.floor(p.left), Math.floor(p.right), p.phase === 'done') }
  }
  const [shown, setShown] = useState(shot)
  useEffect(() => {
    let frame = 0, last = performance.now(), cells = live.current.cells
    if (live.current.played) { player.current = new Player(slow); film.current = new Film() }
    const look = (side: 'original' | 'amplify', n: number) => { const c = live.current.cells, key = (side === 'original' ? c.source : c.target)[n - 1]?.[0]; return !!key && worthALook(c.source).has(key) }
    const seen = () => { const r = live.current; return { translated: !!r.translation, source: r.cells.source.length, sourceDone: !!r.today, target: r.cells.target.length, done: r.stage === 'done', ...(slow && { look }) } }
    const rush = () => (still && !slow) || live.current.played
    const tick = (now: number) => {
      const r = live.current
      // A new worker starts over, so the picture does too.
      if (r.cells !== cells) { cells = r.cells; player.current = new Player(slow); film.current = new Film(); setShown(shot()) }
      let moved = player.current!.step(Math.min(now - last, 100), seen(), rush())
      if (rush()) for (let i = 0; i < 5 && player.current!.step(0, seen(), true); i++) moved = true
      last = now
      // Written straight to the page: drawing everything again on every frame would be wasteful. Each step has its own value, so a finished line never drops back.
      if (slow) line?.current?.style.setProperty(`--at-${player.current!.phase}`, player.current!.progress(seen()).toFixed(4))
      if (moved) setShown(shot())
      if (player.current!.phase === 'done') return markPlayed(r.key)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [run.key, still, slow, line])
  return shown
}
