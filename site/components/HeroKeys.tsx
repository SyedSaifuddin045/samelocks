'use client'
import { useState, type ReactNode } from 'react'
import type { Person } from '@samelocks/engine/types'
import { cutsFor, explain, placeOn, type Model } from '@/lib/model'
import { Keys } from './KeyPair'
import { Swap } from './Swap'
import { PeopleTabs } from './Tabs'

/** What each place on one person's key says, by name. */
export const placesOn = (model: Model, person: Person, single = false) => Object.fromEntries([...new Set(cutsFor(model, person, { opens: single }).map((c) => c.thing))].filter((t) => t !== 'admin').map((t) => [t, placeOn(model, person, t, single)]))

export const roomFor = (model: Model) => (model.all.length ? model.people.map((p) => explain(model, p)) : [])
/** The keys on the first page. They are cut as it opens, and anyone can pick another person's. */
export function HeroKeys({ model, children, foot }: { model: Model; children: ReactNode; foot: ReactNode }) {
  const [person, setPerson] = useState<Person>('stranger'), [at, setAt] = useState<string | null>(null), [touched, setTouched] = useState(false)
  return <PeopleTabs people={model.people} person={person} onChange={(p) => { setTouched(true); setAt(null); setPerson(p) }} label="Whose key to show"><figure className="hero">
    <Keys model={model} person={person} settled intro={!touched} onHot={setAt} />
    <figcaption><Swap at={at} others={placesOn(model, person)} room={[children, ...roomFor(model)]}>{person === 'stranger' ? children : explain(model, person)}</Swap>{foot}</figcaption></figure></PeopleTabs>
}
