import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'

const media = (q: string) => ({
  subscribe: (l: () => void) => { const m = matchMedia(q); m.addEventListener('change', l); return () => m.removeEventListener('change', l) },
  read: () => matchMedia(q).matches,
})
const WIDE = media('(min-width: 761px)'), STILL = media('(prefers-reduced-motion: reduce)')
const ROOMY = media('(min-width: 1001px)')
/** Whether there is room for the wide layout. Null until the page is alive, when CSS alone decides. */
export function useWidth(roomy = false): boolean | null { const w = roomy ? ROOMY : WIDE; return useSyncExternalStore<boolean | null>(w.subscribe, w.read, () => null) }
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
/** The tab's title follows what the page shows. Next.js puts its own title in late, when a page is opened directly, so this keeps watch. */
export function useTitle(title: string) {
  // Ends with the page itself, before the next one puts in its title.
  useLayoutEffect(() => {
    const want = `${title} · SameLocks`, put = () => { if (document.title !== want) document.title = want }, watch = new MutationObserver(put)
    put()
    watch.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => watch.disconnect()
  }, [title])
}

/** `away` while a part has not been scrolled to yet, then `came` while it moves in, then `here`. A part that is on screen from the start stays `here`, so nothing vanishes. */
export function useArrival(ref: RefObject<Element | null>, share = 0.35): 'here' | 'away' | 'came' {
  const [at, setAt] = useState<'here' | 'away' | 'came'>('here')
  useEffect(() => {
    const el = ref.current
    if (!el || STILL.read() || typeof IntersectionObserver === 'undefined') return
    if (el.getBoundingClientRect().top < innerHeight * 0.92) return
    setAt('away')
    let done: ReturnType<typeof setTimeout>
    const watch = new IntersectionObserver((all) => { if (all.some((e) => e.isIntersecting)) { setAt('came'); watch.disconnect(); done = setTimeout(() => setAt('here'), 2200) } }, { threshold: share, rootMargin: '0px 0px -6% 0px' })
    watch.observe(el)
    return () => { watch.disconnect(); clearTimeout(done) }
  }, [])
  return at
}
const EACH = 240, APART = 16, eased = (t: number) => 1 - (1 - t) ** 3
/** Moves each number to its new value, one shortly after the other. With `on` false they are simply there. */
export function useGlide(to: number[], on: boolean): number[] {
  const still = useStill(), move = on && !still, [now, setNow] = useState(to), seen = useRef(to), goal = to.join()
  useEffect(() => {
    const from = to.map((_, i) => seen.current[i] ?? 0), show = (v: number[]) => { seen.current = v; setNow(v) }
    if (!move || from.join() === goal) return show(to)
    const start = performance.now(), end = EACH + APART * to.length
    let frame = requestAnimationFrame(function step(t) {
      const gone = t - start
      if (gone >= end) return show(to)
      show(to.map((v, i) => from[i]! + (v - from[i]!) * eased(Math.min(1, Math.max(0, (gone - i * APART) / EACH)))))
      frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [goal, move])
  return move ? to.map((_, i) => now[i] ?? 0) : to
}
