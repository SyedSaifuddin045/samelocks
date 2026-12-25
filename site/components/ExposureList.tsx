'use client'
import { useState } from 'react'
import type { Exposure } from '@samelocks/engine'
import { actsOf, type Model } from '@/lib/model'
import { DOES, LEVEL, TABLE_ACTS, VERB, WHO, list } from '@/lib/words'
import { SmallButton } from './Button'
import { Lock } from './Lock'
import { Name } from './Rich'
import { Tag } from './Tag'

const OUTSIDERS = ['stranger', 'other'] as const
const FIRST = 60
/** Every table, view and function, with what a stranger and another user managed to do. */
export function ExposureList({ things, model }: { things: Exposure[]; model: Model }) {
  const [all, setAll] = useState(false), shown = all ? things : things.slice(0, FIRST), by = new Map(model.things.map((t) => [t.name, t]))
  return <div className="sheet doors">
    <div className="door head" aria-hidden="true"><span />{OUTSIDERS.map((p) => <div key={p}><strong>{WHO[p]}</strong><div className="lks">{TABLE_ACTS.map((a) => <small key={a}>{VERB[a]}</small>)}</div></div>)}</div>
    <ul>{shown.map((x) => {
      const acts = actsOf(x.kind)
      return <li className="door" key={x.name + x.kind}>
        <div className="text"><h3><Name>{x.name}</Name> <Tag level={x.level} /></h3><p>{x.why}</p></div>
        {OUTSIDERS.map((p) => {
          const got = acts.map((a) => by.get(x.name)?.cells[p]?.[a]?.before ?? 'untested'), open = acts.filter((_, i) => got[i] === 'allow'), un = got.includes('untested')
          return <div key={p} className={`reach ${open.length || un ? '' : 'shut'}`}><span className="who" aria-hidden="true">{WHO[p]}</span><span className="sr">{WHO[p]}: {open.length ? `can ${list(open.map((a) => DOES[a].replace(/ in$/, '')))}` : un ? 'not tested' : 'opens nothing'}.{open.length && un ? ' Some were not tested.' : ''}</span>
            <div className={`lks ${acts.length === 1 ? 'solo' : ''}`} aria-hidden="true">{acts.map((a, i) => <span key={a}><small>{VERB[a]}</small><Lock before={got[i]!} /></span>)}</div></div>
        })}</li>
    })}</ul>
    {things.length > shown.length && <SmallButton onClick={() => setAll(true)}>Show {things.length - shown.length} more</SmallButton>}
  </div>
}
/** The short form, without locks, for use beside a comparison. */
export function QuietList({ things }: { things: Exposure[] }) {
  const [all, setAll] = useState(false), shown = all ? things : things.slice(0, 12)
  return <div><ul className="rows quiet">{shown.map((x) => <li key={x.name + x.kind}><h3><Name>{x.name}</Name><span>{LEVEL[x.level]}</span></h3><p>{x.why}</p></li>)}</ul>{things.length > shown.length && <SmallButton onClick={() => setAll(true)}>Show {things.length - shown.length} more</SmallButton>}</div>
}
