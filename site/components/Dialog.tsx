'use client'
import * as Radix from '@radix-ui/react-dialog'
import { AnimatePresence, m } from 'motion/react'
import { useRef, type ReactNode } from 'react'
import { useWide } from '@/lib/hooks'
import { SmallButton } from './Button'

/** A panel from the side, or one in the middle that grows from the button that opened it. */
export function Dialog({ open, onClose, title, look = 'modal', children, returnTo }: { open: boolean; onClose: () => void; title: ReactNode; look?: 'modal' | 'drawer'; children: ReactNode; /** Where focus goes afterwards. */ returnTo?: () => HTMLElement | null }) {
  const wide = useWide(), from = useRef<HTMLElement | null>(null), origin = useRef('50% 50%')
  const place = () => {
    const el = document.activeElement
    if (!(el instanceof HTMLElement) || el === document.body) return
    from.current = el
    const r = el.getBoundingClientRect(), w = Math.min(560, innerWidth - 32)
    origin.current = `${r.left + r.width / 2 - (innerWidth - w) / 2}px ${r.top + r.height / 2 - innerHeight / 2 + 140}px`
  }
  if (open && !from.current && typeof document !== 'undefined') place()
  const hidden = look === 'modal' ? { opacity: 0, scale: 0.86 } : wide ? { x: '100%' } : { y: '100%' }
  return <Radix.Root open={open} onOpenChange={(o) => { if (!o) onClose() }}>
    <AnimatePresence>
      {open && <Radix.Portal forceMount>
        <Radix.Overlay forceMount asChild><m.div className="veil" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} /></Radix.Overlay>
        <Radix.Content forceMount asChild aria-describedby={undefined} onCloseAutoFocus={(e) => { e.preventDefault(); const to = returnTo?.() ?? from.current; from.current = null; if (to?.isConnected) to.focus() }}>
          <m.div className={`dialog ${look}`} style={look === 'modal' ? { transformOrigin: origin.current } : {}} initial={hidden} animate={{ opacity: 1, scale: 1, x: 0, y: 0 }} exit={hidden} transition={{ duration: 0.2, ease: [0.3, 0, 0.1, 1] }}>
            <div className="dlg-top"><Radix.Title>{title}</Radix.Title><Radix.Close asChild><SmallButton>Close</SmallButton></Radix.Close></div>
            {children}
          </m.div>
        </Radix.Content>
      </Radix.Portal>}
    </AnimatePresence>
  </Radix.Root>
}
