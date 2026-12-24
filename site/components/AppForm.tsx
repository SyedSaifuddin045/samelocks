'use client'
import { useState } from 'react'
import type { Trouble } from '@/lib/trouble'
import { LinkForm, PasteForm } from './ConnectForm'
import { RepoForm } from './RepoForm'
import { Tabs } from './Tabs'

export type Way = 'github' | 'link' | 'paste'
const WAYS = [{ value: 'github', label: 'GitHub link' }, { value: 'link', label: 'Database link' }, { value: 'paste', label: 'Copy and paste' }]
/** The three ways to show us an app. */
export function AppForm({ way: first = 'github', start = '', trouble = null, asking = false }: { way?: Way; start?: string; trouble?: Trouble | null; asking?: boolean }) {
  const [way, setWay] = useState<Way>(first)
  return <div className="app-form"><Tabs before="ways-pick" label="How to show us your app" items={WAYS} value={way} onChange={(v) => setWay(v as Way)}>
    {way === 'github' ? <RepoForm start={start} first={first === 'github' ? trouble : null} asking={asking} /> : way === 'link' ? <LinkForm first={first === 'link' ? trouble : null} /> : <PasteForm />}
  </Tabs></div>
}
