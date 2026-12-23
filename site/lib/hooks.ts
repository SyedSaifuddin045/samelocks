import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

const media = (q: string) => ({
  subscribe: (l: () => void) => { const m = matchMedia(q); m.addEventListener('change', l); return () => m.removeEventListener('change', l) },
  read: () => matchMedia(q).matches,
})
const WIDE = media('(min-width: 761px)'), STILL = media('(prefers-reduced-motion: reduce)')
/** Null while the page is being made on the server, where the width is not known. */
export const useWidth = (): boolean | null => useSyncExternalStore<boolean | null>(WIDE.subscribe, WIDE.read, () => null)
export const useWide = () => useWidth() ?? true
export const useStill = () => useSyncExternalStore(STILL.subscribe, STILL.read, () => false)

const never = () => () => {}
/** True once the page is alive in the browser. */
export const useAlive = () => useSyncExternalStore(never, () => true, () => false)

/** Whole seconds until a moment, or null. */
export function useSecondsTo(at: number | null): number | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (at === null) return
    const tick = () => setNow(Date.now())
    tick()
    const timer = setInterval(tick, 250)
    return () => clearInterval(timer)
  }, [at])
  return at === null ? null : Math.max(0, Math.ceil((at - now) / 1000))
}
/** Moves focus to the page's heading when the step changes, but not when the page first opens. */
export function useStepFocus(step: string) {
  const last = useRef(step)
  useEffect(() => {
    if (last.current === step) return
    last.current = step
    window.scrollTo({ top: 0, behavior: 'instant' })
    document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true })
  }, [step])
}
/** The tab's title follows what the page shows. */
export function useTitle(title: string) {
  useEffect(() => { document.title = `${title} · SameLocks` }, [title])
}
