'use client'
import * as Radix from '@radix-ui/react-tabs'
import type { ReactNode } from 'react'
import type { Person } from '@samelocks/engine/types'
import { WHO } from '@/lib/words'

interface Item { value: string; label: ReactNode }
/** Buttons for people, plain names for files. Arrow keys move between them. */
export function Tabs({ value, onChange, label, items, look = 'tabs', children, before }: { value: string; onChange: (v: string) => void; label: string; items: Item[]; look?: 'tabs' | 'pick'; children: ReactNode; before?: string }) {
  return <Radix.Root value={value} onValueChange={onChange}>
    <div className={before}><Radix.List className={look} aria-label={label}>{items.map((i) => <Radix.Trigger key={i.value} value={i.value}>{i.label}</Radix.Trigger>)}</Radix.List></div>
    <Radix.Content value={value} tabIndex={-1}>{children}</Radix.Content>
  </Radix.Root>
}
export function PeopleTabs({ people, person, onChange, label, counts, children, before }: { people: Person[]; person: Person; onChange: (p: Person) => void; label: string; counts?: (p: Person) => number; children: ReactNode; before?: string }) {
  const items = people.map((p) => { const n = counts?.(p) ?? 0; return { value: p, label: <>{WHO[p]}{n > 0 && <span className="count">{n}<span className="sr"> changed or untested</span></span>}</> } })
  return <Tabs value={person} onChange={(v) => onChange(v as Person)} label={label} items={items} {...(before && { before })}>{children}</Tabs>
}
