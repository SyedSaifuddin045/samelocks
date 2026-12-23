'use client'
import * as Radix from '@radix-ui/react-collapsible'
import { AnimatePresence, m } from 'motion/react'
import { useState, type ReactNode } from 'react'

/** A heading that opens and closes what is under it. */
export function Disclosure({ title, open: first = false, level: H = 'h3', toggle = true, children }: { title: ReactNode; open?: boolean; level?: 'h2' | 'h3'; toggle?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(first)
  return <Radix.Root open={open} onOpenChange={setOpen}>
    <H><Radix.Trigger>{title}{toggle && <span className="toggle" aria-hidden="true">{open ? 'Hide' : 'Show'}</span>}</Radix.Trigger></H>
    <AnimatePresence initial={false}>
      {open && <Radix.Content forceMount asChild><m.div className="fold" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18, ease: [0.3, 0, 0.1, 1] }}>{children}</m.div></Radix.Content>}
    </AnimatePresence>
  </Radix.Root>
}
